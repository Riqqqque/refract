// Refract's resource packs in a real client's run: what the player says to the game's question about
// them, and the two things that can be different on the way: a download that fails, and a server that
// has a pack of its own.

import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import zlib from 'node:zlib'
import { CLIENTS, meta } from '../../../../tools/textures/clients.js'
import { items } from '../../../../tools/textures/data.js'
import { above, below } from '../../../../tools/textures/mappings.js'
import { read as soundPacks } from '../../../../tools/textures/sounds.js'
import { toProtocol } from '../versions.js'
import { GUI_SCALE, sleep } from './client.js'

/** What Refract logs when the server hands them all out. */
export const READY = /Newer textures are ready/
/** What it logs when it has made one pack out of the server's own, or a plugin's, and its own, for a game that holds only one. */
export const JOINED = /resource pack(?: of a plugin)? and the newer textures in one/
/** What it logs when it has made a copy of such a pack that 1.20.3 to 1.21.8 can read. */
export const COPIED = /get a copy of the .*resource pack/
/** What a game from 1.20.3 on logs when it can't read what a pack says of itself. It drops all of the server's then, and still says that it stands in the world. */
export const DROPPED = /Invalid pack metadata in .*ignoring all/

/** What it logs when it has made a pack with the newer sounds, for the first player who could use one. */
export const SOUNDS_MADE = /who join from now on hear newer sounds as they are: (\d+) recordings/

/** The server's own pack on its way to the game, in Refract's trace. */
export const OWN_SENT = /S>C \w+ add_resource_pack/
/** What the server logs when Refract offers its pack to a player who waited for it, or came to the server before it. */
export const OFFERED_LATE = /S>C play custom_payload .*=> .*(?:resource_pack_send|add_resource_pack)/

/**
 * What a run can be about. `yes` and `no`: what the player says. `broken`: yes, and the download is
 * not there. `own`: yes, on a server that has a pack of its own. `plugin`: yes, on one where another plugin has files for the game. `early`: yes, and the player comes while the packs are
 * made. `late`: the same, and that takes so long that the question comes in the middle of the scene. `asked`, on 1.8: nothing at join, and yes
 * once the scene has clicked its way there in the chat. `by-hand`, on 1.8: the player has put the pack in themselves.
 * `sounds`: yes, on a server where somebody with such a game has been before, so the newer sounds are there too. In the others they are off.
 */
export const ANSWERS = ['yes', 'no', 'broken', 'own', 'plugin', 'early', 'late', 'asked', 'by-hand', 'sounds']
/** Those that begin with the message in 1.8's chat, on a server with the settings it comes with. */
export const BY_CHAT = ['asked', 'by-hand']

// 1.20.3 is the first that holds several server packs and is asked about each.
export const SEVERAL_PACKS = 765

/**
 * How long the player thinks about the server's own pack. The server waits in its configuration phase for
 * the answer, and a game leaves that hears nothing for 30 seconds.
 */
export const THINKS_MS = 35000

/**
 * Whether the game says over the whole screen that a pack couldn't be applied, and asks whether to go on
 * without it or to leave: 1.17 to 1.20.2.
 */
export const SAYS_IT_FAILED = (version) => { const protocol = toProtocol(version); return protocol >= 755 && protocol < SEVERAL_PACKS }

/** The pack Refract has for the game `version`, as tools/textures/build.js noted it, or undefined. */
export function packFor (version) {
  const made = JSON.parse(fs.readFileSync(new URL('../../../../tools/textures/made.json', import.meta.url), 'utf8'))
  return made.packs.find(p => p.protocols.includes(toProtocol(version)))
}

/** The newer sounds the game `version` gets with its pack, by their names, or none. */
export const newerSounds = (version) => soundPacks().find(p => p.protocols.includes(toProtocol(version)))?.sounds ?? []

/**
 * Whether Refract offers `pack`, one of made.json, on a server that has one of its own: wherever the game holds
 * several. It lies beneath the server's, without what stands on a file that one changes.
 */
export const besideOwn = (pack) => pack.protocols[0] >= SEVERAL_PACKS

/**
 * Whether Refract makes one pack of the server's own and `pack` there: where the game holds only one. The first
 * player with such a game still gets the server's alone.
 */
export const oneOfBoth = (pack) => !besideOwn(pack)

/**
 * Whether the game with `pack` can't read the one Calcite makes of its plugins' files, which says its format as 1.21.9 and later do. The first
 * player with such a game loses Refract's with it, and the next get a copy that says it the old way.
 */
export const needsCopy = (pack) => besideOwn(pack) && pack.protocols[0] <= 772

/** Whether Refract looks into the server's own pack for what the two have in common. */
export const looksIntoOwn = (pack) => besideOwn(pack) && (pack.protocols[0] < 768 || pack.states > 0)

/**
 * What `version` ought to do in such a run: how many questions come before the player is in the
 * world and how many after, how many packs the game then loads without a question, how many of
 * the packs on the game's port it fetches, with `own` how often it asks for the server's, and with `copy` whether that is a copy. 1.8 is offered none unless the settings say so: `untouched` for a server whose
 * settings are as they came.
 */
