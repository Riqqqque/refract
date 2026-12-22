// What a session has said by the time a player stands in the world, in any version's own format.
//
// It is the committed 26.4.1 capture, translated down by the engine. The capture was made by a
// client that knows the vanilla data packs, so the server left the registries' values out; the
// few values a step reads are filled in here.

import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { loadVersion } from './versions.js'
import { packetTable, parsePacket, serializePacket } from './protocol.js'
import { frame, readVarInt, splitFrames } from './framing.js'
import { repoRoot } from './paths.js'

export const TO_CLIENT = 0
export const TO_SERVER = 1

const t = {
  int: v => ({ type: 'int', value: v }),
  byte: v => ({ type: 'byte', value: v ? 1 : 0 }),
  float: v => ({ type: 'float', value: v }),
  double: v => ({ type: 'double', value: v }),
  string: v => ({ type: 'string', value: v }),
  compound: v => ({ type: 'compound', value: v })
}
const dimension = (min, height, sky, warm) => t.compound({
  min_y: t.int(min), height: t.int(height), logical_height: t.int(height), coordinate_scale: t.double(warm ? 8 : 1),
  has_skylight: t.byte(sky), has_ceiling: t.byte(warm), ambient_light: t.float(warm ? 0.1 : 0),
  infiniburn: t.string('#minecraft:infiniburn_overworld'), monster_spawn_light_level: t.int(0), monster_spawn_block_light_limit: t.int(0)
})
const VALUES = {
  'minecraft:dimension_type': key => dimension(/overworld/.test(key) ? -64 : 0, /overworld/.test(key) ? 384 : 256, /overworld/.test(key), /nether/.test(key)),
  'minecraft:worldgen/biome': () => t.compound({
    has_precipitation: t.byte(1), temperature: t.float(0.8), downfall: t.float(0.4),
    effects: t.compound({ water_color: t.string('#3f76e4') })
  })
}

/** Runs `xlate --bound both` on `[{ way, payload }]`; gives what came out for each of them. */
export function runBoth (xlate, server, client, state, packets) {
  return new Promise((resolve, reject) => {
    const child = spawn(xlate, ['--server', String(server), '--client', String(client), '--state', state, '--bound', 'both'])
    const out = []; const err = []
    child.stdout.on('data', d => out.push(d))
    child.stderr.on('data', d => err.push(d))
    child.on('error', reject)
    child.stdin.on('error', () => {})
    child.on('close', status => {
      const problems = Buffer.concat(err).toString().split('\n').filter(Boolean).map(l => { try { return JSON.parse(l) } catch { return { kind: 'text', packet: -1, message: l } } })
      if (status === 2) return reject(new Error(problems[0]?.message))
      const results = packets.map(() => ({ out: [], problems: [] }))
      for (const { payload } of splitFrames(Buffer.concat(out))) {
        const number = readVarInt(payload, 1)
        results[number.value].out.push({ way: payload[0], payload: payload.subarray(1 + number.size) })
      }
      for (const p of problems) {
        if (!results[p.packet] || p.kind === 'bad_input') return reject(new Error(`xlate stopped: ${p.message}`))
        results[p.packet].problems.push(p)
      }
      resolve(results)
    })
    child.stdin.end(Buffer.concat(packets.map(p => frame(Buffer.concat([Buffer.from([p.way]), p.payload])))))
  })
}

/** The committed capture: every payload, and how many of them are of the configuration phase. */
export function capture () {
  const dir = path.join(repoRoot(), 'tests', 'fixtures', '779', 'capture')
  const version = loadVersion(779)
  const registryData = packetTable(version, 'configuration', 'toClient').byName.get('registry_data')
  const out = []
  for (const { id, payload } of splitFrames(fs.readFileSync(path.join(dir, 'configuration-clientbound.bin')))) {
    if (id !== registryData) { out.push(payload); continue }
    const { data } = parsePacket(version, 'configuration', 'toClient', payload)
    const make = VALUES[data.id] ?? (() => t.compound({}))
    for (const e of data.entries) e.value ??= make(e.key)
    out.push(serializePacket(version, 'configuration', 'toClient', 'registry_data', data))
  }
  const configuration = out.length
  for (const { payload } of splitFrames(fs.readFileSync(path.join(dir, 'play-clientbound.bin')))) out.push(payload)
  return { version, out, configuration }
}

const pack = (version, state, name, data = {}) => serializePacket(version, state, 'toServer', name, data)
const cache = new Map()

