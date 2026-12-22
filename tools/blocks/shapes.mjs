#!/usr/bin/env node
// What the player bumps into and aims at, for every block state of every version, small enough to keep in the repository.
//
//   node tools/blocks/shapes.mjs <facts folder>...
//
// Writes tools/blocks/shapes.bin out of the facts of the games themselves (README.md). The page about how blocks act and the
// table of all versions are counted from it, without a Minecraft of any kind.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { pathToFileURL } from 'node:url'
import { above } from '../textures/mappings.js'
import { CLIENTS, readFacts } from './table.mjs'

const FILE = new URL('shapes.bin', import.meta.url)
/** Each version there are facts of, by its protocol: a client for each set of blocks, the server, and 1.13, whose numbers are its own. */
const SETS = [...CLIENTS, [393, '1.13'], [779, '26.4.1']].sort((a, b) => a[0] - b[0])

/** The facts of `sets` as text: a list of forms, a list of kinds, and for each version which kind each state is. */
function pack (sets) {
  const [boxes, kinds] = [new Map(), new Map()]
  const number = (map, key) => map.get(key) ?? map.set(key, map.size).get(key)
  const versions = sets.map(([protocol, states]) => {
    const runs = [] // [kind, how many states], with -1 for numbers no state has
    const last = Math.max(...states.keys())
    for (let id = 0; id <= last; id++) {
      const s = states.get(id)
      const kind = s ? number(kinds, [number(boxes, JSON.stringify(s.hit)), number(boxes, JSON.stringify(s.aim)), Number(s.hardness === 0)].join()) : -1
      if (runs.at(-1)?.[0] === kind) runs.at(-1)[1]++
      else runs.push([kind, 1])
    }
    return [protocol, runs.flat()]
  })
  return JSON.stringify({ boxes: [...boxes.keys()].map(k => JSON.parse(k)), kinds: [...kinds.keys()].map(k => k.split(',').map(Number)), versions })
}

let read
/** For `protocol` what each block state is: `{ hit, aim, touch }`, with boxes in sixteenths and whether it breaks at a touch. */
export function shapesOf (protocol) {
  if (!read) {
    const { boxes, kinds, versions } = JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(FILE)))
    // The same object for the same kind, in every version, so that who compares many can remember pairs.
    const all = kinds.map(([hit, aim, touch]) => ({ hit: boxes[hit], aim: boxes[aim], touch: touch === 1 }))
    read = { all, versions }
  }
  // A version without facts of its own has the numbers of the next one that has them.
  const [, runs] = read.versions.find(([p]) => p >= protocol) ?? []
  if (!runs) throw new Error(`No shapes for protocol ${protocol}`)
  const out = []
  for (let i = 0; i < runs.length; i += 2) for (let n = 0; n < runs[i + 1]; n++) out.push(read.all[runs[i]])
  return out
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const folders = process.argv.slice(2)
  if (!folders.length) throw new Error('usage: shapes.mjs <facts folder>...')
  const sets = SETS.map(([protocol, version]) => {
    const file = folders.map(f => path.join(f, `${version}.json`)).find(f => fs.existsSync(f))
    if (!file) throw new Error(`No facts of ${version}`)
    const states = readFacts(file)
    if (protocol >= 393 && protocol < 778 && states.size !== above(protocol).length) throw new Error(`${version} has ${states.size} states, and the mappings ${above(protocol).length}`)
    return [protocol, states]
  })
  const packed = zlib.brotliCompressSync(pack(sets), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_LGWIN]: 24 } })
  fs.writeFileSync(FILE, packed)
  console.log(`${sets.length} versions, ${packed.length} bytes`)
}
