// What every client hears for every sound of the newest version, for docs/SOUNDS.md and its check.

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { load } from '../../../tools/registries/lists.mjs'
import { encodeVarInt, frame, readVarInt, splitFrames } from './framing.js'
import { repoRoot } from './paths.js'
import { packetTable, parsePacket } from './protocol.js'
import { played } from './survival/stages/sounds.js'
import { loadVersion, PROTOCOLS } from './versions.js'

export const NEWEST = PROTOCOLS.at(-1)
const lists = load('sound')
/** The sounds of a version by number. 1.8 numbers none. */
export const soundsOf = protocol => lists.get(protocol)?.list ?? []

// From the rules of tools/datagen: which older name stands for the same recordings, by the newer protocol of the step, and
// what a client has among its files without a number for it.
const alike = new Map(PROTOCOLS.map(p => [p, new Map()]))
const files = new Map(PROTOCOLS.map(p => [p, new Map()]))
for (const file of ['recordings.txt', 'renames.txt']) {
  for (const line of fs.readFileSync(path.join(repoRoot(), 'tools', 'datagen', 'mappings', file), 'utf8').split('\n')) {
    const [kind, where, ...rest] = line.replace(/(#|--).*/, '').trim().split(/\s+/)
    const newer = Number(where?.split('_')[1])
    if (kind === 'recording') alike.get(newer).set(rest[0], rest[2])
    if (kind === 'rename' && rest[0].split(',').includes('sound')) alike.get(newer).set(rest[2], rest[1])
    if (kind === 'named') files.get(Number(where)).set(rest[0], rest[2])
  }
}

/** What the game of `protocol` calls the recordings of `sound`, or null if it lacks them. */
export function sameAs (sound, protocol) {
  if (files.get(protocol).has(sound)) return files.get(protocol).get(sound)
  let name = sound
  for (let k = PROTOCOLS.length - 1; PROTOCOLS[k] > protocol; k--) {
    const older = soundsOf(PROTOCOLS[k - 1])
    if (older.includes(name)) continue
    name = alike.get(PROTOCOLS[k]).get(name)
    if (!older.includes(name)) return null
  }
  return name
}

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
export async function soundTable (xlate, protocols = PROTOCOLS.slice(0, -1)) {
  const sounds = soundsOf(NEWEST)
  const id = packetTable(loadVersion(NEWEST), 'play', 'toClient').byName.get('sound_effect')
  const input = Buffer.concat(sounds.map((_, n) => frame(Buffer.concat([
    // For the client; a sound by its number plus one, of the source `master`, at a place, as loud and high as it is, with a seed.
    Buffer.from([0]), encodeVarInt(id), encodeVarInt(n + 1), Buffer.from([0]), Buffer.alloc(12), Buffer.from('3f8000003f800000', 'hex'), Buffer.alloc(8)
  ]))))
  const table = new Map(); const todo = [...protocols]
  // A few at a time.
  await Promise.all([1, 2, 3, 4].map(async () => {
    while (todo.length) {
      const protocol = todo.shift()
      const version = loadVersion(protocol); const heard = new Map()
      for (const { up, from, payload } of await through(xlate, protocol, input)) {
        if (up) continue
        const { name, data, error } = parsePacket(version, 'play', 'toClient', payload)
        if (error) throw new Error(`${protocol} ${sounds[from]}: ${error}`)
        heard.set(from, played(soundsOf(protocol), name, data) ?? `a packet ${name}`)
      }
      table.set(protocol, sounds.map((sound, n) => {
        const h = heard.get(n) ?? null
        return { sound, heard: h, same: h !== null && protocol !== PROTOCOLS[0] && h === sameAs(sound, protocol) }
      }))
    }
  }))
  return new Map([...table].sort(([a], [b]) => a - b))
}

/** What is wrong for a client: a list of texts. */
export function faults (protocol, rows) {
  const out = []
  // 1.8's names are its step's own, and no list says which ones the game has.
  if (protocol === PROTOCOLS[0]) return rows.filter(r => r.heard === 'gui.button.press' && r.sound !== 'ui.button.click').map(r => `${protocol} ${r.sound}: the click of a button`)
  const known = new Set([...soundsOf(protocol), ...files.get(protocol).values()])
  for (const { sound, heard, same } of rows) {
    const own = sameAs(sound, protocol)
    if (own && !same && !silent(own)) out.push(`${protocol} ${sound}: ${heard ?? 'nothing'}, though the client has it as ${own}`)
    else if (heard !== null && !known.has(heard)) out.push(`${protocol} ${sound}: ${heard}, which the client doesn't know`)
    else if (heard === 'ui.button.click' && own !== heard) out.push(`${protocol} ${sound}: the click of a button`)
  }
  return out
}

const silent = name => name === 'intentionally_empty'
