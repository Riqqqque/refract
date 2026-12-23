// The carriers of 1.8 to 1.12.2, where a state is a block's number and its damage.
//
// There the client's code says which *line* of which blockstates file draws a state, and leaves out what it finds
// doesn't show. So a pack can't give one state a look of its own, only a line: all states of a line have to lend
// themselves, and each needs another that looks and acts the same. facts/OldLooks.java asked the client for the lines.
import fs from 'node:fs'
import path from 'node:path'
import { items, stateOf, states, statesOf } from './data.js'
import { bare, resolve, text } from './files.js'
import { drawer, partsOf } from './states.js'

/** The first protocol whose blockstates files name whole states, and whose models name their folder. */
export const FLAT = 393

/**
 * The classes, by the names they have since, whose states lend themselves. The game does nothing with these on its own:
 * up to 1.12.2 a client doesn't tell a block that the one beside it has changed. `clicks` as in carriers.js.
 */
const LEND = {
  SlabBlock: {},
  InfestedBlock: {},
  HugeMushroomBlock: {},
  FarmBlock: {},
  SaplingBlock: {},
  WeightedPressurePlateBlock: {},
  CarrotBlock: {},
  PotatoBlock: {},
  NetherWartBlock: {},
  ChorusFlowerBlock: {},
  DaylightDetectorBlock: { clicks: true }
}

/**
 * Whether the models of `parts`, which draw one state together, can be made one: each is one model, all are turned
 * alike, and no two mean different pictures by one name. A line of a blockstates file has room for one model only.
 */
export function joined (jar, parts) {
  const turns = parts.map(p => Array.isArray(p) ? null : JSON.stringify({ ...p, model: '' }))
  if (turns[0] === null || turns.some(t => t !== turns[0])) return false
  const names = new Map()
  return parts.every(({ model }) => Object.entries(resolve(jar, model).textures).every(([key, t]) => {
    if (!names.has(key)) names.set(key, t)
    return names.get(key) === t
  }))
}

// What these games draw by the data that lies beside a block, which has its color, its kind or what is in it (`augment` in engine/steps/s340_393/chunk.calx),
// by the names since, with the first protocol that does.
const TOLD = [
  [/^\w+_banner$/, 47],
  [/^(skeleton|wither_skeleton|zombie|player|creeper)_(wall_)?(skull|head)$/, 47],
  [/^dragon_(wall_)?head$/, 107],
  [/^(?!straw_)\w+_bed$/, 335],
  [/^potted_(azure_bluet|(red|orange|white|pink)_tulip|oxeye_daisy)$/, 47],
  // Up to 1.13.2 that is what a stone slab looks like.
  [/^smooth_stone_slab$/, 47]
]

/** Whether `protocol` draws block `name`, which it doesn't have, as itself although it has no state of its own for it. */
export const toldOf = (name, protocol) => TOLD.some(([names, from]) => protocol >= from && names.test(name))

/**
 * With so few cubes to lend, a block of stone that differs only in which way it lies has one look, as it lies when it
 * is made: basalt on its side shows as basalt that stands. Not so a trunk, whose rings would show on the wrong side.
 */
export function upright (block) {
  const usual = block.looks.find(l => l.usual)
  const same = block.looks.every(l => l.shape.shape === 'cube' && Object.keys(l.props).join() === 'axis' && l.is.key === usual.is.key)
  if (block.looks.length < 2 || !same || /wood|stem/.test(block.facts.sound)) return block
  return { ...block, looks: [{ ...usual, states: block.looks.flatMap(l => l.states) }] }
}

/** What draws `line`, such as `stone_slab#half=top`, in the form `partsOf` of states.js gives. */
export function partsOfLine (jar, line) {
  const [file, variant] = line.split('#')
  const { variants } = jar.json(`blockstates/${file}.json`)
  const found = variants?.[variant]
  if (!found) return []
  return [Array.isArray(found) ? found.map(whole) : whole(found)]
}

// Up to 1.12.2 a model is named without its folder there.
const whole = ({ model, ...turned }) => ({ model: model.replace(/^(\w+:)?/, '$1block/'), ...turned })

/**
 * What draws `state` of `oldStates` where it is the stand-in of state `id` of the newest game. A block that looks at the ones beside it before it
 * is drawn, such as a fence, finds there what the server's does, so what the properties of `id` say of its shape goes for both.
 */
export function partsBeside (jar, { line, placed }, id) {
  if (!line || !placed) return line ? partsOfLine(jar, line) : null
  const [, props] = stateOf(posted(id))
  const [file, variant] = line.split('#')
  const is = Object.fromEntries(variant.split(',').map(p => p.split('=')))
  // A wall's side is low or tall by now.
  for (const key of Object.keys(is)) if ((SHAPING.includes(key) || /_door$/.test(file)) && key in props) is[key] = { none: 'false', low: 'true', tall: 'true' }[props[key]] ?? props[key]
  return partsOf(jar.json(`blockstates/${file}.json`), is).map(p => [p].flat().map(whole)).map(p => p.length > 1 ? p : p[0])
}