export function expected (version, answer, { untouched = false } = {}) {
  const pack = untouched && toProtocol(version) === 47 ? undefined : packFor(version)
  const one = pack ? 1 : 0
  if (answer === 'late' || BY_CHAT.includes(answer)) return { early: 0, late: 0, unasked: 0, fetched: 0 }
  // Calcite sends a plugin's in the world, and Refract's goes right before it. A game that holds only one gets one of both.
  if (answer === 'plugin') return { early: 0, late: 1, unasked: 0, fetched: pack && besideOwn(pack) ? 2 : 1, own: pack && oneOfBoth(pack) ? 0 : 1, copy: Boolean(pack && needsCopy(pack)) }
  // A game that holds several has the sounds in a pack beside it, and asks once about both.
  if (answer === 'sounds') return { early: 0, late: one, unasked: 0, fetched: one && newerSounds(version).length && toProtocol(version) >= SEVERAL_PACKS ? 2 : one }
  if (answer !== 'own') return { early: 0, late: one, unasked: 0, fetched: answer === 'no' ? 0 : one }
  // Every version is asked about the server's own before it is in the world. That yes counts for the server,
  // so where Refract offers its pack as well the game asks no more. Where Refract's lies beneath, both come
  // with that question and are loaded at once. A game that holds only one gets one of both.
  return { early: 1, late: 0, unasked: pack && besideOwn(pack) && !looksIntoOwn(pack) ? 1 : 0, fetched: one, own: pack && oneOfBoth(pack) ? 0 : 1 }
}

/**
 * Says yes or no to the question the game opens over itself. Up to 1.16 its two buttons sit in the
 * same place. Later they move with the length of the text, and the keyboard reaches them: yes first.
 */
export async function answerPack ({ client, display, version, answer }) {
  const [major, minor] = version.split('.').map(Number)
  if (major > 1 || minor > 16) {
    for (const key of answer === 'no' ? ['Tab', 'Tab', 'Return'] : ['Tab', 'Return']) {
      display.key(key)
      await sleep(300)
    }
    return
  }
  const width = display.width / GUI_SCALE
  const height = display.height / GUI_SCALE
  const x = width / 2 - 155 + (answer === 'no' ? 235 : 75)
  const y = Math.floor(height / 6) + 106
  display.pointer(x * GUI_SCALE, y * GUI_SCALE)
  await sleep(300)
  await client.leftClick()
}

/** Puts the pack the server at `port` has for `version` in the game's folder, and returns the option that turns it on. */
export async function putInByHand ({ version, port, game }) {
  const { sha1 } = packFor(version)
  const response = await fetch(`http://127.0.0.1:${port}/${sha1}.zip`)
  if (!response.ok) throw new Error(`the server answers ${response.status} for its pack`)
  const folder = path.join(game, 'resourcepacks')
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(path.join(folder, `${sha1}.zip`), Buffer.from(await response.arrayBuffer()))
  return { resourcePacks: `["${sha1}.zip"]` }
}

/** The items the game `version` lacks, which it sees by the pack or as stand-ins. */
export function newerItems (version) {
  const protocol = toProtocol(version)
  const [down, up] = [below(protocol, 'item'), above(protocol, 'item')]
  // The newest game has no table: it lacks nothing.
  return down ? [...items.values()].filter(i => up[down[i.id]] !== i.id).map(i => i.name) : []
}

/** A scene's `items`: a list as it is, `newer` for what `version` lacks, `newer 1.14.4` for what that one lacks. */
export function itemsOf (wanted, version) {
  if (typeof wanted !== 'string') return wanted
  const [, other] = /^newer(?: ([\d.]+))?$/.exec(wanted) ?? (() => { throw new Error(`a scene's items are a list, "newer" or "newer <version>", not "${wanted}"`) })()
  return newerItems(other ?? version)
}

const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }

/** A picture of 16 by 16 pixels in one color, as a PNG. */
function plain (rgb) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    return Buffer.concat([u32(data.length), body, u32(zlib.crc32(body))])
  }
  const row = Buffer.concat([Buffer.from([0]), ...Array(16).fill(Buffer.from(rgb))])
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(16), u32(16), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(16).fill(row)))),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/** A zip of `files`, `[name, bytes]` each, not compressed. */
export function zip (files) {
  const parts = []
  const list = []
  let at = 0
  for (const [name, data] of files) {
    // What the file's own header and its line in the directory have in common.
    const head = Buffer.alloc(26)
    head.writeUInt16LE(10, 0)
    head.writeUInt16LE(0x21, 8)
    head.writeUInt32LE(zlib.crc32(data), 10)
    head.writeUInt32LE(data.length, 14)
    head.writeUInt32LE(data.length, 18)
    head.writeUInt16LE(name.length, 22)
    const tail = Buffer.alloc(14)
    tail.writeUInt32LE(at, 10)
    parts.push(Buffer.from('504b0304', 'hex'), head, Buffer.from(name), data)
    list.push(Buffer.from('504b01020a00', 'hex'), head, tail, Buffer.from(name))
    at += 30 + name.length + data.length
  }
  const directory = Buffer.concat(list)
  const end = Buffer.alloc(18)
  end.writeUInt16LE(files.length, 4)
  end.writeUInt16LE(files.length, 6)
  end.writeUInt32LE(directory.length, 8)
  end.writeUInt32LE(at, 12)
  return Buffer.concat([...parts, directory, Buffer.from('504b0506', 'hex'), end])
}

