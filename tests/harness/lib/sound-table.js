// What every client hears for every sound of the newest version, for docs/SOUNDS.md and its check.

import { spawn } from 'node:child_process'
import { filed, sameAs, soundsOf } from '../../../tools/registries/same.mjs'
import { encodeVarInt, frame, readVarInt, splitFrames } from './framing.js'
import { packetTable, parsePacket } from './protocol.js'
import { played } from './survival/stages/sounds.js'
import { loadVersion, PROTOCOLS } from './versions.js'
import { eachClient } from './workers.js'

export const NEWEST = PROTOCOLS.at(-1)
export { sameAs, soundsOf }

/** What came out for each packet that went in, by its place; see "Both ways" in tools/xlate/README.md. */
async function through (xlate, protocol, input) {
  const child = spawn(xlate, ['--server', String(NEWEST), '--client', String(protocol), '--state', 'play', '--bound', 'both', '--strict'])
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

/** By protocol, for each sound of the newest version: `{ sound, heard, same }`. `heard` is null for nothing. */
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
  const heard = new Map()
  for (const { up, from, payload } of await through(xlate, protocol, input)) {
    if (up) continue
    const { name, data, error } = parsePacket(version, 'play', 'toClient', payload)
    if (error) throw new Error(`${sounds[from]}: ${error}`)
    heard.set(from, played(soundsOf(protocol), name, data) ?? `a packet ${name}`)
  }
  return sounds.map((sound, n) => {
    const h = heard.get(n) ?? null
    return { sound, heard: h, same: h !== null && protocol !== PROTOCOLS[0] && h === sameAs(sound, protocol) }
  })
}

/** What is wrong for a client: a list of texts. */
export function faults (protocol, rows) {
  const out = []
  // 1.8's names are its step's own, and no list says which ones the game has.
  if (protocol === PROTOCOLS[0]) return rows.filter(r => r.heard === 'gui.button.press' && r.sound !== 'ui.button.click').map(r => `${protocol} ${r.sound}: the click of a button`)
  const known = new Set([...soundsOf(protocol), ...filed(protocol).values()])
  for (const { sound, heard, same } of rows) {
    const own = sameAs(sound, protocol)
    if (own && !same && !silent(own)) out.push(`${protocol} ${sound}: ${heard ?? 'nothing'}, though the client has it as ${own}`)
    else if (heard !== null && !known.has(heard)) out.push(`${protocol} ${sound}: ${heard}, which the client doesn't know`)
    else if (heard === 'ui.button.click' && own !== heard) out.push(`${protocol} ${sound}: the click of a button`)
  }
  return out
}

const silent = name => name === 'intentionally_empty'