// The state these games draw a straight wall as when something lies on it: with a post. In the newest it has high sides there instead.
const posts = new Map()
function posted (id) {
  if (!posts.has(id)) {
    const [name, props] = stateOf(id)
    const bare = props.up === 'false' && ['north', 'east', 'south', 'west'].some(side => props[side] === 'tall')
    posts.set(id, bare ? statesOf(name, { ...props, up: 'true' })[0][0] : id)
  }
  return posts.get(id)
}

/** `block` of blocks.js with each state among those of the look these games draw it with. */
export function drawnHere (block) {
  const moved = block.looks.flatMap(look => look.states).filter(id => posted(id) !== id)
  if (!moved.length) return block
  const looks = block.looks.map(look => ({ ...look, states: look.states.filter(id => posted(id) === id) }))
  for (const id of moved) looks.find(look => look.states.includes(posted(id))).states.push(id)
  return { ...block, looks: looks.filter(look => look.states.length) }
}

// The properties that these games work out from the blocks beside one. A door has all of its own from its two halves together.
const SHAPING = ['shape', 'north', 'east', 'south', 'west', 'up', 'in_wall', 'hinge']

/**
 * The states of `version` by their number: { id, block, props, line, is, facts, ... } as `carriers` of carriers.js has
 * them. What the old game doesn't tell, a block's sound, its light and its name since, is that of the state it became
 * in 1.13.2: `next` is { facts, list, down } of that version, and `up` the mapping from the old one.
 */
export function oldStates (folder, version, { up, next }) {
  const { blocks, shapes } = JSON.parse(fs.readFileSync(path.join(folder, `${version}.json`), 'utf8'))
  const named = []
  for (const b of next.list) for (const [id, props] of states(b)) named[id] = [b.name, props]
  const all = []
  const known = new Map()
  for (const [old, b] of Object.entries(blocks)) {
    for (const [n, [collision, outline, hard, line]] of Object.entries(b.states)) {
      const id = Number(n)
      const since = next.down[up[id]]
      if (since === undefined) continue
      const [block, props] = named[since]
      const its = next.facts.get(block)
      const now = its.at(since - its.first)
      const key = `${old} ${block}`
      if (!known.has(key)) known.set(key, { ...its, layer: b.layer, tool: b.tool, dug: b.dug ? b.dug.split(' ') : [] })
      // Before 1.13 only a whole block keeps the side of the next from being drawn.
      const is = { ...now, collision: shapes[collision], outline: shapes[outline], hard, hides: now.solid, key: [collision, outline, hard, now.key].join() }
      all[id] = { id, block, props, line, placed: b.placed, is: Object.freeze(is), facts: known.get(key), wet: block === 'water' }
    }
  }
  return all
}

/** The oak slab from before 1.3. Only a command gives one, so it goes as the oak slab of today and never the other way round. */
const PETRIFIED = 'petrified_oak_slab'

const alike = (a, b) => a === b || (a > 0 && b > 0 && a / b >= 0.75 && a / b <= 1.34)
const felt = ({ is }) => JSON.stringify([is.collision, is.outline, is.light, is.dims, is.solid])
const busy = s => Number(s.props.power ?? s.props.age ?? s.props.moisture ?? s.props.stage ?? 0)

/**
 * Every spare line of the client: { id, ids, twins, as, block, props, line, is, facts, by, ... }. `ids` are all of its
 * states, `twins` the state each real one is sent as instead, by number, and `as` a state of the newest game that
 * comes down to one of them. `down` is the mapping to the version.
 */
export function oldCarriers (jar, all, down) {
  const text = drawer(jar)
  const lines = new Map()
  for (const s of all) {
    if (!s?.line) continue
    if (!lines.has(s.line)) lines.set(s.line, [])
    lines.get(s.line).push(s)
  }
  const groups = new Map()
  const drawn = new Map()
  for (const [line, those] of lines) {
    // What it looks like depends on the blocks around it.
    if (those.some(s => s.placed)) continue
    const parts = partsOfLine(jar, line)
    // Stone is one of four pictures by chance, and stone with a silverfish in it always the first.
    const look = text(parts.map(p => Array.isArray(p) ? p[0] : p))
    if (look === null) continue
    drawn.set(line, [parts].flat(2).length)
    if (!groups.has(look)) groups.set(look, [])
    groups.get(look).push(line)
  }
  const reach = new Map(down.map((id, i) => [id, i]).reverse())
  const spare = []
  for (const group of groups.values()) {
    const rank = line => { const [s] = lines.get(line); return [s.facts.class in LEND ? 1 : 0, s.block === PETRIFIED ? 1 : 0, busy(s), s.id] }
    const [first, ...others] = group.sort((a, b) => { const y = rank(b); return rank(a).map((n, i) => n - y[i]).find(Boolean) ?? 0 })
    const keep = lines.get(first)
    for (const line of others) {
      const those = lines.get(line)
      const [one] = those
      const rule = LEND[one.facts.class]
      if (!rule || (drawn.get(line) !== drawn.get(first) && one.facts.class !== 'InfestedBlock')) continue
      const twins = new Map(those.map(s => [s.id, keep.find(t => same(s, t))?.id]))
      if ([...twins.values()].includes(undefined)) continue
      const as = those.map(s => reach.get(s.id)).find(n => n !== undefined)
      if (as === undefined) continue
      spare.push({ ...one, ids: those.map(s => s.id), twins, as, by: byOf(one), ...rule })
    }
  }
  return spare
}

