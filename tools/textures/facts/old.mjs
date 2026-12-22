// What each block state of 1.8 to 1.12.2 is to the player and what draws it:
//   node tools/textures/facts/old.mjs <the folder of fetch.mjs> <the folder of tools/blocks/old-facts.mjs> [version...]
// after `old-facts.mjs <that folder>` (`all.mjs` runs both), which asks the servers for shapes and digging time. OldLooks.java
// asks the clients which line of which file draws a state. The first folder gets both, <version>.json:
// { blocks: { name: { tool, dug, layer, placed, states: { ID: [collision, outline, hardness, line] } } }, shapes }.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { BRIEF, half, writeWhole } from '../places.js'
import { clientOf } from './mojang.mjs'

const PROGRAM = fileURLToPath(new URL('./OldLooks.java', import.meta.url))
const LAYERS = { Solid: 'solid', 'Mipped Cutout': 'cutout', Cutout: 'cutout', Translucent: 'translucent' }
const [folder, old, ...asked] = process.argv.slice(2).map((a, i) => i < 2 ? path.resolve(a) : a)
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))

for (const version of asked.length ? asked : ['1.8.9', '1.9.4', '1.10.2', '1.11.2', '1.12.2']) {
  const { jars } = await clientOf(version)
  const drawn = half(path.join(folder, `${version}-looks.json`))
  execFileSync('java', [...BRIEF, '-Xmx700m', PROGRAM, drawn, ...jars], { cwd: folder, stdio: ['ignore', 'pipe', 'pipe'] })
  const looks = read(drawn)
  fs.rmSync(drawn)
  const { blocks, shapes } = read(path.join(old, `${version}.json`))
  const out = {}
  for (const [name, { layer, placed, states }] of Object.entries(looks)) {
    const own = blocks[name]
    if (!own) throw new Error(`${version}: the server has no ${name}`)
    out[name] = {
      tool: own.tool,
      dug: own.dug,
      layer: LAYERS[layer],
      placed,
      states: Object.fromEntries(Object.entries(states).map(([id, line]) => [id, [...own.states[id].slice(0, 3), line]]))
    }
  }
  writeWhole(path.join(folder, `${version}.json`), JSON.stringify({ blocks: out, shapes }))
  console.log(version, Object.keys(out).length, 'blocks,', Object.values(out).reduce((n, b) => n + Object.keys(b.states).length, 0), 'states')
}
