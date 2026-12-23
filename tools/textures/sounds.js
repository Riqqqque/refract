// The newer sounds an older game gets with its pack: which recordings, and under which names. Nothing of Mojang's is in the
// repository: a recording is known here by its name, its size and the SHA-1 Mojang lists it under, and the plugin fetches
// it from there. `sounds.txt` says what a sound is worth.
//
//   node tools/textures/sounds.js            what each version gets
//   node tools/textures/sounds.js 1.16.5     and every sound it lacks, with what is heard
//   node tools/textures/sounds.js --write    writes engine/gen/sounds.bin; --check says whether it is up to date
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { VERSIONS } from '../registries/collect.mjs'
import { sameAs, soundsOf } from '../registries/same.mjs'
import { CLIENTS } from './clients.js'
import { VERSION, about, fetched } from './jar.js'
import { ROOT, SHARED } from './places.js'
import { Bytes } from './recipe.js'

export const RECORDINGS = 'https://resources.download.minecraft.net'
export const addressOf = hash => `${RECORDINGS}/${hash.slice(0, 2)}/${hash}`

/** What a recording has to be worth for each KB, and how many bytes of them a player downloads at most. */
const LEAST = 0.6
const MOST = 5e6

const plain = name => name.replace(/^minecraft:/, '')
const NEWEST = Math.max(...Object.keys(VERSIONS).map(Number))

/** What `version` has: `files`, its recordings by name with their SHA-1 and size, and `sounds`, its sounds.json. */
export async function gameOf (version) {
  const { url, sha1 } = (await about(version)).assetIndex
  const kept = (hash, address) => fetched(path.join(SHARED, 'sounds', `${hash}.json`), address, hash).then(file => JSON.parse(fs.readFileSync(file, 'utf8')))
  const { objects } = await kept(sha1, url)
  const { hash } = objects['minecraft/sounds.json']
  const files = new Map()
  for (const [name, { hash, size }] of Object.entries(objects)) {
    const file = /^minecraft\/sounds\/(.*)\.ogg$/.exec(name)?.[1]
    if (file) files.set(file, { hash, size })
  }
  return { files, sounds: await kept(hash, addressOf(hash)) }
}

/** The recordings `sound` plays, each with how it is played: `{ file, volume, pitch, weight, stream }`. */
export function entriesOf ({ sounds }, sound, depth = 0) {
  return (sounds[sound]?.sounds ?? []).flatMap(s => {
    const { name, type, volume = 1, pitch = 1, weight = 1, stream = false } = typeof s === 'string' ? { name: s } : s
    if (type !== 'event') return [{ file: plain(name), volume, pitch, weight, stream }]
    // A parrot that imitates a zombie is the zombie's sound, higher and quieter.
    if (depth === 4) return []
    return entriesOf({ sounds }, plain(name), depth + 1).map(e => ({ ...e, volume: e.volume * volume, pitch: e.pitch * pitch }))
  })
}

/** The rules of sounds.txt, and what they say of a sound: `{ worth, again }`. */
export function rulesFrom (text) {
  const rules = text.split('\n').map(line => line.replace(/#.*/, '').trim()).filter(Boolean).map(line => {
    const [worth, again, ...sounds] = line.split(/\s+/)
    if (!(worth >= 0) || !(again >= 0) || !sounds.length) throw new Error(`sounds.txt can't be read: ${line}`)
    const fits = new RegExp(`^(?:${sounds.map(s => s.replaceAll('.', '\\.').replaceAll('*', '.*')).join('|')})$`)
    return { worth: Number(worth), again: Number(again), fits }
  })
  return sound => rules.find(r => r.fits.test(sound)) ?? { worth: 0, again: 0 }
}

/**
 * The recordings a game gets that has `own`, their names there by SHA-1, and lacks the sounds `lacked`: a set of files of
 * the newest game. The best for its size comes first, and what it is worth depends on what is there already.
 */
export function choose (newest, own, lacked, worthOf) {
  const sizeOf = file => newest.files.get(file).size / 1024
  const there = new Set()
  const sounds = lacked.map(sound => ({ ...worthOf(sound), files: [...new Set(entriesOf(newest, sound).map(e => e.file))], has: 0 }))
  const users = new Map()
  for (const s of sounds) {
    for (const file of s.files) (users.get(file) ?? users.set(file, []).get(file)).push(s)
    s.has = s.files.filter(file => own.has(newest.files.get(file).hash)).length
  }
  const left = new Set([...users.keys()].filter(file => !own.has(newest.files.get(file).hash)))
  for (let room = MOST; ;) {
    let best = null; let most = LEAST
    for (const file of left) {
      if (newest.files.get(file).size > room) continue
      const worth = users.get(file).reduce((sum, s) => sum + s.worth * s.again ** s.has, 0) / sizeOf(file)
      if (worth > most || (worth === most && best && file < best)) { best = file; most = worth }
    }
    if (!best) return there
    there.add(best)
    left.delete(best)
    room -= newest.files.get(best).size
    for (const s of users.get(best)) s.has++
  }
}