/**
 * A pack a server owner could have, of our own making: a diamond is all pink in it, so a picture shows
 * at once whether the game has it. Older games keep the pictures of items in a folder of another name.
 * The items and blocks in `changes` look like that diamond too, and `changes.sounds` has a recording for each sound (heard.js).
 */
export const ownPack = (version, changes) => zip(ownFiles(version, changes))

/** The files in it, `[path, bytes]` each. */
export function ownFiles (version, changes = {}) {
  const client = CLIENTS.find(c => c.protocols.includes(toProtocol(version)))
  if (!client) throw new Error(`tools/textures/clients.js doesn't say what a pack for ${version} looks like`)
  const pink = plain([255, 0, 200])
  // Up to 1.12.2 the folders of pictures are called otherwise, and a block without states has a word for that.
  const old = client.format < 4
  const flat = client.format === 1 ? 'builtin/generated' : 'minecraft:item/generated'
  const [items, blocks, only, own] = old ? ['items', 'blocks', 'normal', 'own'] : ['item', 'block', '', 'minecraft:block/own']
  const json = (value) => Buffer.from(JSON.stringify(value))
  return [
    ['pack.mcmeta', Buffer.from(JSON.stringify({ pack: { ...meta(client.format).pack, description: 'The pack of the server itself' } }))],
    ['assets/minecraft/textures/item/diamond.png', pink],
    ['assets/minecraft/textures/items/diamond.png', pink],
    ...(changes.items ?? []).map(item => [`assets/minecraft/models/item/${item}.json`, json({ parent: flat, textures: { layer0: `minecraft:${items}/diamond` } })]),
    // From 1.21.11 on a block can't have an item's picture.
    ...(changes.blocks?.length ? [[`assets/minecraft/textures/${blocks}/own.png`, pink], ['assets/minecraft/models/block/own.json', json({ parent: 'minecraft:block/cube_all', textures: { all: `minecraft:${blocks}/own` } })]] : []),
    ...(changes.blocks ?? []).map(block => [`assets/minecraft/blockstates/${block}.json`, json({ variants: { [only]: { model: own } } })]),
    // Sounds of a name of its own, as servers have them: `own:block.deepslate.step`.
    ...(changes.sounds ? [['assets/own/sounds.json', json(Object.fromEntries([...changes.sounds].map(([sound, { file }]) => [sound, { sounds: [`own:${file}`] }])))]] : []),
    ...[...changes.sounds?.values() ?? []].map(({ file, bytes }) => [`assets/own/sounds/${file}.ogg`, bytes]),
    // Many small ones, as a pack with items of its own has them.
    ...Array.from({ length: changes.files ?? 0 }, (_, i) => i % 2
      ? [`assets/minecraft/models/item/custom/weapon_${i}.json`, json({ parent: flat, textures: { layer0: `own:item/weapon_${i}` } })]
      : [`assets/own/textures/item/weapon_${i}.png`, pink]),
    // Files nothing uses, 64 KB each, to make the pack as large as an owner's, a little under so many megabytes.
    ...Array.from({ length: Math.floor((changes.megabytes ?? 0) * 1e6 / 66000) }, (_, i) => [`assets/own/textures/${i}.png`, crypto.randomBytes(65536)])
  ]
}

/**
 * Hands out `bytes` on `port` and counts how often it is asked for them, by a game, and by Refract for their end, and
 * how many bytes go out in other parts. Without `bytes` nothing is there.
 */
export async function serveOwn (port, bytes) {
  let asked = 0
  let ends = 0
  let inParts = 0
  const server = http.createServer((req, res) => {
    const [, first, last] = /^bytes=(\d*)-(\d+)$/.exec(req.headers.range ?? '') ?? []
    if (!last) asked++; else if (!first) ends++
    if (!bytes) {
      res.writeHead(404)
      res.end()
      return
    }
    const from = !last ? 0 : first ? Number(first) : Math.max(0, bytes.length - last)
    const to = first ? Math.min(Number(last) + 1, bytes.length) : bytes.length
    if (first) inParts += to - from
    const range = last ? { 'content-range': `bytes ${from}-${to - 1}/${bytes.length}` } : {}
    res.writeHead(last ? 206 : 200, { 'content-type': 'application/zip', 'content-length': to - from, ...range })
    res.end(bytes.subarray(from, to))
  })
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve) })
  return {
    properties: { 'resource-pack': `http://127.0.0.1:${port}/own.zip`, 'resource-pack-sha1': crypto.createHash('sha1').update(bytes ?? '').digest('hex') },
    asked: () => asked,
    ends: () => ends,
    inParts: () => inParts,
    stop: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections() })
  }
}
