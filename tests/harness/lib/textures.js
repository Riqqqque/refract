// Newer textures end to end: a server whose plugin fetches the textures, makes the packs and has the
// server hand them out, and bots that answer the offer in every way a game does. It shows what reaches a
// client and what the server keeps. It can't show what a game draws.
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import minecraftData from 'minecraft-data'
import { removeDir, startCalcite } from './backend.js'
import { isState, looksOf, stateId } from './block-looks.js'
import { repoRoot } from './paths.js'
import { withFiles } from './plugin-pack.js'
import { portsFor } from './ports.js'
import { onCleanup } from './proc.js'
import { COPIED, JOINED, besideOwn, looksIntoOwn, needsCopy, ownFiles, ownPack, packFor, serveOwn } from './real-client/packs.js'
import { faultLines, overBudget } from './survival/diagnostics.js'
import { MineflayerDriver } from './survival/driver-mineflayer.js'
import { ModernDriver } from './survival/driver-modern.js'
import { ServerView } from './survival/server.js'
import { packsIn, slowMojang } from './texture-fetch.js'
import { gameVersionOf } from './versions.js'
import { itemId } from '../../../tools/textures/data.js'
import { Jar } from '../../../tools/textures/jar.js'
import { below } from '../../../tools/textures/mappings.js'
import { shownOn, stateText } from '../../../tools/textures/shown.js'

const FACINGS = ['north', 'east', 'south', 'west']
const LITTER = FACINGS.flatMap(facing => [1, 2, 3, 4].map(amount => `leaf_litter[facing=${facing},segment_amount=${amount}]`))

// [server block, what lies under it]. What a game with the pack gets is read from the table.
const SCENE = [
  ...LITTER.map(block => [block]),
  ['torchflower'],
  ['moss_block'],
  // The real things keep a look of their own.
  ['dead_bush', 'sand'],
  ['heavy_weighted_pressure_plate[power=7]'],
  ['light_weighted_pressure_plate'],
  ['oak_sapling[stage=1]'],
  ['infested_mossy_stone_bricks'],
  ['note_block[note=1]'],
  ['stone']
]

/**
 * Real blocks that lend a state while they go as another block, one state of each, with a newer one that has it: [newer,
 * real], as 26.4's IDs. When a server's own pack changes a file, both have to stay as they were or neither.
 */
function lentOn (protocol) {
  const { looks, real } = shownOn(protocol)
  const name = id => stateText(id).split('[')[0]
  // The server takes the signal from what has none, uproots a creaking heart without its logs, and shuts a vault nobody stands at.
  const stays = id => !/powered=true|creaking_heart_state=(awake|dormant)|vault_state=(active|unlocking|ejecting)/.test(stateText(id))
  const as = new Map(looks.filter(([newer]) => stays(newer)).map(([newer, on]) => [on, newer]))
  const all = new Map()
  for (const [id, twin] of real) {
    const pair = [as.get(id), id]
    if (as.has(id) && name(id) !== name(twin) && !all.has(name(id)) && pair.every(p => stays(p) && !/waterlogged=true/.test(stateText(p)))) all.set(name(id), pair)
  }
  return [...all.values()]
}

// [item, its number in 26.4]. The numbers are the engine's own (engine/textures/looks.calx).
export const ITEMS = [
  ['leaf_litter', 343],
  ['moss_block', 345],
  ['torchflower', 326],
  ['amethyst_shard', 1039],
  ['infested_cobblestone', 459],
  ['copper_nugget', 1482],
  ['dead_bush', 256],
  ['warden_spawn_egg', 1372]
]

// From 1.9 to 1.13.2 how worn an item is tells its look (tools/textures/worn.js). What stacks goes as a diamond sword, or
// as a tool if it is its usual stand-in in the hand.
export const byWear = protocol => protocol > 47 && protocol < 477
export const STACK = /^diamond_sword:[1-9]\d* unbreakable$/
export const RESTING = /^diamond_(pickaxe|axe|shovel|hoe):[1-9]\d* unbreakable$/

// [item, what it goes as with how much wear, what the server must still have]. The disc's number depends on what
// else goes as a stone sword.
const WORN = [
  ['copper_pickaxe', /^iron_pickaxe:1 unbreakable$/, {}],
  ['copper_pickaxe[damage=95]', /^iron_pickaxe:123$/, { damage: 95 }],
  ['copper_pickaxe[unbreakable={}]', /^iron_pickaxe:1 unbreakable$/, { unbreakable: {} }],
  ['iron_pickaxe', /^iron_pickaxe:0$/, {}],
  ['iron_pickaxe[damage=13]', /^iron_pickaxe:16$/, { damage: 13 }],
  ['iron_pickaxe[damage=18]', /^iron_pickaxe:18$/, { damage: 18 }],
  ['music_disc_pigstep', /^stone_sword:\d+ unbreakable$/, {}],
  ['netherite_helmet[damage=406]', /^diamond_helmet:348$/, { damage: 406 }]
]

// The usual look of an item, with what tells a client that has the pack which model to draw. Up to 1.12.2 a few of the
// stones with a silverfish in them lend theirs, and what goes as another item is read from the table, as with the blocks.
export function dressedItem ([item, id], protocol, usual) {
  const as = shownOn(protocol).items.get(item)
  if (byWear(protocol) && as?.startsWith('diamond_')) return as === 'diamond_sword' ? STACK : RESTING
  if (protocol < 393) {
    if (!as) return usual
    const number = below(protocol, 'item')[itemId(as)]
    const [type, damage] = [number >> 4, number & 15]
    return protocol === 47 ? `${type}:${damage}` : `${minecraftData(gameVersionOf(protocol)).items[type].name}:${damage}`
  }
  if (byWear(protocol) || usual === item) return usual
  return protocol < 768 ? `${as ?? usual} ${14000000 + id}` : `${as ?? usual} minecraft:${item}`
}

