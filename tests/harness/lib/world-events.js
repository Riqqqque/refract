// What every client gets for the events of the world its game doesn't know (`engine/world_events.calx`): the sound the newest game has for
// them, as that client hears it when it comes by itself, and what there is to see.

import fs from 'node:fs'
import path from 'node:path'
import { load } from '../../../tools/registries/lists.mjs'
import { encodeVarInt, frame } from './framing.js'
import { repoRoot } from './paths.js'
import { packetTable, parsePacket } from './protocol.js'
import { NEWEST, packOf, soundsOf, through } from './sound-table.js'
import { played } from './survival/stages/sounds.js'
import { loadVersion, PROTOCOLS } from './versions.js'
import { eachClient } from './workers.js'

/**
 * The first version with each event, by the numbers in the games' own code (`levelEvent`, from the 1.9 jar to the 26.4 one). What isn't
 * here every game from 1.9 on knows, and 1.8's own numbers are its step's.
 */
export const FIRST = {
  315: [2007],
  335: [1038],
  393: [1039, 1040, 1041],
  477: [1042, 1043, 1500, 1501, 1502, 1503, 2008],
  573: [2009],
  735: [1044],
  755: [1045, 1046, 1047, 1048, 1504, 1505, 3002, 3003, 3004, 3005],
  759: [3006, 3007],
  762: [3008],
  763: [3009],
  765: [1049, 1050, 2010, 3011, 3012, 3013, 3014],
  766: [2011, 2012, 2013, 3015, 3016, 3017, 3018, 3019, 3020, 3021],
  776: [1052],
  777: [1053, 1054, 2014, 2015, 2016, 2017, 2018, 2019, 2020],
  778: [1055, 1056, 1057, 1058]
}

/** Those an older game gets nothing for, or not from `world_events.calx`. */
export const LEFT = {
  2007: 'the step below 1.11 makes it the splash of any potion',
  3008: 'the step below 1.19.4 makes it a block that breaks',
  1053: 'the games up to 26.2 have the sound with the cloud, 2002 and 2007',
  1054: 'the same',
  1504: 'drops from dripstone, which these games show as another block',
  3002: 'sparks on a lightning rod',
  3003: 'wax put on, which the server also plays the sound of',
  3004: 'wax taken off, the same',
  3005: 'copper scraped, the same',
  3009: 'cracks in a sniffer egg, the same',
  3011: 'flames of a trial spawner',
  3017: 'smoke of a vault',
  2013: 'dust where a mace hits the ground, the same',
  2014: 'pieces of brittle ice',
  2015: 'where a dragon egg went',
  2016: 'where a shulker went, the same',
  2017: 'where somebody who ate a chorus fruit went, the same',
  2018: 'where an enderman went, the same',
  2019: 'pieces of a block somebody digs',
  2020: 'the same'
}

