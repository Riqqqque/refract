// What an armor stand can wear on its head to look like a block: for each block of 1.19.4, in the order of
// its states, the item that shows it, how the game draws that item on a head, and which way each state turns it. Before 1.19.4 there are no
// block displays, and the step to 1.19.3 shows them so (engine/steps/s761_762/displays.calx).
//
//   node tools/displays/worn.mjs [--check] [--minecraft-data <folder>]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { states } from '../textures/data.js'
import { fetchJar } from '../textures/jar.js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..')
const FILE = path.join(ROOT, 'engine/steps/s761_762/worn.calx')
const VERSION = '1.19.4'

/** Blocks whose item has another name, first match first. */
const NAMES = [
  [/^(.+)_wall_(hanging_sign|sign|banner|skull|head|fan)$/, '$1_$2'],
  [/^(.*)wall_torch$/, '$1torch'],
  [/^potted_.+$/, 'flower_pot'],
  [/^(.+_)?candle_cake$/, 'cake'],
  [/^(water|lava|powder_snow)_cauldron$/, 'cauldron'],
  [/^(attached_)?(pumpkin|melon)_stem$/, '$2_seeds'],
  [/^(torchflower)_crop$/, '$1_seeds'],
  [/^(kelp|weeping_vines|twisting_vines)_plant$/, '$1'],
  [/^cave_vines(_plant)?$/, 'glow_berries'],
  [/^carrots$/, 'carrot'], [/^potatoes$/, 'potato'], [/^beetroots$/, 'beetroot_seeds'], [/^cocoa$/, 'cocoa_beans'],
  [/^redstone_wire$/, 'redstone'], [/^tripwire$/, 'string'], [/^tall_seagrass$/, 'seagrass'], [/^bamboo_sapling$/, 'bamboo'],
  [/^big_dripleaf_stem$/, 'big_dripleaf'], [/^sweet_berry_bush$/, 'sweet_berries'], [/^piston_head$/, 'piston'],
  [/^powder_snow$/, 'snow_block'], [/^frosted_ice$/, 'ice']
]

/**
 * Blocks whose states have another model than their item: how many quarter turns about x make that of the item's.
 * A piston's item looks up and its block to the north, and a dispenser that looks up has a model for it.
 */
const FROM_ITEM = [
  [/^(sticky_)?piston(_head)?$/, () => 1],
  [/^(dispenser|dropper)$/, p => ['up', 'down'].includes(p.facing) ? 3 : 0],
  [/_trapdoor$/, p => p.open === 'true' ? 1 : p.half === 'top' ? 2 : 0],
  [/_slab$/, p => p.type === 'top' ? 2 : 0]
]

/** The item that shows `block`, or undefined: fluids, fire, portals and air have none. */
export function itemOf (block, items) {
  if (/(^|_)air$/.test(block)) return undefined
  if (items.has(block)) return block
  const [from, to] = NAMES.find(([from]) => from.test(block)) ?? []
  const item = from && block.replace(from, to)
  if (item && !items.has(item)) throw new Error(`${block}: there is no item ${item}`)
  return item
}

/**
 * How `item` looks on a head: `h` a head of its own; `f` flat, and then it isn't on the head but above it; `b` a
 * block as it is, and by the turn its model gets there `r`, `t` or `l` for 90, 180 and 270 degrees.
 */
export function kindOf (item, jar) {
  if (/_(skull|head)$/.test(item)) return 'h'
  let turn
  for (let model = `item/${item}`; ;) {
    if (/^(minecraft:)?(item|builtin)\/generated$/.test(model)) return 'f'
    const m = /builtin/.test(model) ? {} : jar.json(`models/${model.replace(/^minecraft:/, '')}.json`)
    turn ??= m.display?.head
    if (!m.parent) break
    model = m.parent
  }
  const { rotation = [0, 0, 0], translation = [0, 0, 0], scale = [1, 1, 1] } = turn ?? {}
  if (rotation[0] || rotation[2] || translation.some(n => n) || scale.some(n => n !== 1)) return 'f'
  const kind = { 0: 'b', 90: 'r', 180: 't', 270: 'l' }[(rotation[1] + 360) % 360]
  if (!kind) throw new Error(`${item} is turned by ${rotation[1]} degrees on a head`)
  return kind
}

