// A town of newer blocks, away from the village: streets between rows of stairs, slabs, walls and bars that older games have only
// stand-ins for. From 1.14 on the ones nearest to a player have armor stands over them, up to 512, and from 1.19.4 on displays, up to 1,024 (docs/dev/LEGACY_TEXTURES.md).
import { FLOOR } from './player.js'

const HALF = 47
/** Its middle, farther from the village than anybody sees. */
export const TOWN = { x: 400, z: 0 }
const ROW = 4
/** How far a player runs along a street, and back. */
export const WALK = 60
const KINDS = ['lime_wool_stairs', 'calcite_wall', 'cinnabar_brick_stairs', 'copper_bars', 'sulfur_brick_slab[type=top]', 'polished_calcite_stairs[facing=south]', 'poplar_fence', 'snow_brick_stairs[half=top]',
  'yellow_concrete_stairs[facing=west]', 'cinnabar_wall', 'oxidized_copper_bars', 'polished_sulfur_stairs[facing=east]', 'light_blue_wool_slab', 'snow_brick_wall', 'poplar_stairs[facing=south]', 'copper_lantern']
const ROWS = Math.floor(2 * HALF / ROW)

/** Where the street of player `n` begins. */
export const streetOf = n => ({ x: TOWN.x - WALK / 2 + 0.5, y: FLOOR + 1, z: TOWN.z - HALF + ROW * (n * 7 % ROWS) + 2.5 })

/** The commands that build it: a floor, and rows three blocks high of a kind for each eight blocks. */
export function townCommands () {
  const [west, east, north, south] = [TOWN.x - HALF, TOWN.x + HALF, TOWN.z - HALF, TOWN.z + HALF]
  const all = [`fill ${west} ${FLOOR} ${north} ${east} ${FLOOR} ${south} minecraft:stone_bricks`]
  for (let row = 0; row < ROWS; row++) {
    const z = north + row * ROW
    for (let i = 0, x = west; x + 7 <= east; i++, x += 8) all.push(`fill ${x} ${FLOOR + 1} ${z} ${x + 7} ${FLOOR + 3} ${z} minecraft:${KINDS[(i * 5 + row * 3) % KINDS.length]}`)
  }
  return all
}