/** What `world_events.calx` says, by event: `{ since, sounds: [[number, name]], particle: [number, name], older }`. */
export function told (text = fs.readFileSync(path.join(repoRoot(), 'engine', 'world_events.calx'), 'utf8')) {
  const out = new Map()
  const at = (event, since) => {
    const one = out.get(event) ?? out.set(event, { since, sounds: [] }).get(event)
    if (one.since !== since) throw new Error(`${event} is new in ${one.since} and in ${since}`)
    return one
  }
  const table = (name) => new RegExp(`^const ${name}: .*?= (.*?)\\n(?=\\n|const|///)`, 'ms').exec(text)[1]
  const rows = (name) => [...table(name).matchAll(/\((\d+), (\d+), (\d+)(?:, "([a-z0-9_.]+)")?/g)].map(([, event, since, number, name]) => [Number(event), Number(since), Number(number), name])
  for (const name of ['HEARD', 'OMINOUS', 'SCULK']) for (const [event, since, number, sound] of rows(name)) at(event, since).sounds.push([number, sound])
  for (const [event, since, number, particle] of rows('SHOWN')) at(event, since).particle = [number, particle]
  for (const [event, since, older] of rows('OLDER')) at(event, since).older = older
  return out
}

/** What is wrong with the table itself: a list of texts. */
export function gaps (table = told()) {
  const out = []
  const newest = kind => load(kind).get(NEWEST).list
  for (const [first, events] of Object.entries(FIRST)) {
    for (const event of events) {
      if (table.has(event) === event in LEFT) out.push(`${event}: ${event in LEFT ? 'told, though it is left out' : 'an older game is told nothing'}`)
      else if (table.has(event) && table.get(event).since !== Number(first)) out.push(`${event}: new in ${table.get(event).since}, not ${first}`)
    }
  }
  const all = Object.values(FIRST).flat()
  for (const [event, { sounds, particle }] of table) {
    if (!all.includes(event)) out.push(`${event}: every game knows it`)
    for (const [number, name] of sounds) if (newest('sound')[number] !== name) out.push(`${event}: ${number} is ${newest('sound')[number]}, not ${name}`)
    if (particle && newest('particle')[particle[0]] !== particle[1]) out.push(`${event}: ${particle[0]} is ${newest('particle')[particle[0]]}, not ${particle[1]}`)
  }
  return out
}

/** What is wrong for every client: a list of texts. */
export const eventFaults = async (xlate, protocols = PROTOCOLS.slice(0, -1)) => [...gaps(), ...(await Promise.all(['clientEvents', 'clientBreaks'].map(async what => [...(await eachClient(import.meta.url, what, xlate, protocols)).values()].flat()))).flat()]

/** What `breaks.calx` says of the blocks that break: `{ first, last, since, sound }` for each run of states with a sound to tell. */
export function broken (text = fs.readFileSync(path.join(repoRoot(), 'engine', 'gen', 'breaks.calx'), 'utf8')) {
  const runs = [...text.matchAll(/^ {4}\((\d+), (\d+), (\d+), \d+, \d+\),/gm)].map(m => m.slice(1).map(Number))
  return runs.map(([first, since, sound], i) => ({ first, last: (runs[i + 1]?.[0] ?? first + 1) - 1, since, sound: sound - 1 })).filter(r => r.sound >= 0)
}

/**
 * What is wrong for a block that breaks: a list of texts. Who has the pack gets the block's own sound, as it is by itself, and pieces of
 * the block its game would have shown, if the game lacks the block or the pack has the sound. Anybody else gets the event.
 */
export async function clientBreaks (xlate, protocol) {
  const pack = packOf(protocol)
  if (!pack) return []
  const ids = packetTable(loadVersion(NEWEST), 'play', 'toClient').byName
  const version = loadVersion(protocol); const names = soundsOf(NEWEST)
  const cases = broken().flatMap(({ first, last, since, sound }) => (first === last ? [first] : [first, last]).map(state => ({ state, sound, told: protocol < since || pack.sounds.includes(names[sound]) })))
  const input = Buffer.concat([
    ...cases.map(c => frame(Buffer.concat([Buffer.from([0]), encodeVarInt(ids.get('world_event')), i32(2001), Buffer.alloc(8), i32(c.state), Buffer.from([0])]))),
    ...cases.map(c => frame(Buffer.concat([Buffer.from([0]), encodeVarInt(ids.get('sound_effect')), encodeVarInt(c.sound + 1), Buffer.from([4]), Buffer.alloc(12), Buffer.from('3f8000003f800000', 'hex'), Buffer.alloc(8)])))
  ])
  const read = async (...more) => {
    const got = Array.from({ length: cases.length * 2 }, () => [])
    for (const { up, from, payload } of await through(xlate, protocol, input, ...more)) {
      if (up) continue
      const { name, data, error } = parsePacket(version, 'play', 'toClient', payload)
      if (error) throw new Error(`block ${cases[from % cases.length].state}: ${error}`)
      const sound = played(soundsOf(protocol), name, data)
      got[from].push(sound !== null ? `sound ${sound}` : name === 'world_event' ? `event ${data.effectId} ${data.data}` : name === 'world_particles' ? `pieces ${pieceOf(data)}` : name)
    }
    return got
  }
  const [plain, with_] = [await read(), await read('--sounds')]
  const out = []
  for (const [i, { state, told }] of cases.entries()) {
    const event = plain[i]
    const shows = event[0]?.match(/^event 2001 (\d+)$/)?.[1]
    if (event.length !== 1 || !shows) out.push(`${protocol} block ${state} breaks: ${event.join(', ') || 'nothing'}, not the event`)
    const want = told ? [`pieces ${shows}`, ...with_[cases.length + i]] : event
    // One without a shape has no pieces.
    if (with_[i].join() !== want.join() && !(told && with_[i].join() === want.slice(1).join())) out.push(`${protocol} block ${state} breaks with the pack: ${with_[i].join(', ') || 'nothing'}, not ${want.join(', ')}`)
  }
  return out
}

// The block state of the particle `block`, wherever this version has it.
function pieceOf ({ particle, data }) {
  const has = particle?.data ?? data
  return Array.isArray(has) ? has[0] : has?.blockState ?? has
}

const i32 = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b }
/** 1.8's numbers for older events are its own. */
const same = (protocol, number) => protocol !== PROTOCOLS[0] || number === 2000 || number === 2005

