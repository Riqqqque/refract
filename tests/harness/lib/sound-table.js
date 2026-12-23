// What every client hears for every sound of the newest version, for docs/SOUNDS.md and its check.

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { filed, sameAs, soundsOf } from '../../../tools/registries/same.mjs'
import { read } from '../../../tools/textures/sounds.js'
import { encodeVarInt, frame, readVarInt, splitFrames } from './framing.js'
import { repoRoot } from './paths.js'
import { packetTable, parsePacket } from './protocol.js'
import { played } from './survival/stages/sounds.js'
import { loadVersion, PROTOCOLS } from './versions.js'
import { eachClient } from './workers.js'

export const NEWEST = PROTOCOLS.at(-1)
export { sameAs, soundsOf }

/** What came out for each packet that went in, by its place; see "Both ways" in tools/xlate/README.md. */
export async function through (xlate, protocol, input, ...more) {
  const child = spawn(xlate, [...more, '--server', String(NEWEST), '--client', String(protocol), '--state', 'play', '--bound', 'both', '--strict'])
  const out = []; let said = ''
  child.stdout.on('data', d => out.push(d))
  child.stderr.on('data', d => { said += d })
  child.stdin.on('error', () => {})
  child.stdin.end(input)
  const code = await new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve) })
  if (code !== 0) throw new Error(`${protocol}: ${said.slice(0, 300)}`)
  return splitFrames(Buffer.concat(out)).map(({ payload }) => {
    const { value: from, size } = readVarInt(payload, 1)
    return { up: payload[0] === 1, from, payload: payload.subarray(1 + size) }
  })
}

/** The packs with the newer sounds, and the one for `protocol`, if there is one. */
const packs = read()
export const packOf = (protocol) => packs.find(p => p.protocols.includes(protocol))

/**
 * By protocol, for each sound of the newest version: `{ sound, heard, same, taken, loud, takenLoud }`. `heard` is null for nothing, and
 * `taken` is what a player hears who took the pack. `loud` is what the client is told of its volume and pitch, for a server that says 1 and 1.
 */
export const soundTable = (xlate, protocols = PROTOCOLS.slice(0, -1)) => eachClient(import.meta.url, 'clientSounds', xlate, protocols)

/** The table of one client. */
export async function clientSounds (xlate, protocol) {
  const sounds = soundsOf(NEWEST)
  const id = packetTable(loadVersion(NEWEST), 'play', 'toClient').byName.get('sound_effect')
  const input = Buffer.concat(sounds.map((_, n) => frame(Buffer.concat([
    // For the client; a sound by its number plus one, of the source `master`, at a place, as loud and high as it is, with a seed.
    Buffer.from([0]), encodeVarInt(id), encodeVarInt(n + 1), Buffer.from([0]), Buffer.alloc(12), Buffer.from('3f8000003f800000', 'hex'), Buffer.alloc(8)
  ]))))
  const version = loadVersion(protocol)
  const hears = async (...more) => {
    const heard = new Map()
    for (const { up, from, payload } of await through(xlate, protocol, input, ...more)) {
      if (up) continue
      const { name, data, error } = parsePacket(version, 'play', 'toClient', payload)
      if (error) throw new Error(`${sounds[from]}: ${error}`)
      // The pitch is a byte up to 1.9.4, and 63 is 1 there.
      heard.set(from, { is: played(soundsOf(protocol), name, data, protocol) ?? `a packet ${name}`, loud: [data.volume, data.pitch / (protocol < 210 ? 63 : 1)] })
    }
    return heard
  }
  const [heard, taken] = await Promise.all([hears(), packOf(protocol) ? hears('--sounds') : null])
  return sounds.map((sound, n) => {
    const { is: h = null, loud } = heard.get(n) ?? {}
    const { is: pack = null, loud: takenLoud } = (taken ?? heard).get(n) ?? {}
    return { sound, heard: h, same: h !== null && protocol !== PROTOCOLS[0] && h === sameAs(sound, protocol), taken: pack, loud, takenLoud }
  })
}

/** What the engine's table says the volume and the pitch of a sound are to be multiplied by, by client and sound (`tools/textures/loudness.js`). */
const LOUDNESS = [...fs.readFileSync(path.join(repoRoot(), 'engine', 'gen', 'loudness.calx'), 'utf8').matchAll(/^ {4}\((\d+), "([^"]+)", (\d+), (\d+), ([\d.]+), ([\d.]+)\),/gm)]
  .map(([, number, sound, from, until, ...by]) => ({ number: Number(number), sound, from: Number(from), until: Number(until), by: by.map(Number) }))

/** Where a client isn't told to play a sound as loud and as high as the newest game does: a list of texts. */
export function outOfTune (protocol, rows, table = LOUDNESS) {
  const names = soundsOf(NEWEST)
  const out = protocol === PROTOCOLS[0] ? table.filter(r => names[r.number] !== r.sound).map(r => `the table of loudness has ${r.sound} as ${r.number}, which is ${names[r.number]}`) : []
  const at = new Map(table.filter(r => r.from <= protocol && protocol < r.until).map(r => [r.sound, r.by]))
  // A pitch in a byte is rounded.
  const near = (a, b) => a.every((n, i) => Math.abs(n - b[i]) < (protocol < 210 ? 0.02 : 0.001))
  for (const { sound, heard, taken, loud, takenLoud } of rows) {
    const [volume, pitch] = at.get(sound) ?? [1, 1]
    // 1.8 hears a sound from as far as the packet is loud, so it is never told more than 1.
    const want = [protocol < 107 ? Math.min(volume, 1) : volume, pitch]
    if (heard && !near(loud, want)) out.push(`${protocol} ${sound}: ${loud.join(' and ')} of its loudness and pitch, not ${want.join(' and ')}`)
    // The pack's own list says the rest.
    const pack = taken?.startsWith('refract:') ? [1, 1] : want
    if (taken && !near(takenLoud, pack)) out.push(`${protocol} ${sound}: with the pack ${takenLoud.join(' and ')} of its loudness and pitch, not ${pack.join(' and ')}`)
  }
  return out
}

/** What is wrong for a client: a list of texts. */
export function faults (protocol, rows) {
  const out = outOfTune(protocol, rows)
  // 1.8's names are its step's own, and no list says which ones the game has.
  if (protocol === PROTOCOLS[0]) return [...out, ...rows.filter(r => r.heard === 'gui.button.press' && r.sound !== 'ui.button.click').map(r => `${protocol} ${r.sound}: the click of a button`)]
  const known = new Set([...soundsOf(protocol), ...filed(protocol).values()])
  const brought = new Set(packOf(protocol)?.sounds)
  for (const { sound, heard, same, taken } of rows) {
    const own = sameAs(sound, protocol)
    const want = brought.has(sound) ? `refract:${sound}` : heard
    if (taken !== want) out.push(`${protocol} ${sound}: with the pack ${taken ?? 'nothing'}, not ${want ?? 'nothing'}`)
    if (own && !same && !silent(own)) out.push(`${protocol} ${sound}: ${heard ?? 'nothing'}, though the client has it as ${own}`)
    else if (heard !== null && !known.has(heard)) out.push(`${protocol} ${sound}: ${heard}, which the client doesn't know`)
    else if (heard === 'ui.button.click' && own !== heard) out.push(`${protocol} ${sound}: the click of a button`)
  }
  return out
}

const silent = name => name === 'intentionally_empty'