// What is wrong with `seen` for a client that has the pack, or null.
function dressedProblem ([block], protocol, seen, usual) {
  const goesAs = looksOf(protocol).get(stateId(block))
  if (goesAs === undefined) return seen === usual ? null : `expected ${usual}`
  if (protocol < 393) {
    const id = below(protocol)[goesAs]
    return seen === `${id >> 4}:${id & 15}` ? null : `expected ${id >> 4}:${id & 15}`
  }
  const [, name, list] = /^([^[]+)(?:\[(.*)\])?$/.exec(seen ?? '') ?? []
  const props = Object.fromEntries((list ?? '').split(',').filter(Boolean).map(p => p.split('=')))
  return isState({ name, props }, goesAs) ? null : `expected ${stateText(goesAs)}`
}

// A server that is up, whether it started or took over from another process.
const UP = /Done \([\d.]+s\)!|Took over (\d+|no) players?/

// How a game answers. 1.8 to 1.16.5 send "accepted" when the player says yes, and "loaded" or
// "failed" once the download is done; "declined" can also come by itself.
const ANSWERS = {
  yes: { sends: async (reply, fetchPack) => { reply(3); await fetchPack(); reply(0) }, look: true },
  slow: { sends: async (reply, fetchPack) => { await sleep(1500); reply(3); await fetchPack(); await sleep(1500); reply(0) }, look: true },
  no: { sends: async reply => reply(1), look: false },
  failed: { sends: async reply => { reply(3); await sleep(300); reply(2) }, look: false },
  silent: { sends: async () => {}, look: false }
}

export function shown (client, pos) {
  const block = client.bot.world && client.bot.blockAt(client.toClient(pos))
  if (!block) return null
  if (client.protocol < 393) return `${block.type}:${block.metadata}`
  const properties = Object.entries(block.getProperties()).sort(([a], [b]) => a < b ? -1 : 1)
  return block.name + (properties.length ? `[${properties.map(([k, v]) => `${k}=${v}`).join(',')}]` : '')
}

export function stackLook (client, slot) {
  const item = client.bot.inventory.slots[slot]
  if (!item) return null
  if (byWear(client.protocol)) {
    const { Damage, Unbreakable } = item.nbt?.value ?? {}
    return `${item.name}:${client.protocol < 393 ? item.metadata : Damage?.value ?? 0}${Unbreakable ? ' unbreakable' : ''}`
  }
  if (client.protocol < 393) return `${item.type}:${item.metadata}`
  const component = type => item.components?.find(c => c.type === type)?.data
  const model = item.nbt?.value?.CustomModelData?.value ?? component('custom_model_data') ?? component('item_model')
  return model === undefined ? item.name : `${item.name} ${model}`
}

export async function until (check, ms) {
  for (const deadline = Date.now() + ms; ; await sleep(50)) {
    const value = await check()
    if (value || Date.now() > deadline) return value
  }
}

// How long the packs may take. The work stands still when Calcite drops a call on a busy machine, and
// the plugin takes that step again after 3 seconds, or 10 while something is being fetched, but only twice a minute.
export const READY_WITHIN = 150000
const READY = /Newer textures are ready/
// Calcite's word when nobody has been on for `pause-when-empty-seconds`, a minute if nobody changed it.
const PAUSED = /Server empty for \d+ seconds, pausing/

// The pack of a server that has its own. Nothing is there, where only a game would fetch it.
const OWN = 'http://127.0.0.1:1/own.zip'
const isOwn = url => url.endsWith('/own.zip')

const place = i => ({ x: 2 + (i % 8) * 2, y: -60, z: 3 + Math.floor(i / 8) * 2 })
// Behind the scene, the two of a pair of `lentOn` beside each other.
const placeLent = (pair, i) => place(32 + 2 * pair + i)
// Placed while the bots watch, so it comes as a block change and not in a chunk.
const LATER = { x: 2, y: -60, z: -3 }

// One bot from join to leave. `answer` is a key of ANSWERS, or null where no offer may come. `hides` is an item whose
// look the server's own pack changes. `theirs` says of an address whether a pack that isn't Refract's is there.
async function visit ({ server, port, protocol, answer, hides, theirs = isOwn, username, trace, log }) {
  const report = { answer: answer ?? 'none expected', problems: [], parseErrors: [], handlerErrors: [], offers: 0 }
  const client = new MineflayerDriver({ port, protocol, username, trace, report, log })
  const started = Date.now()
  const joined = client.connect(45000)
  const { wire } = client
  const times = {}
  wire.once('login', () => { times.login = Date.now() - started })
  wire.once('map_chunk', () => { times.chunk ??= Date.now() - started })
  wire.once('map_chunk_bulk', () => { times.chunk ??= Date.now() - started })
  wire.on(protocol < 765 ? 'resource_pack_send' : 'add_resource_pack', async offer => {
    const reply = result => wire.write('resource_pack_receive', { hash: offer.hash, uuid: offer.uuid, result })
    if (theirs(offer.url)) {
      // The server's own, which Calcite sends before `login` and waits for, or a plugin's, which comes right after that.
      report.own = (report.own ?? 0) + 1
      report.at = offer.url
      reply(3)
      reply(0)
      return
    }
    report.offers++
    if (!answer) return
    times.offer = Date.now() - started
    try {
      await ANSWERS[answer].sends(reply, async () => {
        const response = await fetch(offer.url)
        const bytes = Buffer.from(await response.arrayBuffer())
        const sha1 = crypto.createHash('sha1').update(bytes).digest('hex')
        report.pack = { url: offer.url, status: response.status, bytes: bytes.length, sha1 }
        if (response.status !== 200 || sha1 !== offer.hash) report.problems.push(`the pack at ${offer.url} is not the one offered`)
      })
    } catch (e) {
      report.problems.push(`answering the offer: ${e.message}`)
    }
  })
  try {
    await joined
    times.spawn = Date.now() - started
    report.times = times
    if (report.offers !== (answer ? 1 : 0)) report.problems.push(`${report.offers} offers of Refract's, expected ${answer ? 'one' : 'none'}`)
    await sleep(500)
    report.blocks = Object.fromEntries(SCENE.map(([block], i) => [block, shown(client, place(i))]))
    report.lent = lentOn(protocol).map((_, pair) => [0, 1].map(i => shown(client, placeLent(pair, i))))
    await server.order(`gamemode survival ${username}`)
    await server.order(`clear ${username}`)
    for (const [i, [item]] of ITEMS.entries()) await server.setSlot(36 + i, item, 3)
    await until(() => ITEMS.every((_, i) => client.bot.inventory.slots[36 + i]), 5000)
    report.items = Object.fromEntries(ITEMS.map(([item], i) => [item, stackLook(client, 36 + i)]))
    // Each stack up and down again with the mouse, three rows higher.
    for (const i of ITEMS.keys()) {
      await client.click(36 + i)
      await sleep(120)
      await client.click(9 + i)
      await sleep(120)
    }
    await sleep(400)
    const kept = await server.inventory()
    for (const [i, [item]] of ITEMS.entries()) {
      const got = kept[9 + i]
      if (got?.name !== item || got.count !== 3 || Object.keys(got.components).length) report.problems.push(`after a click the server has ${JSON.stringify(got)}, not 3 ${item}`)
    }
    report.moved = Object.fromEntries(ITEMS.map(([item], i) => [item, stackLook(client, 9 + i)]))
    if (byWear(protocol) && answer && ANSWERS[answer].look) {
      await handItems(client, server, report)
      await wornItems(client, server, report, hides)
    }
    client.alive()
    return { client, report }
  } catch (e) {
    report.problems.push(e.message)
    return { client, report }
  }
}

// A block that is its usual stand-in in either hand and itself everywhere else, as the player takes another slot, throws
// one away, and moves it. `report.hand` gets [when, what is seen, whether it is in a hand].
const IN_HAND = 'moss_block'
async function handItems (client, server, report) {
  const look = slot => stackLook(client, slot)
  const hand = report.hand = []
  const see = async (when, slots) => {
    await sleep(400)
    for (const [slot, held] of slots) hand.push([`${when}, slot ${slot}`, look(slot), held])
  }
  await client.select(0)
  for (const slot of [36, 37, 45]) await server.setSlot(slot, IN_HAND, 3)
  await see('at first', [[36, true], [37, false], [45, true]])
  await client.select(1)
  await see('with the next slot in the hand', [[36, false], [37, true], [45, true]])
  client.dropHeld(false)
  await client.select(0)
  await see('once one is thrown away', [[36, true], [37, false]])
  const left = client.bot.inventory.slots[37]?.count
  await client.click(36)
  await sleep(120)
  await client.click(27)
  await see('moved to the pack', [[27, false]])
  const has = await server.inventory()
  for (const [slot, count] of [[27, 3], [37, 2], [45, 3]]) {
    if (has[slot]?.name !== IN_HAND || has[slot].count !== count || Object.keys(has[slot].components).length) report.problems.push(`the server has ${JSON.stringify(has[slot])} in slot ${slot}, not ${count} ${IN_HAND}`)
  }
  if (left !== 2) report.problems.push(`${left} ${IN_HAND} are left of 3 once one is thrown away`)
  for (const slot of [27, 37, 45]) await server.setSlot(slot, 'air', 1)
}

// The same for items told by their wear, which must not change what the server has.
async function wornItems (client, server, report, hides) {
  for (const [i, [item]] of WORN.entries()) await server.setSlot(36 + i, item, 1)
  await until(() => WORN.every((_, i) => client.bot.inventory.slots[36 + i]), 5000)
  const look = from => WORN.map((_, i) => stackLook(client, from + i))
  report.worn = look(36)
  for (const i of WORN.keys()) {
    await client.click(36 + i)
    await sleep(120)
    await client.click(18 + i)
    await sleep(120)
  }
  await sleep(400)
  const kept = await server.inventory()
  const moved = look(18)
  for (const [i, [item, want, has]] of WORN.entries()) {
    const got = kept[18 + i]
    const left = Object.fromEntries(Object.entries(got?.components ?? {}).map(([k, v]) => [k.replace('minecraft:', ''), v]))
    if (got?.name !== item.split('[')[0] || JSON.stringify(left) !== JSON.stringify(has)) report.problems.push(`after a click the server has ${JSON.stringify(got)}, not ${item}`)
    // What would go as that item for its look goes as its usual stand-in.
    const hidden = hides && want.source.startsWith(`^${hides}:`) && !item.startsWith(hides)
    for (const seen of [report.worn[i], moved[i]]) if (want.test(seen) === !!hidden) report.problems.push(`${item} shows as ${seen}, expected ${hidden ? 'its usual stand-in' : want}`)
  }
}

// `plain` has the items and the blocks that keep their usual look all the same. The two go by different files of the pack.
function expect (report, protocol, dressed, usual, plain = { items: new Set(), blocks: new Set() }) {
  for (const row of SCENE) {
    const [block] = row
    const seen = report.blocks?.[block]
    const why = dressed && !plain.blocks.has(block) ? dressedProblem(row, protocol, seen, usual.blocks[block]) : seen === usual.blocks[block] ? null : `expected ${usual.blocks[block]}`
    if (why) report.problems.push(`${block} shows as ${seen}, ${why}`)
  }
  // Without its look a newer block is what it usually is, and with it the real one mustn't show the same.
  const lent = lentOn(protocol)
  let kept = 0
  for (const [pair, ids] of lent.entries()) {
    const [newer, real] = ids.map(stateText)
    const [one, other] = report.lent?.[pair] ?? []
    const look = dressed && !dressedProblem([newer], protocol, one)
    if (look) kept++
    if (look ? one === other : one !== usual.lent[pair][0]) report.problems.push(`${newer} shows as ${one}, and ${real} as ${other}`)
  }
  // The server's own pack changes one file, and that is no reason to hide the rest.
  if (dressed && kept < (plain.blocks.size + plain.items.size ? lent.length / 2 : lent.length)) report.problems.push(`only ${kept} of ${lent.length} blocks have their look`)
  for (const row of ITEMS) {
    const [item] = row
    const want = dressed && !plain.items.has(item) ? dressedItem(row, protocol, usual.items[item]) : usual.items[item]
    for (const when of ['items', 'moved']) {
      const seen = report[when]?.[item]
      if (want instanceof RegExp ? !want.test(seen) : seen !== want) report.problems.push(`${item} (${when}) shows as ${seen}, expected ${want}`)
    }
  }
  if (dressed) {
    for (const [when, seen, held] of report.hand ?? []) {
      if (held ? seen !== usual.items[IN_HAND] : !RESTING.test(seen)) report.problems.push(`${IN_HAND} ${when} shows as ${seen}, expected ${held ? usual.items[IN_HAND] : RESTING}`)
    }
  }
  const worn = Object.values(report.items ?? {}).filter(seen => STACK.test(seen) || RESTING.test(seen))
  if (new Set(worn).size !== worn.length) report.problems.push(`two items share a look: ${worn.join(', ')}`)
}

/** Refract holds the world back for this long when a game says nothing about its pack (docs/dev/LEGACY_TEXTURES.md). */
const HELD = 30000

/** Has `client` download each pack it is offered and say so, as a game does whose player said yes. `took` hears of each. */
export function takePacks (client, took = () => {}) {
  const modern = client.protocol > 775
  const offered = async offer => {
    const reply = result => (modern ? client.client.send.bind(client.client) : client.wire.write.bind(client.wire))('resource_pack_receive', { hash: offer.hash, uuid: offer.uuid, result })
    reply(3)
    const response = await fetch(offer.url)
    const sha1 = crypto.createHash('sha1').update(Buffer.from(await response.arrayBuffer())).digest('hex')
    reply(0)
    return { url: offer.url, status: response.status, sha1 }
  }
  const heard = offer => took(offered(offer))
  if (modern) {
    client.observe = function (name, p) {
      if (name === 'add_resource_pack') heard(p)
      return ModernDriver.prototype.observe.call(this, name, p)
    }
    return () => {}
  }
  // The wire is there once the client has begun to connect.
  return () => client.wire?.on(client.protocol < 765 ? 'resource_pack_send' : 'add_resource_pack', heard)
}

/** A player whose game says nothing about the pack. They come in all the same, once Refract has waited for them. */
async function neverAnswers ({ protocol, port, backend, logDir, log }) {
  const username = `Silent${protocol}`
  const report = { protocol, answer: `${gameVersionOf(protocol)}, never answers`, problems: [], parseErrors: [], handlerErrors: [] }
  const client = new MineflayerDriver({ port, protocol, username, trace: path.join(logDir, `${username}.txt`), report, log })
  const began = Date.now()
  try {
    await client.connect(HELD + 15000)
    report.times = { spawn: Date.now() - began }
    if (report.times.spawn < HELD - 1000) report.problems.push(`in after ${report.times.spawn} ms, so nobody waited for an answer`)
    client.alive()
    report.problems.push(...faultLines(backend.proc.lines, username), ...report.parseErrors.map(e => `parse error: ${JSON.stringify(e)}`), ...report.handlerErrors.map(e => `handler: ${JSON.stringify(e)}`))
  } catch (e) {
    report.problems.push(e.message)
  }
  await client.quit()
  return report
}

/**
 * Drag and drop: a server that has run once with nothing set up, then `refract.calcite` in its
 * `plugins/` and a restart. One player of each protocol joins while it runs. Whoever has a pack is
 * offered it and gets it from the address they joined on, and nobody else is asked anything. Two more, on
 * versions of their own, never answer.
 */
export async function runFresh ({ protocols, task, plugin, calcite, logDir, log }) {
  const { backend: port } = portsFor(task)
  fs.mkdirSync(logDir, { recursive: true })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-fresh-'))
  const packs = JSON.parse(fs.readFileSync(path.join(repoRoot(), 'tools', 'textures', 'made.json'))).packs
  const report = { ok: false, problems: [], runs: [] }
  try {
    const first = await startCalcite({ port, calcite, fresh: true, dir, keep: true, copyLogTo: path.join(logDir, 'first start.log') })
    await first.stop()
    const settings = path.join(dir, 'calcite.properties')
    const untouched = fs.readFileSync(settings, 'utf8')
    const backend = await startCalcite({ port, plugin, calcite, fresh: true, dir, keep: true, copyLogTo: path.join(logDir, 'with Refract.log') })
    const started = Date.now()
    try {
      const ready = () => backend.proc.lines.some(l => /Newer textures are ready/.test(l))
      if (!await until(ready, 90000)) throw new Error('the plugin made no packs')
      report.packsAfter = Date.now() - started
      const waiting = [...protocols]
      const next = async () => {
        while (waiting.length) {
          // Calcite counts a server that has run for three minutes, and this one is not to be counted.
          if (Date.now() - started > 160000) throw new Error(`no time left for ${waiting.join(', ')}`)
          report.runs.push(await dropIn({ protocol: waiting.shift(), port, backend, packs, logDir, log }))
        }
      }
      const silent = Promise.all([754, 763].filter(p => protocols.includes(p)).map(protocol => neverAnswers({ protocol, port, backend, logDir, log })))
      await Promise.all([next(), next(), next()])
      report.silent = await silent
    } finally {
      await backend.stop()
    }
    if (fs.readFileSync(settings, 'utf8') !== untouched) report.problems.push('calcite.properties changed')
  } finally {
    await removeDir(dir)
  }
  report.runs.sort((a, b) => a.protocol - b.protocol)
  const held = report.silent ?? []
  report.ok = report.problems.length === 0 && report.runs.length === protocols.length && [...report.runs, ...held].every(r => r.problems.length === 0)
  return report
}

/** What the guide of 0.1.0 had owners of older Calcite builds write into `plugins/capabilities.toml`. */
const GRANT_OF_0_1_0 = '[plugins.refract]\ngrant = ["raw_packets"]\n'

/** When each pack in the server's folder was written, by the SHA-1 it is named after. */
function packFiles (dir) {
  const folder = packsIn(dir)
  if (!fs.existsSync(folder)) return new Map()
  return new Map(fs.readdirSync(folder).filter(f => f.endsWith('.zip')).map(f => [f.slice(0, -4), fs.statSync(path.join(folder, f)).mtimeMs]))
}

/**
 * What an update did with the packs: the ones it `kept`, `made` and deleted (`gone`), and what is wrong with that. `before`
 * and `after` are as `packFiles` gives them, `wanted` are the names of the packs of the new version. Unless the older version
 * was `done` with them, they are all made again, because one of them may be cut short.
 */
export function packsAfterUpdate (before, after, wanted, done = true) {
  const kept = wanted.filter(name => before.has(name) && after.get(name) === before.get(name))
  const again = wanted.filter(name => before.has(name) && after.has(name) && after.get(name) !== before.get(name))
  const missing = wanted.filter(name => !after.has(name))
  const left = [...after.keys()].filter(name => !wanted.includes(name))
  const problems = []
  if (done && again.length) problems.push(`${again.length} packs that were there were made again: ${again[0]}`)
  if (missing.length) problems.push(`${missing.length} packs aren't there after the update: ${missing[0]}`)
  if (left.length) problems.push(`${left.length} packs of the older version are still there: ${left[0]}`)
  return { before: before.size, kept: kept.length, made: wanted.length - kept.length - missing.length, gone: [...before.keys()].filter(name => !after.has(name)).length, problems }
}

/**
 * An update: a server that has run and been played on with an older `refract.calcite`, then the new file in the
 * place of the old one and a start in the same folder. With `grant` its owner had also written down what 0.1.0 asked
 * for. One player of each protocol joins, on every version that has a pack with it. Without `grant` the older version
 * gets to make its packs, and the new one has to keep those that are still right. With it, it is stopped as soon as
 * everyone has played.
 */
export async function runUpdate ({ protocols, before, plugin, grant, task, calcite, logDir, log }) {
  const { backend: port } = portsFor(task)
  fs.mkdirSync(logDir, { recursive: true })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-update-'))
  const packs = JSON.parse(fs.readFileSync(path.join(repoRoot(), 'tools', 'textures', 'made.json'))).packs
  const report = { grant: !!grant, ok: false, problems: [], runs: [] }
  const loaded = backend => backend.proc.lines.find(l => /Loaded plugin refract/.test(l))?.replace(/^.*?Loaded/, 'Loaded')
  const start = (name, options) => startCalcite({ port, calcite, dir, keep: true, sounds: true, copyLogTo: path.join(logDir, `${name}.log`), ...options })
  try {
    let done = false
    let backend = await start('before', { plugin: before, capabilities: grant ? GRANT_OF_0_1_0 : undefined })
    try {
      report.before = loaded(backend)
      if (!report.before) report.problems.push('the older version did not load')
      for (const protocol of protocols.filter(p => p <= 775)) {
        const bot = new MineflayerDriver({ port, protocol, username: `Update${protocol}`, trace: path.join(logDir, `before-${protocol}.txt`), report: { parseErrors: [], handlerErrors: [] }, log })
        await joinWithPack(bot)
        await bot.quit()
      }
      // 0.1.0 made none.
      const lines = backend.proc.lines
      if (!grant && lines.some(l => /Fetching the textures/.test(l)) && !await until(() => lines.some(l => READY.test(l)), READY_WITHIN)) report.problems.push('the older version made no packs')
      done = lines.some(l => READY.test(l))
    } finally {
      await backend.stop()
    }
    const there = packFiles(dir)
    fs.rmSync(path.join(dir, 'plugins', 'refract.calcite'))
    backend = await start('after', { plugin })
    try {
      const began = Date.now()
      if (!await until(() => backend.proc.lines.some(l => READY.test(l)), READY_WITHIN)) report.problems.push('the plugin made no packs')
      report.packsAfter = Date.now() - began
      const { problems, ...packsThen } = packsAfterUpdate(there, packFiles(dir), packs.map(p => p.sha1), done)
      report.packs = packsThen
      report.problems.push(...problems)
      report.after = loaded(backend)
      if (!report.after || report.after === report.before) report.problems.push(`the server says "${report.after}" after the update`)
      for (const protocol of protocols) report.runs.push(await dropIn({ protocol, port, backend, packs, logDir, log, name: 'Update' }))
    } finally {
      await backend.stop()
    }
  } catch (e) {
    report.problems.push(e.message)
  } finally {
    await removeDir(dir)
  }
  report.ok = report.problems.length === 0 && report.runs.length === protocols.length && report.runs.every(r => r.problems.length === 0)
  return report
}

/** Joins as a game whose player says yes to the pack, and so without waiting out the time Refract gives an answer. */
async function joinWithPack (bot) {
  const listen = takePacks(bot, taken => taken.catch(() => {}))
  const joined = bot.connect(45000)
  listen()
  await joined
}

const GRANTED = fs.readFileSync(path.join(repoRoot(), 'plugin', 'capabilities.toml'), 'utf8')
const TIGHT = `${GRANTED}tick-budget-ms = 1\nframe-budget-ms = 10\n`
// Half the usual time for a packet: nobody may come near what gets a player thrown out.
const HALF = `${GRANTED}frame-budget-ms = 10\n`

/** Keeps every core busy eight times over until it is stopped. */
function keepBusy () {
  const all = Array.from({ length: 8 * os.availableParallelism() }, () => spawn(process.execPath, ['-e', 'for (;;);'], { stdio: 'ignore' }))
  const stop = () => { for (const p of all) p.kill('SIGKILL') }
  const forget = onCleanup(stop)
  return () => { forget(); stop() }
}

/**
 * The first start of a server with Refract as its owner may meet it, and then the players of `protocols`:
 * - `empty`: nobody joins until the server has stopped its ticks, as it does after a minute with nobody on.
 * - `busy`: the machine has far more to do than it can from before the start until the packs are ready, so
 *   Calcite drops calls of the plugin that take too long. For a machine of its own, not for anyone's desk.
 * - `tight`: the plugin has 1 ms of a tick instead of 10, as if the server were ten times as slow.
 */
export async function runFirstStart ({ when, protocols, task, plugin, calcite, logDir, log }) {
  const { backend: port } = portsFor(task)
  fs.mkdirSync(logDir, { recursive: true })
  const packs = JSON.parse(fs.readFileSync(path.join(repoRoot(), 'tools', 'textures', 'made.json'))).packs
  const report = { when, ok: false, problems: [], runs: [] }
  const count = line => backend.proc.lines.filter(l => line.test(l)).length
  const ready = () => count(/Newer textures are ready/) > 0
  const rest = when === 'busy' ? keepBusy() : () => {}
  let backend
  try {
    const began = Date.now()
    backend = await startCalcite({ port, plugin, calcite, pluginConfig: 'newer_textures_1_8 = true\n', capabilities: when === 'tight' ? TIGHT : undefined, copyLogTo: path.join(logDir, `${when}.log`), readyTimeoutMs: 300000 })
    report.startedAfter = Date.now() - began
    const made = await until(ready, when === 'empty' ? READY_WITHIN : 2 * READY_WITHIN)
    report.packsAfter = Date.now() - began - report.startedAfter
    report.pausedFirst = count(PAUSED) > 0
    rest()
    if (!made) throw new Error('the plugin made no packs')
    if (when === 'empty') {
      if (!await until(() => count(PAUSED) > 0, 90000)) throw new Error('the server never paused')
      await sleep(15000)
    }
    for (const protocol of protocols) report.runs.push(await dropIn({ protocol, port, backend, packs, logDir, log, name: { busy: 'Busy', empty: 'Empty', tight: 'Tight' }[when], on18: true }))
  } catch (e) {
    report.problems.push(e.stack)
  } finally {
    rest()
    if (backend) report.dropped = count(/ran over its time budget/)
    await backend?.stop()
    report.profile = backend?.profile
  }
  report.ok = report.problems.length === 0 && report.runs.length === protocols.length && report.runs.every(r => r.problems.length === 0)
  return report
}

/**
 * Players of `protocols` who join a server while it makes its packs for the first time, all at once. `soon`: the packs
 * take a few seconds, and everyone gets theirs before the world. `late`: they take half a minute, so everyone is let in
 * after ten seconds with the usual stand-ins, and stays. They are offered the pack in the world, and with it the block and the item
 * they have change. `never`: they can't be made, so nobody waits.
 */
export async function runEarly ({ protocols, task, plugin, calcite, logDir, log }) {
  const { backend: port, spare } = portsFor(task)
  fs.mkdirSync(logDir, { recursive: true })
  const packs = JSON.parse(fs.readFileSync(path.join(repoRoot(), 'tools', 'textures', 'made.json'))).packs
  const report = { ok: false, problems: [], runs: [] }
  for (const [when, delay] of [['soon', 400], ['late', 2700], ['never', null]]) {
    const mojang = await slowMojang(spare[0], delay)
    let backend
    try {
      backend = await startCalcite({ port, plugin, calcite, pluginConfig: `newer_textures_1_8 = true\nnewer_textures_source = "${mojang.source}"\n`, capabilities: HALF, copyLogTo: path.join(logDir, `${when}.log`) })
      const ready = () => backend.proc.lines.some(l => /Newer textures are ready/.test(l))
      const stays = when === 'late' ? ready : undefined
      const all = (name, given) => Promise.all(protocols.map(protocol => dropIn({ protocol, port, backend, packs: given, logDir, log, name, on18: true, stays })))
      if (ready()) report.problems.push(`${when}: the packs were there before the players`)
      if (when === 'never' && !await until(() => backend.proc.lines.some(l => /No newer textures for/.test(l)), READY_WITHIN)) throw new Error('the plugin did not give up')
      const runs = await all(when, when === 'soon' || stays ? packs : [])
      for (const r of runs) {
        r.answer = `${when}, ${r.answer}`
        // A game leaves that hears nothing for 30 seconds, and nobody likes to wait.
        if (!(r.times?.spawn < (when === 'never' ? 6000 : 16000))) r.problems.push(`in the world after ${r.times?.spawn} ms`)
      }
      report.runs.push(...runs)
    } catch (e) {
      report.problems.push(`${when}: ${e.stack}`)
    } finally {
      await backend?.stop()
      await mojang.stop()
    }
    // A step of making the packs that Calcite drops is taken again. A packet throws the player out.
    const over = overBudget(backend?.proc.lines.filter(l => /packet/.test(l)) ?? [])
    if (over) report.problems.push(`${when}: ${over}`)
    report.slowestMs = { ...report.slowestMs, [when]: backend?.profile?.slowestMs }
  }
  report.ok = report.problems.length === 0 && report.runs.length === 3 * protocols.length && report.runs.every(r => r.problems.length === 0)
  return report
}

/**
 * A server whose packs outlive it: the players of `protocols` join it as it is, after a `restart` with
 * nobody on, after one with a player of an older version on, and after a stop and a start. Each time
 * each is offered its pack and gets it. On Linux and macOS the first of the restarts is a hot one,
 * where a new process takes over from the old. The textures are fetched only once.
 */
export async function runRestarts ({ protocols, task, plugin, calcite, logDir, log }) {
  const { backend: port } = portsFor(task)
  fs.mkdirSync(logDir, { recursive: true })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-restarts-'))
  const packs = JSON.parse(fs.readFileSync(path.join(repoRoot(), 'tools', 'textures', 'made.json'))).packs
  const report = { ok: false, problems: [], runs: [], took: {}, hot: 0, stopped: 0 }
  const start = (name, options) => startCalcite({ port, calcite, dir, keep: true, pluginConfig: 'newer_textures_1_8 = true\n', copyLogTo: path.join(logDir, `${name}.log`), ...options })
  const count = (line) => backend.proc.lines.filter(l => line.test(l)).length
  const READY = /Newer textures are ready/
  const FETCHES = /Fetching the textures/
  // The old process lives on for a few seconds, and once ended it has taken the packs with it.
  const LET_GO = /so this one (lets go|sends its players there)/
  let backend
  const round = async (when, ready) => {
    const began = Date.now()
    if (!await until(ready, READY_WITHIN)) throw new Error(`${when}: the server or its packs did not come`)
    report.took[when] = Date.now() - began
    await sleep(3000)
    const at = report.runs.length
    const waiting = [...protocols]
    const next = async () => {
      while (waiting.length) {
        const run = await dropIn({ protocol: waiting.shift(), port, backend, packs, logDir, log, name: `R${at}v`, on18: true })
        report.runs.push({ ...run, answer: `${when}: ${run.answer}` })
      }
    }
    await Promise.all([next(), next(), next()])
  }
  /** Starts the server again in its folder, where the packs' textures are kept from the last time. */
  const again = async (when, name) => {
    await backend.stop()
    backend = await start(name)
    await round(when, () => count(READY) > 0)
    if (count(FETCHES)) report.problems.push(`${when}: the textures were fetched again`)
  }
  /**
   * Types `restart`. Calcite goes on in a new process where it can. Where it can't, it tells its
   * players to join again and ends, and whatever runs it has to start it (its docs/hosting.md).
   */
  const restart = async (when, name, command = 'restart') => {
    const [done, ready, gone, fetched] = [UP, READY, LET_GO, FETCHES].map(count)
    const hot = () => count(UP) > done && count(READY) > ready && count(LET_GO) > gone
    backend.command(command)
    await until(() => hot() || !backend.proc.alive(), READY_WITHIN)
    if (backend.proc.alive()) {
      report.hot++
      await round(when, hot)
      if (count(FETCHES) > fetched) report.problems.push(`${when}: the textures were fetched again`)
      return
    }
    report.stopped++
    const { code } = await backend.proc.exited
    if (code !== 0) report.problems.push(`${when}: the server ended with ${code}`)
    await again(when, name)
  }
  try {
    backend = await start('first', { plugin })
    await round('first start', () => count(READY) > 0)
    if (count(FETCHES) !== 1) report.problems.push(`the textures were fetched ${count(FETCHES)} times at first`)
    await restart('restart', 'after-restart')
    const older = async (username, protocol) => {
      const bot = new MineflayerDriver({ port, protocol, username, trace: path.join(logDir, `${username}.txt`), report: { parseErrors: [], handlerErrors: [] }, log })
      await joinWithPack(bot)
      return bot
    }
    // Two whose connections a plugin translates, on versions of their own.
    const stays = [await older('Stays', 754), await older('Also', 763)]
    // One on the server's own version, whose connection the new process can take over.
    const own = new ModernDriver({ port, protocol: 779, username: 'Own', trace: path.join(logDir, 'own.txt'), report: { parseErrors: [], handlerErrors: [] }, log })
    await own.connect(45000)
    await restart('restart with players on', 'after-second-restart')
    const told = (bots) => {
      for (const bot of bots) {
        log(`  after the restart, on ${bot.protocol}: ${bot.ended ?? 'still on'}`)
        if (!/Join again/.test(bot.ended ?? '')) report.problems.push(`a player on an older version was not told to join again: ${bot.ended}`)
      }
    }
    // A Calcite with plugin API 1.20 hands them on too, and restart.js looks at how they go on there.
    const kept = process.platform !== 'win32' && stays.every(bot => !bot.ended)
    if (kept) log('  the players on older versions are still on too')
    else told(stays)
    log(`  the one on the server's version ${own.ended ?? 'is still on'}`)
    if (process.platform !== 'win32') {
      if (own.ended) report.problems.push(`the player on the server's own version was disconnected: ${own.ended}`)
      const listed = () => backend.proc.lines.filter(l => l.includes(`There are ${kept ? 3 : 1} of a max of `) && l.includes('Own')).length
      const before = listed()
      backend.command('list')
      if (!await until(() => listed() > before, 10000)) report.problems.push("the new process does not list who stayed, and nobody else")
    }
    for (const bot of stays) await bot.quit()
    await own.quit()
    const last = [await older('Third', 754), await older('Fourth', 763)]
    await restart('restart transfer with older players on', 'after-transfer', 'restart transfer')
    told(last)
    for (const bot of last) await bot.quit()
    const faults = backend.proc.lines.filter(l => /crash-reports|faulted|was disabled|over budget/i.test(l))
    if (faults.length) report.problems.push(`the plugin had faults: ${faults.slice(0, 3).join(' | ')}`)
    // On Windows Calcite can't restart in place, and whoever runs it has to start it again.
    const hot = process.platform === 'win32' ? 0 : 3
    if (report.hot !== hot) report.problems.push(`${report.hot} restarts were hot, not ${hot}`)
    if (count(/RESTART FAILED|Restart failed/)) report.problems.push('a restart failed')
    await again('stop and start', 'last')
  } catch (e) {
    report.problems.push(e.stack)
  } finally {
    await backend?.stop()
    await removeDir(dir)
  }
  report.ok = report.problems.length === 0 && report.runs.length === 5 * protocols.length && report.runs.every(r => r.problems.length === 0)
  return report
}

async function dropIn ({ protocol, port, backend, packs, logDir, log, name = 'Fresh', on18 = false, stays }) {
  const username = `${name}${protocol}`
  // The textures on 1.8 are off until the server's owner turns them on (docs/dev/LEGACY_TEXTURES.md).
  const pack = protocol === 47 && !on18 ? undefined : packs.find(p => p.protocols.includes(protocol))
  const report = { protocol, answer: `${gameVersionOf(protocol)}, ${pack ? 'has a pack' : 'has none'}`, problems: [], parseErrors: [], handlerErrors: [], offers: 0 }
  const modern = protocol > 775
  const client = new (modern ? ModernDriver : MineflayerDriver)({ port, protocol, username, trace: path.join(logDir, `${name === 'Fresh' ? '' : name}${protocol}.txt`), report, log })
  const listen = takePacks(client, async taken => {
    report.offers++
    try {
      report.pack = await taken
    } catch (e) {
      report.problems.push(`fetching the pack: ${e.message}`)
    }
  })
  const started = Date.now()
  const joined = client.connect(45000)
  listen()
  const look = () => {
    if (!modern) return stackLook(client, 36)
    const { itemId, itemCount, components } = client.inventory[36]
    const model = components?.find(c => c.type === 'item_model')?.data
    return itemCount ? client.itemNames.get(itemId) + (model ? ` ${model}` : '') : null
  }
  // The player has a block in sight and an item in the hand when the packs are ready, and both come once more.
  const changes = async (own) => {
    // 26.3 has the amethyst shard itself.
    const [item, block] = [modern ? ['ice_crystal'] : ITEMS.find(([item]) => item === 'amethyst_shard'), SCENE[10]]
    const seen = () => ({ item: look(), block: modern ? null : shown(client, LATER) })
    // The others may have set it already. Nothing is there before somebody is in the world.
    backend.command(`setblock ${LATER.x} ${LATER.y} ${LATER.z} minecraft:${block[0]}`)
    await own.setSlot(36, item[0], 3)
    await until(() => look() && (modern || !/^(0:0|air)$/.test(shown(client, LATER) ?? 'air')), 5000)
    const before = seen()
    if (report.offers || stays()) report.problems.push('the pack was there before the player had looked around')
    if (!await until(stays, READY_WITHIN)) throw new Error('the plugin made no packs')
    await until(() => report.pack, 10000)
    report.times.pack = Date.now() - started
    const want = modern ? `${before.item} minecraft:${item[0]}` : dressedItem(item, protocol, before.item)
    const wrong = () => {
      const now = seen()
      const problems = []
      if (want instanceof RegExp ? !want.test(now.item) : now.item !== want) problems.push(`${item[0]} in the hand is still ${now.item}, expected ${want}`)
      const why = modern ? null : dressedProblem(block, protocol, now.block, before.block)
      if (why) problems.push(`${block[0]} in sight is still ${now.block}, ${why}`)
      return problems
    }
    await until(() => !wrong().length, 5000)
    report.problems.push(...wrong())
    await own.setSlot(36, 'air')
    await until(() => !look(), 5000)
  }
  try {
    await joined
    report.times = { spawn: Date.now() - started }
    const own = new ServerView(backend, username)
    if (stays && pack) await changes(own)
    if (pack) await until(() => report.pack, 10000)
    else await sleep(2000)
    if (report.offers !== (pack ? 1 : 0)) report.problems.push(`${report.offers} offers`)
    if (pack && report.pack?.url !== `http://127.0.0.1:${port}/${pack.sha1}.zip`) report.problems.push(`the pack is offered at ${report.pack?.url}`)
    if (pack && (report.pack?.status !== 200 || report.pack.sha1 !== pack.sha1)) report.problems.push(`the download gave ${JSON.stringify(report.pack)}`)
    if (byWear(protocol)) {
      // Without the pack the stand-in is worn by the same share, 95 of 190 uses.
      const [item, want] = pack ? WORN[1] : [WORN[1][0], /^iron_pickaxe:125$/]
      await own.setSlot(37, item)
      await until(() => stackLook(client, 37), 5000)
      report.worn = stackLook(client, 37)
      if (!want.test(report.worn)) report.problems.push(`${item} shows as ${report.worn}`)
    }
    await own.setSlot(36, 'amethyst_shard', 3)
    await until(look, 5000)
    report.shard = look()
    const [item, id] = ITEMS.find(([item]) => item === 'amethyst_shard')
    const dressed = protocol < 768 ? ` ${14000000 + id}` : ` minecraft:${item}`
    // On 1.8 no item has a look of its own, with the pack or without.
    const bare = !pack || protocol === 47
    const isMissing = !bare && !report.shard?.startsWith(item)
    const right = byWear(protocol) ? STACK.test(report.shard) : report.shard?.endsWith(dressed)
    if (!report.shard || (isMissing && !right) || (bare && report.shard.includes(' '))) report.problems.push(`${item} shows as ${report.shard}`)
    client.alive()
    report.problems.push(...faultLines(backend.proc.lines, username), ...report.parseErrors.map(e => `parse error: ${JSON.stringify(e)}`), ...report.handlerErrors.map(e => `handler: ${JSON.stringify(e)}`))
  } catch (e) {
    report.problems.push(e.message)
  }
  await client.quit()
  return report
}

/**
 * A server with a resource pack of its own, and one player of each of `protocols` at once who takes 35
 * seconds to say yes to it. The server waits in its configuration phase meanwhile. A game leaves that hears
 * nothing for 30 seconds, so none may be left that long without a word.
 */
export async function runSlowAnswer ({ protocols, task, plugin, calcite, logDir, log }) {
  const { backend: port } = portsFor(task)
  fs.mkdirSync(logDir, { recursive: true })
  const report = { ok: false, runs: [] }
  const backend = await startCalcite({ port, plugin, calcite, copyLogTo: path.join(logDir, 'server.log'), properties: { 'resource-pack': OWN, 'resource-pack-sha1': '0'.repeat(40) } })
  try {
    report.runs = await Promise.all(protocols.map(async protocol => {
      const run = { protocol, answer: `${gameVersionOf(protocol)}, answers after 35 s`, problems: [], parseErrors: [], handlerErrors: [], offers: [] }
      const username = `Slow${protocol}`
      const client = new MineflayerDriver({ port, protocol, username, trace: path.join(logDir, `${protocol}.txt`), report: run, log })
      const joined = client.connect(75000)
      const { wire } = client
      let heard = null
      let waiting = true
      run.silence = 0
      const listen = () => { if (waiting && heard) run.silence = Math.max(run.silence, Date.now() - heard); heard = Date.now() }
      wire.on('packet', listen)
      wire.once('login', () => { listen(); waiting = false })
      wire.on(protocol < 765 ? 'resource_pack_send' : 'add_resource_pack', async offer => {
        run.offers.push(offer.url)
        await sleep(35000)
        for (const result of [3, 0]) wire.write('resource_pack_receive', { hash: offer.hash, uuid: offer.uuid, result })
      })
      try {
        await joined
        if (run.offers.join() !== OWN) run.problems.push(`asked about ${run.offers.join(' and ') || 'nothing'}`)
        if (run.silence > 25000) run.problems.push(`heard nothing for ${run.silence} ms, and the game leaves after 30000`)
        await sleep(2000)
        client.alive()
        run.problems.push(...faultLines(backend.proc.lines, username), ...run.parseErrors.map(e => `parse error: ${JSON.stringify(e)}`), ...run.handlerErrors.map(e => `handler: ${JSON.stringify(e)}`))
      } catch (e) {
        run.problems.push(e.message)
      }
      await client.quit()
      return run
    }))
  } finally {
    await backend.stop()
  }
  report.ok = report.runs.every(r => r.problems.length === 0)
  return report
}

/**
 * Runs one protocol: the usual look first, then every answer, then a server with its own pack. With `packPlugin`, the test plugin
 * tests/harness/plugins/pack, also one with a plugin that brings files for the game.
 */
export async function runTextures ({ protocol, task, plugin, packPlugin, calcite, logDir, log }) {
  const ports = portsFor(task)
  fs.mkdirSync(logDir, { recursive: true })
  const report = { protocol, ok: false, runs: [] }
  const on = 'debug = true\nnewer_textures_1_8 = true\n'
  const withServer = async (name, options, run) => {
    const backend = await startCalcite({ port: ports.backend, plugin, calcite, gamemode: 'creative', copyLogTo: path.join(logDir, `${name}.log`), ...options })
    try {
      const shared = new ServerView(backend, 'RefractBot')
      if (name !== 'off' && !await until(() => backend.proc.lines.some(l => /Newer textures are ready/.test(l)), READY_WITHIN)) throw new Error('the plugin made no packs')
      const viewOf = username => Object.assign(new ServerView(backend, username), { ask: command => shared.ask(command) })
      // The scene is there before anyone joins, so it reaches them in chunks.
      await shared.order('forceload add 0 -16 31 47')
      // Or a sapling grows into a tree while the bots look around.
      await shared.order('gamerule minecraft:random_tick_speed 0')
      // Players start up to 10 blocks from here, so nobody stands on a pressure plate of the scene.
      await shared.order('setworldspawn 8 -60 -14')
      await sleep(1000)
      for (const [i, [block, ground]] of SCENE.entries()) {
        const p = place(i)
        if (ground) await shared.setBlock({ ...p, y: p.y - 1 }, ground)
        await shared.setBlock(p, block)
      }
      for (const [pair, ids] of lentOn(protocol).entries()) for (const [i, id] of ids.entries()) await shared.setBlock(placeLent(pair, i), stateText(id))
      const visits = await run((answer, n, theirs) => visit({
        server: viewOf(`Refract${answer ?? name}${n ?? ''}`), port: ports.backend, protocol, answer, hides: options.hides, theirs,
        username: `Refract${answer ?? name}${n ?? ''}`, trace: path.join(logDir, `${name}-${answer ?? 'none'}.txt`), log
      }), backend)
      await shared.setBlock(LATER, SCENE[10][0])
      await sleep(500)
      for (const { client, report: r } of visits) {
        if (client.ended) r.problems.push(client.ended)
        else r.later = shown(client, LATER)
        r.problems.push(...faultLines(backend.proc.lines, client.username), ...r.parseErrors.map(e => `parse error: ${JSON.stringify(e)}`), ...r.handlerErrors.map(e => `handler: ${JSON.stringify(e)}`))
        await client.quit()
        report.runs.push(r)
      }
      return visits.map(v => v.report)
    } finally {
      await backend.stop()
    }
  }
  // The usual look, on a server that lets Refract fetch and keep nothing.
  const [usual] = await withServer('off', { capabilities: '[plugins.refract]\ndeny = ["net_http", "files"]\n' }, async go => [await go(null)])
  if (usual.offers) usual.problems.push('an offer without packs')
  log(`${protocol}: usual look read, ${usual.problems.length} problems`)

  const answers = Object.keys(ANSWERS)
  const visits = await withServer('on', { pluginConfig: on }, go => Promise.all(answers.map(a => go(a))))
  for (const [i, answer] of answers.entries()) {
    expect(visits[i], protocol, ANSWERS[answer].look, usual)
    const why = ANSWERS[answer].look ? dressedProblem(SCENE[10], protocol, visits[i].later, usual.later) : visits[i].later === usual.later ? null : `expected ${usual.later}`
    if (why) visits[i].problems.push(`a later leaf litter shows as ${visits[i].later}, ${why}`)
  }

  // A server with a pack of its own: that one reaches the game, and Refract's only where it goes beside it.
  const pack = packFor(gameVersionOf(protocol))
  const withOwn = async (name, properties, dressed, plain) => {
    const [visited] = await withServer(name, { pluginConfig: on, properties }, async go => [await go(besideOwn(pack) ? 'yes' : null)])
    if (visited.own !== 1) visited.problems.push(`the server's own pack came ${visited.own ?? 0} times`)
    expect(visited, protocol, dressed, usual, plain)
  }
  const nowhere = { 'resource-pack': OWN, 'resource-pack-sha1': '0'.repeat(40) }
  const looks = looksOf(protocol)
  const goesAs = block => looks.has(stateId(block)) ? stateText(looks.get(stateId(block))).split('[')[0] : null
  // The blocks of the scene that go as `block`, whose files the server's own pack changes.
  const changed = block => new Set(SCENE.map(row => row[0]).filter(name => goesAs(name) === block))
  if (!looksIntoOwn(pack)) await withOwn('own', nowhere, besideOwn(pack))
  else {
    // The server's changes a stand-in and a block that Refract's needs. From 1.21.2 on an item with a look names a
    // model of its own, so what the server does to the stand-in's takes nothing from it.
    const { items, blocks, plain } = inCommon()
    if (!items[0]) throw new Error(`a copper nugget is no stand-in on ${gameVersionOf(protocol)}`)
    const files = await serveOwn(ports.spare[0], ownPack(gameVersionOf(protocol), { items, blocks }))
    try {
      await withOwn('own', files.properties, true, plain)
      if (files.ends() !== 1) report.runs.at(-1).problems.push(`Refract looked into the server's pack ${files.ends()} times`)
    } finally {
      await files.stop()
    }
    await withOwn('unread', nowhere, false)
  }
  const joined = protocol < 765 ? await withJoined() : 0
  const beside = packPlugin ? await withPlugin() : 0
  report.ok = report.runs.length === (looksIntoOwn(pack) ? 8 : 7) + joined + beside && report.runs.every(r => r.problems.length === 0)
  return report

  // What a pack that isn't Refract's changes: an item that lends its look, and a block that lends a state. With it, what of Refract's keeps its usual
  // stand-in then.
  function inCommon () {
    const item = protocol >= 477 ? usual.items.copper_nugget : byWear(protocol) ? 'stone_sword' : 'diamond'
    const block = pack.states ? goesAs(LITTER[0]) ?? 'stone' : 'stone'
    // From 1.21.2 on an item with a look names a model of its own, so what a pack does to the stand-in's takes nothing from it.
    const items = protocol >= 477 && protocol < 768 ? ITEMS.map(row => row[0]).filter(name => usual.items[name] === item) : []
    return { items: [item], blocks: [block], plain: { items: new Set(items), blocks: changed(block) } }
  }

  // A plugin's files, which Calcite makes a pack of. A game that holds several packs gets it on top of Refract's, up to 1.21.8 as a copy it can
  // read, which the second player is the first to get. One that holds only one gets it
  // alone at first, and one of both from the second player on. Returns how many players that takes.
  async function withPlugin () {
    const { items, blocks, plain } = inCommon()
    const bundle = withFiles(packPlugin, ownFiles(gameVersionOf(protocol), { items, blocks }), path.join(logDir, 'pack.calcite'))
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-plugin-pack-'))
    const options = { pluginConfig: on, beside: [bundle], hides: byWear(protocol) ? items[0] : undefined, dir, keep: true }
    const check = (visited, own, dressed) => {
      if ((visited.own ?? 0) !== own) visited.problems.push(`the plugin's pack came ${visited.own ?? 0} times, not ${own}`)
      expect(visited, protocol, dressed, usual, plain)
    }
    let at = ''
    try {
      if (besideOwn(pack)) {
        const theirs = url => !url.includes(pack.sha1)
        const copied = needsCopy(pack)
        // Whether the pack a visitor got from the plugin says its format in the way this game reads.
        const reads = async ({ report }) => {
          const bytes = Buffer.from(await (await fetch(report.at)).arrayBuffer())
          const { pack } = JSON.parse(new Jar('the plugin\'s pack', report.at, bytes).readPath('pack.mcmeta'))
          if (!Number.isInteger(pack.pack_format)) report.problems.push('this game can\'t read the plugin\'s pack')
        }
        const visits = await withServer('plugin', options, async (go, backend) => {
          const all = []
          if (copied) {
            all.push(await go('yes', 1, theirs))
            if (!await until(() => backend.proc.lines.some(l => COPIED.test(l)), 30000)) all[0].report.problems.push('no copy of the plugin\'s pack was made')
          }
          for (const answer of ['yes', 'slow', 'no']) {
            all.push(await go(answer, '', theirs))
            if (copied) await reads(all.at(-1))
          }
          return all
        })
        for (const visited of visits) check(visited, 1, visited.answer !== 'no')
        if (!copied) return visits.length
        // It is there for the first player after a restart.
        await removeDir(path.join(dir, 'world'))
        const [again] = await withServer('plugin-again', { ...options, plugin: undefined, beside: undefined }, async go => {
          await sleep(3000)
          const one = await go('yes', '', theirs)
          await reads(one)
          return [one]
        })
        check(again, 1, true)
        return visits.length + 1
      }
      const visits = await withServer('plugin', options, async (go, backend) => {
        const first = await go(null, 1, () => true)
        at = first.report.at
        if (!await until(() => backend.proc.lines.some(l => JOINED.test(l)), 30000)) first.report.problems.push('no pack of both was made')
        const all = [first]
        for (const answer of ['yes', 'no', 'failed']) all.push(await go(answer, '', url => url === at))
        return all
      })
      for (const [i, [own, dressed]] of [[1, false], [0, true], [0, false], [1, false]].entries()) check(visits[i], own, dressed)
      // It is there for the first player after a restart.
      await removeDir(path.join(dir, 'world'))
      const [again] = await withServer('plugin-again', { ...options, plugin: undefined, beside: undefined }, async go => { await sleep(3000); return [await go('yes', '', url => url === at)] })
      check(again, 0, true)
      return visits.length + 1
    } finally {
      await removeDir(dir)
    }
  }

  // These games hold only one pack. The first player gets the server's own as it is, and Refract makes one of both
  // for the next. Returns how many players that takes.
  async function withJoined () {
    const { items, blocks, plain } = inCommon()
    const theirs = ownPack(gameVersionOf(protocol), { items, blocks })
    const files = await serveOwn(ports.spare[0], theirs)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-joined-'))
    const options = { pluginConfig: on, properties: files.properties, hides: byWear(protocol) ? items[0] : undefined, dir, keep: true }
    const problem = why => report.runs.at(-1).problems.push(why)
    const check = (visited, own, dressed) => {
      if ((visited.own ?? 0) !== own) visited.problems.push(`the server's own pack came ${visited.own ?? 0} times, not ${own}`)
      expect(visited, protocol, dressed, usual, plain)
    }
    try {
      const [first, yes, no, failed] = await withServer('joined', options, async (go, backend) => {
        const visits = [await go(null, 1)]
        if (!await until(() => backend.proc.lines.some(l => JOINED.test(l)), 30000)) visits[0].report.problems.push('no pack of both was made')
        for (const answer of ['yes', 'no', 'failed']) visits.push(await go(answer))
        const { url } = visits[1].report.pack ?? {}
        if (url) {
          const both = Buffer.from(await (await fetch(url)).arrayBuffer())
          const files = theirs.readUInt32LE(theirs.length - 6)
          if (!both.subarray(0, files).equals(theirs.subarray(0, files))) visits[1].report.problems.push("the server's own files are not in it as they were")
        }
        return visits
      })
      check(first, 1, false)
      check(yes, 0, true)
      check(no, 0, false)
      // A game that couldn't fetch it is given the server's own after all.
      check(failed, 1, false)
      // All of it once, but for the 22 bytes a zip ends with: those it had when it looked into it.
      const fetched = () => files.asked() * theirs.length + files.inParts()
      const once = theirs.length - 22
      if (fetched() !== once) problem(`Refract fetched ${fetched()} bytes of the server's own pack, not ${once}`)
      // It is there for the first player after a restart, without fetching the server's own again.
      await removeDir(path.join(dir, 'world'))
      const [again] = await withServer('joined-again', { ...options, plugin: undefined }, async go => { await sleep(3000); return [await go('yes')] })
      check(again, 0, true)
      if (fetched() !== once) problem(`Refract fetched ${fetched()} bytes with the restart, not ${once}`)
      return 5
    } finally {
      await files.stop()
      await removeDir(dir)
    }
  }
}