/** What every group of clients gets, by `CLIENTS`: `{ version, protocols, lacked, own, there, sounds }`. */
export async function soundPacks (clients = CLIENTS) {
  const worthOf = rulesFrom(fs.readFileSync(new URL('./sounds.txt', import.meta.url), 'utf8'))
  const newest = await gameOf(VERSION)
  const all = soundsOf(NEWEST)
  const packs = await Promise.all(clients.map(async ({ version, protocols }) => {
    const games = await Promise.all(protocols.map(p => gameOf(VERSIONS[p])))
    // Only what every game of the group has under the same name.
    const own = new Map([...games.at(-1).files].filter(([file, { hash }]) => games.every(g => g.files.get(file)?.hash === hash)).map(([file, { hash }]) => [hash, file]))
    // 1.8 has names of its own for its sounds, and no list says which are the same.
    const lacked = protocols[0] === 47 ? [] : all.filter(sound => entriesOf(newest, sound).length && protocols.some((p, i) => {
      // 1.16 and 1.17 have the steps on roots in their list, and no recording for them.
      const known = sameAs(sound, p)
      return known === null || !entriesOf(games[i], known).length
    }))
    const there = choose(newest, own, lacked, worthOf)
    const heard = file => there.has(file) || own.has(newest.files.get(file).hash)
    return { version, protocols, lacked, own, there, sounds: lacked.filter(sound => entriesOf(newest, sound).some(e => heard(e.file))) }
  }))
  return { newest, packs }
}

/** How a recording is played, in the bits that go with it: what isn't there is 1, or no. */
const VOLUME = 1; const PITCH = 2; const WEIGHT = 4; const STREAM = 8
const FORMAT = 1
const PREFIX = 'subtitles.'

const bits = (list, chosen) => {
  const out = Buffer.alloc(Math.ceil(list.length / 8))
  for (const [i, one] of list.entries()) if (chosen.has(one)) out[i >> 3] |= 1 << (i & 7)
  return out
}
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b }
const byBytes = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))

/** The engine's table, as engine/textures/sounds.calx reads it, which has the format. */
export function table ({ newest, packs }) {
  const made = packs.filter(p => p.there.size)
  const names = [...new Set(made.flatMap(p => p.sounds))].sort(byBytes)
  const wanted = new Set(names.flatMap(name => entriesOf(newest, name).map(e => e.file)))
  const hashOf = file => newest.files.get(file).hash
  const recordings = [...wanted].filter(file => made.some(p => p.there.has(file) || p.own.has(hashOf(file)))).sort(byBytes)
  const at = new Map(recordings.map((file, i) => [file, i]))
  const ids = soundsOf(NEWEST)

  const numbers = [u16(ids.length), ...ids.map(name => u16(names.indexOf(name) + 1))]
  const bodies = names.map(name => {
    const { subtitle = '' } = newest.sounds[name]
    if (subtitle && !subtitle.startsWith(PREFIX)) throw new Error(`${name}: the subtitle ${subtitle}`)
    const entries = entriesOf(newest, name).filter(e => at.has(e.file))
    const out = new Bytes().text(name).text(subtitle.slice(PREFIX.length)).varint(entries.length)
    for (const { file, volume, pitch, weight, stream } of entries) {
      out.varint(at.get(file)).raw([(volume !== 1 ? VOLUME : 0) | (pitch !== 1 ? PITCH : 0) | (weight !== 1 ? WEIGHT : 0) | (stream ? STREAM : 0)])
      if (volume !== 1) out.varint(Math.round(volume * 1000))
      if (pitch !== 1) out.varint(Math.round(pitch * 1000))
      if (weight !== 1) out.varint(weight)
    }
    return out.done()
  })
  const events = new Bytes().raw(u16(names.length))
  let from = 0
  for (const body of bodies) { events.u32(from); from += body.length }
  for (const body of bodies) events.raw(body)
  const list = new Bytes().varint(made.length)
  for (const { protocols, own, there, sounds } of made) {
    const one = new Bytes().varint(protocols.length)
    for (const p of protocols) one.varint(p)
    const its = new Set(recordings.filter(file => own.has(hashOf(file))))
    one.raw(bits(names, new Set(sounds))).raw(bits(recordings, there)).raw(bits(recordings, its))
    // Those it has under another name.
    const other = [...its].filter(file => own.get(hashOf(file)) !== file)
    one.varint(other.length)
    for (const file of other) one.varint(at.get(file)).text(own.get(hashOf(file)))
    list.varint(one.length).raw(one.done())
  }
  const files = new Bytes().varint(recordings.length)
  for (const file of recordings) files.raw(Buffer.from(hashOf(file), 'hex')).varint(newest.files.get(file).size).text(file)

  const sections = [Buffer.concat(numbers), events.done(), list.done(), files.done()]
  const out = new Bytes().raw(Buffer.from('RFSN')).raw([FORMAT])
  let start = 5 + 4 * sections.length
  for (const s of sections) { out.u32(start); start += s.length }
  for (const s of sections) out.raw(s)
  return out.done()
}

