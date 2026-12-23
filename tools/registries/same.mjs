// Which older sound plays the same recordings as one of the newest version, by the rules of tools/datagen: the older name in the
// step that lost it, and what a client has among its files without a number for it.
import fs from 'node:fs'
import { load } from './lists.mjs'

const lists = load('sound')
const PROTOCOLS = [47, ...[...lists.keys()].filter(p => p !== 47)].sort((a, b) => a - b)

/** The sounds of a version by number. 1.8 numbers none. */
export const soundsOf = protocol => lists.get(protocol)?.list ?? []

const alike = new Map(PROTOCOLS.map(p => [p, new Map()]))
const files = new Map(PROTOCOLS.map(p => [p, new Map()]))
for (const file of ['recordings.txt', 'renames.txt']) {
  for (const line of fs.readFileSync(new URL(`../datagen/mappings/${file}`, import.meta.url), 'utf8').split('\n')) {
    const [kind, where, ...rest] = line.replace(/(#|--).*/, '').trim().split(/\s+/)
    const newer = Number(where?.split('_')[1])
    if (kind === 'recording') alike.get(newer).set(rest[0], rest[2])
    if (kind === 'rename' && rest[0].split(',').includes('sound')) alike.get(newer).set(rest[2], rest[1])
    if (kind === 'named') files.get(Number(where)).set(rest[0], rest[2])
  }
}

/** The sounds of the newest version that `protocol` has among its files and in no list, by what it calls them. */
export const filed = protocol => files.get(protocol)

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
