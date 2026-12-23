// What engine/gen/digging.bin says of every block state: how hard it is and what digs it. tools/blocks/digging.mjs writes it.
import fs from 'node:fs'
import path from 'node:path'
import { repoRoot } from './paths.js'

export const TOOLS = ['pickaxe', 'axe', 'shovel', 'hoe']

/** Protocols and their states, `{ hardness, needsTool, tools }` each, by number. A protocol that isn't there has the blocks of the next one. */
export function digTable (bytes = fs.readFileSync(path.join(repoRoot(), 'engine/gen/digging.bin'))) {
  let at = 0
  const varint = () => { let n = 0; for (let shift = 0; ; shift += 7) { const b = bytes[at++]; n |= (b & 127) << shift; if (b < 128) return n } }
  const profiles = Array.from({ length: bytes[at++] + 1 }, () => {
    const [hardness, bits] = [bytes.readFloatBE(at), bytes[at + 4]]
    at += 5
    return { hardness, needsTool: (bits & 1) === 1, tools: TOOLS.filter((_, i) => bits & 2 << i) }
  })
  const table = new Map()
  for (let left = bytes[at++]; left > 0; left--) {
    const protocol = bytes.readUInt16BE(at)
    at += 2
    const states = []
    for (let runs = varint(); runs > 0; runs--) {
      const profile = profiles[bytes[at++]]
      for (let n = varint(); n > 0; n--) states.push(profile)
    }
    table.set(protocol, states)
  }
  return table
}