// A silverfish makes a stone quick to dig. Few of those are met, and one that is sent as plain stone is dug as the
// server says: the game shows it dug a little early or late. The slab only a command gives sounds like stone.
function same (a, b) {
  return felt(a) === felt(b) && (a.facts.sound === b.facts.sound || a.block === PETRIFIED) && a.facts.layer === b.facts.layer && !a.facts.tinted === !b.facts.tinted &&
    (alike(a.is.hard, b.is.hard) || a.facts.class === 'InfestedBlock')
}

// The names of report.js.
function byOf ({ facts, props, block }) {
  if (facts.class === 'SlabBlock') return props.type === 'double' ? 'two slabs' : 'petrified'
  if (facts.class === 'InfestedBlock') return 'infested'
  if (facts.class === 'HugeMushroomBlock') return 'mushroom inside'
  return facts.class
}

// Before 1.14 a game tells two stacks of one item and damage apart by nothing a block's stack has. So the only items to
// lend are those of the stones with a silverfish in them, which nobody has unless they were given one: [item, its model
// file up to 1.12.2, the stone it looks like].
const STONES = [
  ['infested_stone', 'stone_monster_egg', 'stone'],
  ['infested_cobblestone', 'cobblestone_monster_egg', 'cobblestone'],
  ['infested_stone_bricks', 'stone_brick_monster_egg', 'stone_bricks'],
  ['infested_mossy_stone_bricks', 'mossy_brick_monster_egg', 'mossy_stone_bricks'],
  ['infested_cracked_stone_bricks', 'cracked_brick_monster_egg', 'cracked_stone_bricks'],
  ['infested_chiseled_stone_bricks', 'chiseled_brick_monster_egg', 'chiseled_stone_bricks']
]
// Two that players pick up a lot of. The others go to the blocks that borrow the stone's own look, so that the game's
// guess at what the player puts down is right.
const CARRIED = { infested_cobblestone: 'leaf_litter', infested_mossy_stone_bricks: 'moss_block' }

/**
 * Puts the looks of the items in `files` and returns [{ name, as }]: each item with what it is sent as. Those in `dressed`
 * have a look by their wear already.
 */
export function dressStones (files, shown, dressed = new Set()) {
  const out = []
  for (const [stone, file, plain] of STONES) {
    const those = [CARRIED[stone], ...shown.filter(s => s.looks.some(l => l.carrier.block === stone)).map(s => s.block.name)]
    const name = those.find(n => items.has(n) && !dressed.has(n))
    const model = name && posed(files, name)
    if (!model) continue
    files.put(`assets/minecraft/models/item/${file}.json`, text(model))
    out.push({ name, as: stone }, { name: stone, as: plain })
  }
  return out
}

// The model of item `name`, held as the client holds one of its own that is built the same.
function posed (files, name) {
  const { newest, client } = files
  const { model } = newest.json(`items/${name}.json`)
  if (model.type !== 'minecraft:model') return null
  const { parent, textures } = newest.json(`models/${bare(model.model)}.json`)
  const pictures = Object.fromEntries(Object.entries(textures).map(([key, t]) => [key, bare(t.sprite ?? t)]))
  const host = bare(parent) === 'item/generated' ? 'dead_bush' : hosts(client).get(bare(parent))
  if (!host) return null
  for (const t of Object.values(pictures)) files.texture(t)
  return { parent: `item/${host}`, textures: pictures }
}

// By what a block is built of, `block/cube_all` say, an item of such a block that says nothing of its own.
const known = new WeakMap()
function hosts (client) {
  if (known.has(client)) return known.get(client)
  const found = new Map()
  for (const path of [...client.files.keys()].sort()) {
    const [, item] = /^assets\/minecraft\/models\/item\/(\w+)\.json$/.exec(path) ?? []
    const { parent, textures } = item ? client.json(`models/item/${item}.json`) : {}
    if (!parent?.startsWith('block/') || textures) continue
    const { parent: built, elements } = client.json(`models/${parent}.json`)
    if (built && !elements && !found.has(built)) found.set(built, item)
  }
  known.set(client, found)
  return found
}