/**
 * Packets that take a server of `server` and a client of `client` (its step's lower side) from
 * the start into the game, as `{ start, packets: [{ way, payload }] }`: `start` is the state both
 * sides begin in.
 */
export async function prelude (xlate, server, client) {
  const key = `${server} ${client >= 764}`
  if (!cache.has(key)) cache.set(key, make(xlate, server, client))
  return cache.get(key)
}

async function make (xlate, server, client) {
  if (server >= 764) {
    const c = capture()
    const v = loadVersion(server)
    const packets = c.out.map(payload => ({ way: TO_CLIENT, payload }))
    // The client's own answer is what starts the game on its side.
    packets.splice(c.configuration, 0, { way: TO_SERVER, payload: pack(v, 'configuration', 'finish_configuration') })
    let stream = packets
    if (server < 779) {
      const r = await runBoth(xlate, 779, server, 'configuration', packets)
      stream = r.flatMap((x, i) => packets[i].way === TO_SERVER
        ? [packets[i]]
        : x.out.filter(o => o.way === TO_CLIENT))
    }
    if (client >= 764) return { start: 'configuration', packets: stream.map(p => p.way === TO_SERVER ? { way: TO_SERVER, payload: pack(loadVersion(client), 'configuration', 'finish_configuration') } : p) }
    const success = serializePacket(v, 'login', 'toClient', 'success', { uuid: '00112233-4455-6677-8899-aabbccddeeff', username: 'Refract', properties: [], strictErrorHandling: false, sessionId: '00000000-0000-0000-0000-000000000000', options: 0 })
    return { start: 'login', packets: [{ way: TO_CLIENT, payload: success }, ...stream.filter(p => p.way === TO_CLIENT)] }
  }
  const older = await prelude(xlate, 764, 763)
  const r = await runBoth(xlate, 764, server, older.start, older.packets)
  const all = r.flatMap(x => x.out.filter(o => o.way === TO_CLIENT))
  // The first packet is the login state's own.
  return { start: 'play', packets: all.slice(1) }
}

/**
 * Runs packets through every step between two versions, in a session that is already in the game.
 * Gives `[{ out, problems }]`, one for each packet.
 *
 * Clients before 1.20.2 have no configuration state. The plugin writes their login itself, so a
 * chain that crosses 1.20.2 can't begin with one; it goes in two halves that meet there. The near half's
 * client is 1.20.2 to its steps, so what a step decides by the client at the end is wrong that way. From
 * 26.4.1 the chain can be whole.
 */
export async function runInGame (xlate, server, client, packets) {
  if (server === 779 && client < 764) return runWhole(xlate, client, packets)
  if (client >= 764 || server <= 764) {
    const start = await prelude(xlate, server, client)
    const results = await runBoth(xlate, server, client, start.start, [...start.packets, ...packets])
    return results.slice(start.packets.length)
  }
  const results = packets.map(() => ({ out: [], problems: [] }))
  const halves = [[server, 764], [764, client]]
  for (const [way, order] of [[TO_CLIENT, halves], [TO_SERVER, [...halves].reverse()]]) {
    let stream = packets.flatMap((p, i) => p.way === way ? [{ i, payload: p.payload }] : [])
    if (!stream.length) continue
    for (const [n, [s, c]] of order.entries()) {
      const r = await runInGame(xlate, s, c, stream.map(x => ({ way, payload: x.payload })))
      r.forEach((x, k) => {
        const result = results[stream[k].i]
        result.problems.push(...x.problems)
        // An answer from the far half never crosses the near one, and is no use to a caller.
        result.out.push(...x.out.filter(o => o.way === way ? n === 1 : n === 0))
      })
      stream = r.flatMap((x, k) => x.out.filter(o => o.way === way).map(o => ({ i: stream[k].i, payload: o.payload })))
    }
  }
  return results
}

/**
 * `runInGame` for a server of 26.4.1 through the whole chain at once, as the plugin runs it for any client. What a step
 * writes for the client at the end of the chain, such as a text, is only right that way.
 */
export async function runWhole (xlate, client, packets) {
  const { packets: start } = await prelude(xlate, 779, 779)
  // The answer that starts the game is the client's own, and one without a configuration state has none.
  const before = start.flatMap(p => p.way === TO_CLIENT ? [p] : client < 764 ? [] : [{ way: TO_SERVER, payload: pack(loadVersion(client), 'configuration', 'finish_configuration') }])
  return (await runBoth(xlate, 779, client, 'join', [...before, ...packets])).slice(before.length)
}