/**
 * How each state of `block` turns the model of its item, as hexadecimal digits: four times the quarter turns about x,
 * and those about y. What repeats is there once. Empty if it turns none, or draws the block another way.
 */
export function turnsOf (block, jar) {
  const file = `blockstates/${block.name}.json`
  const { variants } = jar.has(file) ? jar.json(file) : {}
  if (!variants) return ''
  const first = FROM_ITEM.find(([name]) => name.test(block.name))?.[1] ?? (() => 0)
  const turns = [...states(block)].map(([, props]) => {
    const found = Object.entries(variants).filter(([key]) => !key || key.split(',').every(p => props[p.split('=')[0]] === p.split('=')[1]))
    if (found.length !== 1) throw new Error(`${block.name} has ${found.length} models for ${JSON.stringify(props)}`)
    // Of several the game takes one by chance.
    const { x = 0, y = 0 } = [found[0][1]].flat()[0]
    return ((x / 90 + first(props)) % 4 * 4 + y / 90).toString(16)
  }).join('')
  for (let n = 1; ; n++) {
    const part = turns.slice(0, n)
    if (turns.length % n === 0 && part.repeat(turns.length / n) === turns) return part === '0' ? '' : part
  }
}

/**
 * The tables as text: a word for each block, `-` or a kind, with the number of its states and its item where they
 * aren't 1 and the one after the last, and behind a `/` the place in `turns`, from 1, of how its states turn.
 */
export function words (blocks, items, jar) {
  const turns = []
  const ids = new Map(items.map(i => [i.name, i.id]))
  let last = -1
  let state = 0
  const table = blocks.toSorted((a, b) => a.minStateId - b.minStateId).map(b => {
    if (b.minStateId !== state) throw new Error(`${b.name} begins at ${b.minStateId}, not ${state}`)
    state = b.maxStateId + 1
    const count = state - b.minStateId
    const item = itemOf(b.name, ids)
    const id = item && ids.get(item)
    const kind = item ? kindOf(item, jar) : '-'
    const turn = /[-fh]/.test(kind) ? '' : turnsOf(b, jar)
    if (turn && !turns.includes(turn)) turns.push(turn)
    const word = `${count === 1 ? '' : count}${kind}${item && id !== last + 1 ? id : ''}${turn ? `/${turns.indexOf(turn) + 1}` : ''}`
    last = id ?? last
    return word
  })
  return { table, turns }
}

export const file = ({ table, turns }) => `/// GENERATED by tools/displays/worn.mjs from Minecraft ${VERSION} and minecraft-data. Do not edit.
module steps.s761_762.worn

/// What shows a block of 1.19.4 on an armor stand's head. A word for each block, in the order of their
/// states: how many states it has, if not one; how its item is drawn on a head; and the item, if
/// not the one after the last word's. \`-\`: it has no item. \`h\`: a mob's head. \`f\`: flat, and not on the head
/// but above it. \`b\`: a block as it is, and \`r\`, \`t\` and \`l\`: one turned by 90, 180 and 270 degrees. The number
/// behind a \`/\` is the word of \`TURNS\` that says how its states turn it.
pub const WORN: str = "${table.join(' ')}"

/// How the states of a block turn its item's model: a digit for each, and from the start again when there are more states.
/// It is four times the quarter turns about x, and those about y (\`blockstates\` in the client's jar).
pub const TURNS: str = "${turns.join(' ')}"
`

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values: options } = parseArgs({ options: { check: { type: 'boolean' }, 'minecraft-data': { type: 'string', default: path.join(ROOT, '../refract-ref/minecraft-data') } } })
  const read = kind => JSON.parse(fs.readFileSync(path.join(options['minecraft-data'], `data/pc/${VERSION}/${kind}.json`), 'utf8'))
  const text = file(words(read('blocks'), read('items'), await fetchJar(VERSION)))
  if (!options.check) fs.writeFileSync(FILE, text)
  else if (fs.readFileSync(FILE, 'utf8').replaceAll('\r\n', '\n') !== text) {
    console.error('engine/steps/s761_762/worn.calx is not what tools/displays/worn.mjs makes. Run it without --check.')
    process.exitCode = 1
  }
}