/** What the engine's table says: for each pack `{ protocols, sounds, files, bytes }`, with the names of its sounds and recordings. */
export function read (bytes = fs.readFileSync(TABLE)) {
  let at = 0
  const varint = () => { let n = 0; for (let k = 1; ; k *= 128) { const b = bytes[at++]; n += (b & 127) * k; if (b < 128) return n } }
  const text = () => { const n = varint(); at += n; return bytes.toString('utf8', at - n, at) }
  const start = i => bytes.readUInt32BE(5 + 4 * i)
  const many = (n, one) => Array.from({ length: n }, one)
  const chosen = list => { const from = at; at += Math.ceil(list.length / 8); return list.filter((_, i) => bytes[from + (i >> 3)] & 1 << (i & 7)) }
  at = start(1)
  const count = bytes.readUInt16BE(at)
  const bodies = at + 2 + 4 * count
  const names = many(count, (_, i) => { at = bodies + bytes.readUInt32BE(start(1) + 2 + 4 * i); return text() })
  at = start(3)
  const files = many(varint(), () => { at += 20; const sha1 = bytes.toString('hex', at - 20, at); const size = varint(); return { sha1, size, file: text() } })
  at = start(2)
  return many(varint(), () => {
    const next = varint() + at
    const protocols = many(varint(), varint)
    const sounds = chosen(names)
    const there = chosen(files)
    at = next
    return { protocols, sounds, files: there, bytes: there.reduce((sum, f) => sum + f.size, 0) }
  })
}

const TABLE = path.join(ROOT, 'engine/gen/sounds.bin')
const moduleOf = bytes => `// GENERATED by tools/textures from Mojang's lists of recordings. Do not edit: run \`node tools/textures/sounds.js --write\` again.

/// The newer sounds an older client gets with its pack: which recordings, by their SHA-1, and under which names
/// (\`textures/sounds.calx\`).
module gen.sounds

pub const SOUNDS: [u8; ${bytes.length}] = embed("sounds.bin")

/// The SHA-1 of these bytes, which tells this table from another one.
pub const MARK: str = "${crypto.createHash('sha1').update(bytes).digest('hex')}"
`

async function main (only) {
  const found = await soundPacks()
  const { newest, packs } = found
  const all = soundsOf(NEWEST).length
  if (only === '--write' || only === '--check') {
    const bytes = table(found)
    const files = [[TABLE, bytes], [TABLE.replace(/bin$/, 'calx'), Buffer.from(moduleOf(bytes))]]
    for (const [file, now] of files) {
      if (only === '--write') fs.writeFileSync(file, now)
      else if (!fs.existsSync(file) || !fs.readFileSync(file).equals(now)) throw new Error(`${path.relative(ROOT, file)} is out of date: run node tools/textures/sounds.js --write`)
    }
    console.log(`${only === '--write' ? 'wrote' : 'as it should be:'} ${bytes.length} bytes for ${read(bytes).length} packs`)
    return
  }
  for (const { version, protocols, lacked, there, sounds, own } of packs) {
    if (only && version !== only) continue
    if (!lacked.length) { console.log(`${version.padEnd(8)} none: no list says which of its sounds are the same`); continue }
    const mb = [...there].reduce((sum, file) => sum + newest.files.get(file).size, 0) / 1e6
    const right = soundsOf(NEWEST).filter(s => protocols.every(p => sameAs(s, p) !== null)).length
    console.log(`${version.padEnd(8)} ${String(there.size).padStart(4)} recordings, ${mb.toFixed(1)} MB: ${Math.round(right / all * 100)} % of the sounds are right without them and ${Math.round((right + sounds.length) / all * 100)} % with them`)
    if (!only) continue
    for (const sound of lacked) {
      const files = [...new Set(entriesOf(newest, sound).map(e => e.file))]
      const size = f => `${f} ${Math.round(newest.files.get(f).size / 1024)}`
      console.log(`  ${sound}: ${files.filter(f => there.has(f)).map(size).join(', ')}${files.some(f => own.has(newest.files.get(f).hash)) ? ' (and its own)' : ''} | ${files.filter(f => !there.has(f)).map(size).join(', ')}`)
    }
  }
}

if (process.argv[1] && import.meta.url === new URL(`file:///${path.resolve(process.argv[1]).replaceAll('\\', '/')}`).href) await main(process.argv[2])
