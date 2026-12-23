// What every client gets for an explosion (`engine/explosions.calx`): the sound and the cloud the server names, as that client gets them
// when they come by themselves, and the smoke of the blocks.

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

/** The first version whose packet says what to play and to show, and the first that draws the smoke (their own `handleExplosion`). */
const TOLD = 765
const SMOKES = 773
/** One row per explosion a server sends: its cloud, its sound, how many blocks it blows up and what they smoke with. */
const OWN = [['poof', 0.5], ['smoke', 1]]
const CASES = [
  { what: 'TNT', cloud: 'explosion_emitter', sound: 'entity.generic.explode', blocks: 90, smoke: OWN },
  { what: 'a small one in the air', cloud: 'explosion', sound: 'entity.generic.explode', blocks: 0, smoke: OWN },
  { what: 'a wind charge', cloud: 'gust_emitter_small', sound: 'entity.wind_charge.wind_burst', blocks: 3, smoke: [] },
  { what: 'a mace', cloud: 'gust_emitter_large', sound: 'entity.wind_charge.wind_burst', blocks: 0, smoke: [] },
  { what: 'the wind charge of a breeze', cloud: 'gust_emitter_small', sound: 'entity.breeze.wind_burst', blocks: 0, smoke: [] },
  { what: 'a silent one', cloud: 'explosion_emitter', sound: null, blocks: 90, smoke: OWN },
  { what: 'one that is only heard', cloud: null, sound: 'entity.generic.explode', blocks: 0, smoke: [] }
]

const number = (write, size) => n => { const b = Buffer.alloc(size); b[write](n); return b }
const [i32, f32, f64] = [number('writeInt32BE', 4), number('writeFloatBE', 4), number('writeDoubleBE', 8)]
const yes = (...more) => Buffer.concat([Buffer.from([1]), ...more])
const no = Buffer.from([0])

/** What is wrong with the engine's own list of the particles that say more than their number: a list of texts. */
export function sayers (text = fs.readFileSync(path.join(repoRoot(), 'engine', 'explosions.calx'), 'utf8')) {
  const told = /^const SAYS_MORE: .*?= \[(.*?)\]$/m.exec(text)[1].split(', ').map(Number)
  const [, [type, data]] = loadVersion(NEWEST).protocolJson.types.Particle
  const names = type.type[1].mappings
  const has = Object.entries(names).filter(([, name]) => (data.type[1].fields[name] ?? 'void') !== 'void').map(([id]) => Number(id))
  const differ = [...told.filter(id => !has.includes(id)), ...has.filter(id => !told.includes(id))]
  return differ.map(id => `particle ${names[id]} (${id}): ${told.includes(id) ? 'says no more than its number' : 'says more than its number'}`)
}

/** What is wrong for every client: a list of texts. */
export const explosionFaults = async (xlate, protocols = PROTOCOLS.slice(0, -1)) =>
  [...sayers(), ...[...(await eachClient(import.meta.url, 'clientExplosions', xlate, protocols)).values()].flat()]

// A particle by this version's own number or name, with how many there are, how far apart, and how fast.
function shown (data) {
  const kind = data.particle?.type ?? data.particle?.particleId ?? data.particleId ?? data.particle
  return { kind: String(kind), count: data.particles ?? data.amount ?? data.count, wide: data.offsetX ?? data.offset?.x, speed: data.particleData ?? data.velocityOffset ?? data.maxSpeed ?? data.velocityOffsetX }
}

export async function clientExplosions (xlate, protocol) {
  const ids = packetTable(loadVersion(NEWEST), 'play', 'toClient').byName
  const version = loadVersion(protocol); const sounds = soundsOf(NEWEST)
  const particles = load('particle').get(NEWEST).list
  const id = (list, name) => { const at = list.indexOf(name); if (at < 0) throw new Error(`26.4.1 has no ${name}`); return at }
  const packet = (name, ...parts) => frame(Buffer.concat([no, encodeVarInt(ids.get(name)), ...parts]))
  const place = Buffer.concat([1.5, 64, -3.25].map(f64))
  const explosion = ({ cloud, sound, blocks, smoke }) => packet('explosion', place, f32(4), i32(blocks),
    cloud ? yes(encodeVarInt(id(particles, cloud))) : no, sound ? yes(encodeVarInt(id(sounds, sound) + 1)) : no,
    encodeVarInt(smoke.length), ...smoke.flatMap(([kind, far]) => [encodeVarInt(id(particles, kind)), f32(far), f32(1), encodeVarInt(1)]))
  const alone = name => packet('sound_effect', encodeVarInt(id(sounds, name) + 1), encodeVarInt(4), Buffer.alloc(12), f32(1), f32(1), Buffer.alloc(8))
  const cloudAlone = name => packet('world_particles', encodeVarInt(id(particles, name)), no, no, place, Buffer.alloc(24), encodeVarInt(1), encodeVarInt(0))
  const [names, kinds] = ['sound', 'cloud'].map(key => [...new Set(CASES.flatMap(c => [c[key], ...key === 'cloud' ? c.smoke.map(([k]) => k) : []]).filter(Boolean))])
  const input = Buffer.concat([...CASES.map(explosion), ...names.map(alone), ...kinds.map(cloudAlone)])

  const out = []
  for (const more of packOf(protocol) ? [[], ['--sounds']] : [[]]) {
    const got = Array.from({ length: CASES.length + names.length + kinds.length }, () => [])
    for (const { up, from, payload } of await through(xlate, protocol, input, ...more)) {
      if (up) continue
      const { name, data, error } = parsePacket(version, 'play', 'toClient', payload)
      if (error) throw new Error(`explosion ${from}: ${error}`)
      const sound = played(soundsOf(protocol), name, data)
      got[from].push(name === 'explosion' ? { name } : sound !== null ? { name: `sound ${sound}` } : name === 'world_particles' ? { name: `particle ${shown(data).kind}`, ...shown(data) } : { name })
    }
    const sound = name => got[CASES.length + names.indexOf(name)].map(p => p.name)
    const cloud = name => got[CASES.length + names.length + kinds.indexOf(name)].map(p => p.name)
    for (const [i, c] of CASES.entries()) {
      const smoke = protocol < SMOKES && c.blocks ? c.smoke.flatMap(([kind]) => cloud(kind)) : []
      const want = protocol >= TOLD ? ['explosion', ...smoke] : [...c.sound ? sound(c.sound) : [], ...c.cloud ? cloud(c.cloud) : [], ...smoke]
      const which = `${protocol} ${c.what}${more.length ? ' with the pack' : ''}`
      const names_ = got[i].map(p => p.name)
      if (names_.join() !== want.join()) { out.push(`${which}: ${names_.join(', ') || 'nothing'}, not ${want.join(', ') || 'nothing'}`); continue }
      const puffs = got[i].filter(p => p.kind)
      if (protocol < TOLD && c.cloud) {
        // One, that is told a speed of 1 to one side, as the game itself tells it.
        const { count, wide, speed } = puffs.shift()
        if (count !== 0 || wide !== 1 || speed !== 1) out.push(`${which}: a cloud of ${count}, ${wide} apart and ${speed} fast`)
      }
      for (const { count, wide } of puffs) if (count !== c.blocks / c.smoke.length || !(wide > 0.5 && wide < 2)) out.push(`${which}: smoke of ${count}, ${wide} apart`)
    }
    // Every game has something for each of these.
    for (const name of names) if (sound(name).length !== 1) out.push(`${protocol} ${name}${more.length ? ' with the pack' : ''}: ${sound(name).join(', ') || 'nothing'}`)
  }
  return out
}
