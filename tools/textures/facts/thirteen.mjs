// What each block state of 1.13 and 1.13.2 is to the player, in the form BlockFacts.java gives:
//   node tools/textures/facts/thirteen.mjs <the folder of fetch.mjs> <the folder of tools/blocks/old-facts.mjs> [version...]
// after `old-facts.mjs <that folder> 1.13 1.13.2` (`all.mjs` runs both). Mojang has no list of names for their code, so
// BlockFacts.java can't read them. Their blocks are those of 1.14.4, though, with the same states. So
// classes, sounds and light are 1.14.4's, and what a game without names can tell, shapes and digging
// time, is their own.
import fs from 'node:fs'
import path from 'node:path'
import { writeWhole } from '../places.js'

const [folder, old, ...asked] = process.argv.slice(2)
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const next = read(path.join(folder, '1.14.4.json'))

// 1.14 named the signs after their wood, and gave note blocks six instruments more, at the end.
const NAMES = { sign: 'oak_sign', wall_sign: 'oak_wall_sign' }

const COLLISION = 0
const OUTLINE = 1
const HARD = 5

for (const version of asked.length ? asked : ['1.13', '1.13.2']) {
  const own = read(path.join(old, `${version}.json`))
  const blocks = {}
  let first = 0
  for (const [name, block] of Object.entries(own.blocks)) {
    const same = next.blocks[NAMES[name] ?? name]
    if (!same) throw new Error(`1.14.4 has no ${name}`)
    const all = same.states.flatMap(([count, values]) => Array(count).fill(values))
    const mine = Object.values(block.states)
    // 1.13.1 gave TNT, corals and the conduit a yes or no more. The no comes second, and is what they were.
    const each = all.length === 2 * mine.length ? all.filter((_, i) => i % 2) : all
    if (each.length !== mine.length && name !== 'note_block') throw new Error(`${name} has ${mine.length} states, and ${each.length} in 1.14.4`)
    const states = []
    for (const [i, [collision, outline, hard]] of mine.entries()) {
      const values = [...each[i]]
      values[COLLISION] = collision
      values[OUTLINE] = outline
      // 1.14.4's number, unless it is another: the two are rounded differently.
      if (Math.abs(values[HARD] - hard) > 1e-3) values[HARD] = hard
      const last = states.at(-1)
      if (last && last[1].join() === values.join()) last[0]++
      else states.push([1, values])
    }
    blocks[name] = { ...same, first, states }
    first += mine.length
  }
  writeWhole(path.join(folder, `${version}.json`), JSON.stringify({ blocks, shapes: own.shapes }))
  console.log(version, Object.keys(blocks).length, 'blocks,', first, 'states')
}