export async function clientEvents (xlate, protocol) {
  const ids = packetTable(loadVersion(NEWEST), 'play', 'toClient').byName
  const table = told(); const version = loadVersion(protocol); const sounds = soundsOf(NEWEST)
  // An item that made compost higher has a sound of its own.
  const cases = [...table].flatMap(([event, one]) => event === 1500
    ? [[event, 0, one, one.sounds], [event, 1, one, [[sounds.indexOf('block.composter.fill_success')]]]]
    : [[event, 0, one, one.sounds]])
  const events = cases.map(([event, data]) => frame(Buffer.concat([Buffer.from([0]), encodeVarInt(ids.get('world_event')), i32(event), Buffer.alloc(8), i32(data), Buffer.from([0])])))
  const alone = cases.map(([, , , [sound] = []]) => frame(Buffer.concat([
    // The sound the event has, by itself: its number plus one, of the source `block`.
    Buffer.from([0]), encodeVarInt(ids.get('sound_effect')), encodeVarInt((sound?.[0] ?? 0) + 1), Buffer.from([4]), Buffer.alloc(12), Buffer.from('3f8000003f800000', 'hex'), Buffer.alloc(8)
  ])))
  const out = []
  for (const more of packOf(protocol) ? [[], ['--sounds']] : [[]]) {
    const got = Array.from({ length: cases.length * 2 }, () => [])
    for (const { up, from, payload } of await through(xlate, protocol, Buffer.concat([...events, ...alone]), ...more)) {
      if (up) continue
      const { name, data, error } = parsePacket(version, 'play', 'toClient', payload)
      if (error) throw new Error(`event ${cases[from % cases.length][0]}: ${error}`)
      const sound = played(soundsOf(protocol), name, data)
      got[from].push(sound !== null ? `sound ${sound}` : name === 'world_event' ? `event ${data.effectId}` : name)
    }
    for (const [i, [event, , { since, particle, older, sounds }]] of cases.entries()) {
      const want = protocol >= since
        ? [`event ${event}`]
        : [...older ? [same(protocol, older) ? `event ${older}` : `not ${older}`] : [], ...particle ? ['world_particles'] : [], ...sounds.length ? got[cases.length + i] : []]
      if (got[i].join() !== want.join()) out.push(`${protocol} event ${event}${more.length ? ' with the pack' : ''}: ${got[i].join(', ') || 'nothing'}, not ${want.join(', ') || 'nothing'}`)
    }
  }
  return out
}
