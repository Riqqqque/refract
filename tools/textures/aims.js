// Where a player points to click a newer block that isn't a whole one. The older game goes by the carrier's outline, so
// whether a click there lands on the block only that game can say: tests/harness/lib/real-client/clicks.js asks it.
import { atRest, held, middleOf } from './facts.js'

const SIDES = 'weduns'
const round = n => Math.round(n * 100) / 100

/**
 * { block: [[count, [x, y, z], sides]] } for the blocks `names` of a game's `facts`: `count` states in their order have
 * the middle of their largest box at that point, in sixteenths of a block, and lie against `sides`: w, e, d, u, n and s
 * for west, east, down, up, north and south. A state that is a whole block, or has nothing to click, has the count alone.
 */
export function aims (facts, names) {
  const out = {}
  for (const name of [...names].sort()) {
    const own = facts.get(name)
    const runs = []
    for (let i = 0; i < own.count; i++) {
      const boxes = atRest(own.at(i))
      const whole = !boxes.length || (boxes.length === 1 && boxes[0].join() === '0,0,0,16,16,16')
      const one = whole ? [] : [middleOf(boxes).map(round), held(boxes).map(n => SIDES[n]).join('')]
      const last = runs.at(-1)
      if (last && JSON.stringify(last.slice(1)) === JSON.stringify(one)) last[0]++
      else runs.push([1, ...one])
    }
    if (runs.some(r => r.length > 1)) out[name] = runs
  }
  return out
}
