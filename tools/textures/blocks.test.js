// What decides which newer block an older client shows on which of its states. None of the games is here,
// so the blocks are made up: the rules are the same.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { deflateSync } from 'node:zlib'
import { aims } from './aims.js'
import { partsLeft } from './blocks.js'
import { carriers } from './carriers.js'
import { CLIENTS } from './clients.js'
import { atRest, besideMiddle, factsOf, held, missed } from './facts.js'
import { fewer, least } from './fewer.js'
import { PAST, match, way } from './match.js'
import { shownOn } from './shown.js'
import { dots, locks, partsOf, reach, shapeOf, still } from './states.js'
import { strangers } from './verify.js'

const CUBE = [[0, 0, 0, 16, 16, 16]]
const FACE = { texture: '#all' }
const FACES = Object.fromEntries(['down', 'up', 'north', 'south', 'west', 'east'].map(side => [side, FACE]))

const is = (own = {}) => Object.freeze({ collision: CUBE, outline: CUBE, light: 0, dims: 15, solid: true, hard: 1, moved: false, key: JSON.stringify(own), ...own })
const facts = own => ({ class: 'Block', does: {}, sound: 'stone', friction: 0.6, layer: 'solid', tool: false, dug: ['pickaxe'], ...own })

/** A game with `blocks`: name => { class, states: {property: values}, look(props), is(props), ...facts }. */
function game (blocks) {
  const files = new Map()
  const known = new Map()
  const list = []
  let next = 0
  for (const [name, { states = {}, look = () => name, is: at = () => is(), ...own }] of Object.entries(blocks)) {
    const names = Object.keys(states)
    let all = [{}]
    for (const n of names) all = all.flatMap(p => states[n].map(v => ({ ...p, [n]: v })))
    const first = next
    next += all.length
    list.push({ name, minStateId: first, maxStateId: next - 1, states: names.map(n => ({ name: n, type: 'enum', values: states[n], num_values: states[n].length })) })
    known.set(name, { ...facts(own), first, at: n => at(all[n]) })
    files.set(`blockstates/${name}.json`, { variants: Object.fromEntries(all.map(p => [Object.entries(p).map(e => e.join('=')).join(','), { model: `block/${look(p)}` }])) })
    for (const p of all) files.set(`models/block/${look(p)}.json`, { textures: { all: `block/${look(p)}` }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: FACES }] })
  }
  const paths = new Map([...files].map(([f, json]) => [`assets/minecraft/${f}`, json]))
  return { list, facts: known, jar: { files: paths, has: f => files.has(f), json: f => files.get(f), readPath: p => JSON.stringify(paths.get(p)) } }
}

const spareOf = g => carriers(g.jar, g.facts, g.list)
const look = (own = {}) => ({ drawn: own.name ?? 'new', props: {}, wet: false, is: is(), opaque: true, usual: true, shape: { shape: 'cube', veil: 0 }, states: [0], ...own })
const block = (name, looks, own = {}) => ({ name, looks, facts: facts(own) })
const now = { block: 'stone', props: {}, is: is(), facts: facts(), wet: false }

const TARGET = { class: 'TargetBlock', states: { power: ['0', '1', '2', '3'] } }

test('a state that looks and acts like another is spare, and real blocks go as the idle one', () => {
  const { spare } = spareOf(game({ stone: {}, target: TARGET }))
  assert.deepEqual(spare.map(s => [s.id, s.to]), [[2, 1], [3, 1], [4, 1]])
})

test('a state is not spare if anything about it shows', () => {
  const two = own => spareOf(game({ target: { ...TARGET, ...own } })).spare.map(s => s.props.power)
  assert.deepEqual(two({ look: p => p.power === '3' ? 'lit' : 'target' }), ['1', '2'])
  assert.deepEqual(two({ is: p => is(p.power === '3' ? { light: 7 } : {}) }), ['1', '2'])
  assert.deepEqual(two({ is: p => is(p.power === '3' ? { hard: 9 } : {}) }), ['1', '2'])
  assert.deepEqual(two({ class: 'Block' }), [])
})

test('a block with something inside goes as the plain one, also when that one is spare itself', () => {
  const door = { class: 'DoorBlock', states: { powered: ['true', 'false'] }, look: () => 'door' }
  const { spare } = spareOf(game({ copper_door: door, waxed_copper_door: door, infested_stone: { look: () => 'stone' }, stone: {} }))
  assert.deepEqual(spare.map(s => [s.id, s.to]).sort((a, b) => a[0] - b[0]), [[0, 1], [2, 1], [3, 1], [4, 5]])
})

test('the oak slab only a command gives lends its states though it sounds like stone', () => {
  const slab = { class: 'SlabBlock', states: { type: ['top', 'bottom', 'double'] }, look: p => `oak_${p.type}` }
  const spare = other => spareOf(game({ oak_slab: { ...slab, sound: 'wood' }, [other]: slab })).spare.map(s => [s.id, s.to])
  assert.deepEqual(spare('petrified_oak_slab'), [[3, 0], [4, 1], [5, 2]])
  assert.deepEqual(spare('waxed_oak_slab'), [])
})

test('blocks get a look in their order, all of it or none', () => {
  const { spare } = spareOf(game({ target: TARGET }))
  const three = ['a', 'b', 'c'].map(name => look({ name }))
  const found = match([block('one', [look({ name: 'x' })]), block('three', three), block('two', three.slice(0, 2))], spare, () => now, 754)
  assert.deepEqual(found.shown.map(s => s.block.name), ['one', 'two'])
  assert.deepEqual(found.left.map(l => [l.block.name, l.why]), [['three', 'room']])
  assert.equal(new Set(found.shown.flatMap(s => s.looks.map(l => l.carrier.id))).size, 3)
  assert.equal(found.free.length, 0)
})

test('a carrier that is far too slow to dig goes to what nothing else can show', () => {
  // Two states of a target, and two of a barrel that takes the most time.
  const { spare } = spareOf(game({ target: { ...TARGET, states: { power: ['0', '1'] } }, dropper: { class: 'DropperBlock', states: { triggered: ['false', 'true'] }, look: () => 'dropper', is: () => is({ hard: 50 }) } }))
  const found = match(['one', 'two', 'three'].map(name => block(name, [look({ name })])), spare, () => now, 754)
  assert.deepEqual(found.shown.map(s => [s.block.name, s.looks[0].carrier.block]), [['one', 'target'], ['two', 'dropper']])
  assert.deepEqual(found.left.map(l => [l.block.name, l.why]), [['three', 'room']])
})

test('a block moves to another carrier to make room, but not to one much worse', () => {
  // One state of each that breaks as fast, and what is lit fits only on a target.
  const dropper = own => ({ class: 'DropperBlock', states: { triggered: ['false', 'true'] }, look: () => 'dropper', ...own })
  const { spare } = spareOf(game({ target: { ...TARGET, states: { power: ['0', '1'] }, layer: 'cutout' }, dropper: dropper({ sound: 'wood' }) }))
  const clear = look({ name: 'grate', opaque: false, shape: { shape: 'clear cube', veil: 1, still: false, covers: {} }, is: is({ solid: false }) })
  const there = () => ({ ...now, is: is({ solid: false }) })
  const open = spare.map(s => s.block === 'target' ? { ...s, is: is({ solid: false }) } : s)
  const on = (sound, protocol) => match([block('mud', [look({ name: 'mud', is: is({ solid: false }) })], { sound }), block('grate', [clear])], open, there, protocol).shown.map(s => [s.block.name, s.looks[0].carrier.block])
  assert.deepEqual(on('stone', 754), [['mud', 'dropper'], ['grate', 'target']])
  // Before 1.14 what goes where is a matter of its own.
  assert.deepEqual(on('stone', 404), [['mud', 'target']])
})

test('what lies on any side shows fewer of them where there is no room for all', () => {
  const SIDES = ['down', 'up', 'north', 'south', 'west', 'east']
  const looks = Array.from({ length: 64 }, (_, n) => Object.fromEntries(SIDES.map((s, i) => [s, String(!!(n >> i & 1))]))).map((props, i) => look({ name: SIDES.filter(s => props[s] === 'true').join() || 'none', props, states: [i] }))
  const vein = block('vein', looks, { class: 'SculkVeinBlock' })
  assert.deepEqual([least(vein), fewer(vein).length, fewer(block('stone', [look()])).length], [7, 2, 0])
  const [two, one] = fewer(vein).map(b => Object.fromEntries(b.looks.map((l, i) => [looks[i].drawn, l.drawn])))
  assert.deepEqual([two['down,up,north'], two['up,east'], one['down,up,north'], one['up,east'], one.up, one.none], ['down,north', 'up,east', 'down', 'east', 'up', 'none'])
  const free = n => spareOf(game({ target: { ...TARGET, states: { power: Array.from({ length: n + 1 }, (_, i) => String(i)) } } })).spare
  const drawn = (n, after = []) => { const { shown, left } = match([vein, ...after], free(n), () => now, 754); return [new Set(shown.find(s => s.block === vein)?.looks.map(l => l.look.drawn)).size, shown.find(s => s.block === vein)?.fewer, left.length] }
  assert.deepEqual([64, 63, 22, 21, 7, 6].map(n => drawn(n)), [[64, false, 0], [22, true, 0], [22, true, 0], [7, true, 0], [7, true, 0], [0, undefined, 1]])
  // A block that comes later goes before the sides nobody needs.
  assert.deepEqual(drawn(64, [block('late', [look({ name: 'late' })])]), [22, true, 0])
})

test('crops lend the ages that look like another, though they are aimed at a little higher', () => {
  const crop = { class: 'CarrotBlock', layer: 'cutout', states: { age: ['0', '1', '2'] }, look: p => `carrots_${p.age === '2' ? 1 : 0}`, is: p => is({ collision: [], solid: false, hard: 0, outline: [[0, 0, 0, 16, 2 + Number(p.age), 16]] }) }
  const g = game({ carrots: crop, wheat: { ...crop, class: 'CropBlock' } })
  assert.deepEqual(spareOf(g).spare.map(s => [s.id, s.to, s.turns]), [[1, 0, true]])
})

test('a carpet may go on what the client has nothing of, and a slab may not', () => {
  const flat = high => is({ collision: [[0, 0, 0, 16, high, 16]], outline: [[0, 0, 0, 16, high, 16]], solid: false, hard: 0.1 })
  const wire = { ...TARGET, layer: 'cutout', is: () => is({ collision: [], solid: false, hard: 0, outline: [[0, 0, 0, 16, 1, 16]] }) }
  const why = (high, protocol) => match([block('new', [look({ is: flat(high), opaque: false, shape: { shape: 'boxes', veil: 0, covers: {} } })])], spareOf(game({ wire })).spare, () => ({ ...now, is: flat(high) }), protocol).left[0]?.why
  assert.deepEqual([why(1, 477), why(8, 477), why(1, 404)], [undefined, 'shape', 'shape'])
})

test('from 1.17 on the tools that dig a block are those the server names', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-facts-'))
  const one = { states: [[1, [0, 0, 0, 0, true, 1, false, false, false]]] }
  fs.writeFileSync(path.join(folder, 'old.json'), JSON.stringify({ shapes: [[]], blocks: { chorus_flower: { ...one, dug: 'sword' }, grass: { ...one, dug: 'hoe' } } }))
  const jar = { files: new Map() }
  const server = new Map([['chorus_flower', { dug: ['axe'] }]])
  const dug = facts => [...facts].map(([name, f]) => [name, ...f.dug])
  assert.deepEqual(dug(factsOf(folder, 'old', jar)), [['chorus_flower', 'sword'], ['grass', 'hoe']])
  assert.deepEqual(dug(factsOf(folder, 'old', jar, server)), [['chorus_flower', 'axe'], ['grass', 'hoe']])
  fs.rmSync(folder, { recursive: true })
})

test('what is drawn alike shares a state', () => {
  const { spare } = spareOf(game({ target: TARGET }))
  const { shown, free } = match([block('copper', [look({ name: 'x' })]), block('waxed_copper', [look({ name: 'x' })])], spare, () => now, 754)
  assert.equal(shown[0].looks[0].carrier, shown[1].looks[0].carrier)
  assert.equal(free.length, 2)
})

test('two slabs on each other go where their whole block goes, and one stays what it was', () => {
  const { spare } = spareOf(game({ target: TARGET }))
  const slab = (name, own) => block(`${name}_slab`, ['bottom', 'double'].map(type => {
    const whole = type === 'double'
    return look({ name: whole ? name : `${name} ${type}`, props: { type }, opaque: whole, shape: { shape: whole ? 'cube' : 'boxes', veil: 0 }, is: whole ? is() : is({ outline: [[0, 0, 0, 16, 8, 16]] }) })
  }), { class: 'SlabBlock', ...own })
  const found = match([slab('slate'), block('slate', [look({ name: 'slate' })]), slab('chalk')], spare, () => now, 754)
  assert.deepEqual(found.shown.map(s => s.block.name), ['slate'])
  assert.deepEqual(found.left.map(l => l.block.name), ['slate_slab', 'chalk_slab'])
  assert.deepEqual(found.doubles.map(d => [d.look.drawn, d.look.props.type, d.carrier]), [['slate', 'double', found.shown[0].looks[0].carrier]])
  assert.equal(found.free.length, 2)
})

test('no carrier is worse than the stand-in where the player would feel it', () => {
  const why = (carrier, wanted, own = {}, protocol = 754) => match([block('new', [look(wanted)], own)], spareOf(game({ target: { ...TARGET, ...carrier } })).spare, () => ({ ...now, is: wanted.is ?? now.is }), protocol).left[0]?.why
  assert.equal(why({}, {}), undefined)
  // To fall through what the server has, or bump into what it hasn't.
  assert.equal(why({ is: () => is({ collision: [], solid: false }) }, {}), 'shape')
  assert.equal(why({ is: () => is({ solid: false }) }, { is: is({ collision: [] }), opaque: false, shape: { shape: 'planes', veil: 0 } }), 'shape')
  // Holes would be black.
  assert.equal(why({ is: () => is({ solid: false }) }, { opaque: false, shape: { shape: 'clear cube', veil: 1 } }), 'clear')
  assert.equal(why({ is: () => is({ solid: false }), layer: 'cutout' }, { opaque: false, shape: { shape: 'clear cube', veil: 1 } }), undefined)
  assert.equal(why({}, { is: is({ light: 15 }) }), 'light')
  // From 1.19 on a block that breaks at a touch flickers until the server is through.
  assert.equal(why({ is: () => is({ hard: 0 }) }, { is: is({ hard: 3 }) }, {}, 754), undefined)
  assert.equal(why({ is: () => is({ hard: 0 }) }, { is: is({ hard: 3 }) }, {}, 767), 'quick')
  assert.equal(why({ is: () => is({ hard: 0 }) }, { is: is({ hard: 0.5 }) }, {}, 767), undefined)
})

test('a button only goes where a click finds it', () => {
  const half = { is: () => is({ outline: [[0, 0, 0, 16, 8, 16]], collision: [], solid: false }) }
  const wanted = { is: is({ outline: [[5, 6, 0, 11, 10, 2]], collision: [], solid: false }), opaque: false }
  const why = type => match([block('new', [look(wanted)], { class: type })], spareOf(game({ target: { ...TARGET, ...half } })).spare, () => now, 754).left[0]?.why
  assert.equal(why('ButtonBlock'), 'shape')
  assert.equal(why('Block'), undefined)
})

// Outlines of the games' own blocks, in sixteenths.
const OUTLINES = {
  whole: CUBE,
  litter: [[0, 0, 0, 8, 1, 8]],
  flower: [[5, 0, 5, 11, 10, 11]],
  bush: [[2, 0, 2, 14, 13, 14]],
  cane: [[2, 0, 2, 14, 16, 14]],
  bud: [[0, 4, 4, 3, 12, 12]],
  hanging: [[7, 7, 7, 9, 16, 9]],
  wire: [[0, 1, 0, 16, 2.5, 16]],
  plate: [[1, 0, 1, 15, 0.5, 15]],
  // Against the floor and all four walls.
  clump: [[0, 0, 0, 16, 1, 16], [0, 1, 0, 1, 16, 16], [1, 1, 0, 16, 16, 1], [1, 1, 15, 16, 16, 16], [15, 1, 1, 16, 16, 15]]
}

test('how often a click goes past is told by the outlines', () => {
  const past = (real, shown) => missed(OUTLINES[real], OUTLINES[shown])
  for (const name of Object.keys(OUTLINES)) assert.equal(past(name, name), 0)
  // Leaf litter that lies on the ground, and what 1.19 showed it on until December 2026.
  assert.ok(past('litter', 'hanging') > 0.95)
  assert.ok(past('litter', 'wire') < 0.2 && past('litter', 'plate') < 0.4)
  // A bud on a wall and a plate on the floor, as 1.14 to 1.16.5 had it. A clump on the walls seen from inside.
  for (const [real, shown] of [['bud', 'plate'], ['clump', 'wire'], ['flower', 'hanging'], ['bush', 'hanging']]) assert.ok(past(real, shown) > PAST, `${real} on ${shown}`)
  for (const [real, shown] of [['flower', 'bush'], ['flower', 'cane'], ['clump', 'whole'], ['litter', 'whole']]) assert.ok(past(real, shown) < 0.1, `${real} on ${shown}`)
  // What it lies against is behind it, so nobody looks from there.
  assert.deepEqual(['litter', 'bud', 'hanging', 'whole'].map(name => held(OUTLINES[name])), [[2], [0], [3], []])
})

test('a plant is looked at in the middle of its block, wherever the game moves it', () => {
  const moved = is({ outline: [[1, 0, 1, 7, 10, 7]], moved: true })
  assert.deepEqual(atRest(moved), OUTLINES.flower)
  assert.equal(atRest(moved), atRest(is({ outline: moved.outline, moved: true })))
  assert.equal(atRest(is({ outline: OUTLINES.bud })), OUTLINES.bud)
})

test('no block goes where a click on it hits what is behind', () => {
  // A plant that hangs has a state to spare, and one that stands a second.
  const plant = (outline, own = {}) => ({ class: 'TargetBlock', states: { power: ['0', '1'] }, is: () => is({ collision: [], outline, solid: false, hard: 0 }), layer: 'cutout', ...own })
  const litter = { ...look({ name: 'litter', is: is({ collision: [], outline: OUTLINES.litter, solid: false, hard: 0 }), opaque: false }), shape: { shape: 'planes', veil: 1, still: true, covers: {} } }
  const stands = { ...now, is: is({ collision: [], outline: OUTLINES.bush, solid: false, hard: 0 }) }
  const on = blocks => match([block('leaf_litter', [litter])], spareOf(game(blocks)).spare, () => stands, 760)
  assert.equal(on({ propagule: plant(OUTLINES.hanging) }).left[0].why, 'shape')
  // Also where the stand-in is further off.
  const both = on({ propagule: plant(OUTLINES.hanging), tripwire: plant(OUTLINES.wire, { sound: 'wool' }) })
  assert.deepEqual(both.shown.map(s => s.looks[0].carrier.block), ['tripwire'])
})

test('the middle of a high look has to be on its carrier as well', () => {
  // Moss that climbs the wall in the south, on a crop half as high and on one that fills its place.
  const climbing = [[0, 0, 15, 16, 16, 16]]
  const crop = high => [[0, 0, 0, 16, high, 16]]
  assert.ok(missed(climbing, crop(7)) < PAST && besideMiddle(climbing, crop(7)) > 0.45, `${missed(climbing, crop(7))} ${besideMiddle(climbing, crop(7))}`)
  assert.equal(besideMiddle(climbing, crop(16)), 0)
  assert.equal(besideMiddle(climbing, climbing), 0)
  // With a low piece on the wall beside it, the point is still the middle of the high one.
  const low = [[0, 0, 0, 1, 10, 16], ...climbing]
  assert.ok(besideMiddle(low, crop(7)) > 0.45, `${besideMiddle(low, crop(7))}`)
})

test('where to click is the middle of the largest part, and which side it lies against', () => {
  const states = [is({ outline: OUTLINES.litter }), is({ outline: OUTLINES.litter }), is({ outline: OUTLINES.bud }), is(), is({ outline: [] }), is({ outline: OUTLINES.clump })]
  const known = new Map([['litter', { count: states.length, at: n => states[n] }], ['stone', { count: 1, at: () => is() }]])
  assert.deepEqual(aims(known, ['stone', 'litter']), { litter: [[2, [4, 0.5, 4], 'd'], [1, [1.5, 8, 8], 'w'], [2], [1, [8, 0.5, 8], 'wedns']] })
})

// A picture two dots wide, each row's dots said as how much of them shows.
function picture (...rows) {
  const chunk = (type, body) => { const head = Buffer.alloc(8); head.writeUInt32BE(body.length); head.write(type, 4, 'latin1'); return Buffer.concat([head, body, Buffer.alloc(4)]) }
  const size = Buffer.from([0, 0, 0, 2, 0, 0, 0, rows.length, 8, 6, 0, 0, 0])
  const data = Buffer.from(rows.flatMap(([a, b]) => [0, 9, 9, 9, a, 9, 9, 9, b]))
  return Buffer.concat([Buffer.alloc(8), chunk('IHDR', size), chunk('IDAT', deflateSync(data))])
}

/** A jar with `models` and `pictures`, each by its name after `block/`. */
function jarOf (models, pictures) {
  return {
    has: f => /^models/.test(f) ? f.slice(13, -5) in models : f.slice(15, -4) in pictures,
    json: f => models[f.slice(13, -5)],
    read: f => pictures[f.slice(15, -4)]
  }
}

test('holes are cut out where the carrier has none, and where they would hide what is behind', () => {
  const plant = { opaque: false, shape: { shape: 'planes', veil: 1, still: true, covers: {} } }
  const carrier = (layer, own = {}) => ({ facts: facts({ layer }), is: is({ solid: false, ...own }) })
  assert.equal(way(plant, carrier('cutout'), 754), 'whole')
  assert.equal(way(plant, carrier('solid'), 754), 'pieces')
  assert.equal(way(plant, carrier('tripwire'), 754), 'pieces')
  assert.equal(way(plant, carrier('tripwire'), 767), 'whole')
  assert.equal(way({ ...plant, shape: { ...plant.shape, still: false } }, carrier('solid'), 754), 'clear')
  assert.equal(way({ ...plant, shape: { ...plant.shape, veil: 2 } }, carrier('solid'), 754), 'clear')
})

test('a look covers what its carrier keeps the game from drawing', () => {
  const plate = { hides: 1, solid: false, outline: [[0, 0, 0, 16, 8, 16]] }
  const carrier = own => ({ facts: facts({ layer: 'cutout' }), is: is({ ...plate, ...own }) })
  const box = (from, to, faces = FACES) => jarOf({ a: { textures: { all: 'block/a' }, elements: [{ from, to, faces }] } }, { a: picture([255, 255], [255, 255]) })
  const on = (jar, own, turn = {}) => way({ opaque: false, shape: shapeOf(jar, [{ model: 'block/a', ...turn }]) }, carrier(own), 767)
  assert.equal(on(box([0, 0, 0], [16, 8, 16])), 'whole')
  assert.equal(on(box([0, 0, 0], [16, 12, 16])), 'whole')
  assert.equal(on(box([0, 0, 0], [16, 7, 16])), 'shape')
  assert.equal(on(box([1, 0, 0], [16, 8, 16])), 'shape')
  assert.equal(on(box([1, 0, 0], [16, 8, 16]), { hides: 0 }), 'whole')
  // Nothing that stands in the middle of a block hides a side of the next.
  assert.equal(on(box([4, 4, 4], [8, 8, 8]), { outline: [[1, 0, 1, 15, 16, 15]] }), 'whole')
  // Turned as the file with its states turns it: what faces north goes down, and east by a turn around y.
  const north = box([0, 0, 0], [16, 16, 3])
  const sides = turn => Object.entries(shapeOf(north, [{ model: 'block/a', ...turn }]).covers).filter(([, dots]) => dots === (1n << 256n) - 1n).map(([side]) => side)
  assert.deepEqual([{}, { x: 90 }, { x: 270 }, { y: 90 }, { x: 90, y: 90 }].map(sides), [['north'], ['down'], ['up'], ['east'], ['down']])
  assert.equal(reach([[[0, 0, 0], [16, 1, 1]]], 'down'), 0x0001000100010001000100010001000100010001000100010001000100010001n)
})

test('a block built of parts is as good as a whole one when no side has a gap', () => {
  const plane = (from, to, side) => ({ textures: { all: 'block/a' }, elements: [{ from, to, faces: { [side]: { texture: '#all' } } }] })
  const { north, ...others } = FACES
  const jar = jarOf({
    body: { textures: { all: 'block/a' }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: others }] },
    left: plane([0, 0, 0], [8, 16, 0], 'north'),
    right: plane([8, 0, 0], [16, 16, 0], 'north'),
    deep: plane([8, 0, 1], [16, 16, 1], 'north'),
    away: plane([8, 0, 0], [16, 16, 0], 'south'),
    holed: { ...plane([8, 0, 0], [16, 16, 0], 'north'), textures: { all: 'block/b' } }
  }, { a: picture([255, 255], [255, 255]), b: picture([0, 255], [255, 255]) })
  const whole = (names, turn = {}) => shapeOf(jar, names.map(name => ({ model: `block/${name}`, ...turn }))).wrapped
  assert.ok(north && whole(['body', 'left', 'right']) && whole(['body', 'left', 'right'], { y: 90 }))
  for (const last of ['left', 'deep', 'away', 'holed']) assert.equal(whole(['body', 'left', last]), false, last)
})

test('a model in pieces is the whole one dot for dot', () => {
  const pictures = { a: picture([255, 0], [255, 255]), moves: picture([255, 0], [255, 255], [255, 255], [255, 255]), glass: picture([255, 99], [255, 255]) }
  const face = (uv, own = {}) => ({ south: { uv, texture: '#all', ...own } })
  const model = (...elements) => ({ textures: { all: 'block/a' }, elements })
  const whole = model({ from: [0, 0, 8], to: [16, 16, 8], faces: face([0, 0, 16, 16]) })
  const jar = jarOf({
    whole,
    pieces: model({ from: [0, 0, 8], to: [8, 16, 8], faces: face([0, 0, 8, 16]) }, { from: [8, 0, 8], to: [16, 8, 8], faces: face([8, 8, 16, 16]) }),
    moved: model({ from: [0, 0, 8], to: [8, 16, 8], faces: face([0, 0, 8, 16]) }, { from: [8, 8, 8], to: [16, 16, 8], faces: face([8, 8, 16, 16]) }),
    mirrored: model({ from: [0, 0, 8], to: [8, 16, 8], faces: face([8, 0, 0, 16]) }, { from: [8, 0, 8], to: [16, 8, 8], faces: face([8, 8, 16, 16]) }),
    colored: model({ from: [0, 0, 8], to: [16, 16, 8], faces: face([0, 0, 16, 16], { tintindex: 0 }) })
  }, pictures)
  const of = (name, plain) => dots(jar, jar, [{ model: `block/${name}` }], plain)
  assert.equal(of('pieces'), of('whole'))
  assert.notEqual(of('moved'), of('whole'))
  assert.notEqual(of('colored'), of('whole'))
  assert.equal(of('colored', true), of('whole'))
  assert.deepEqual(['a', 'moves', 'glass'].map(name => still(jar, `block/${name}`)), [true, false, false])
})

test('a picture the file locks is turned before it is cut', () => {
  const model = (...elements) => ({ textures: { all: 'block/a' }, elements })
  // A vein lies against the north, and its file turns it to the other sides with the picture upright.
  const sheet = (from, to, north, south) => ({ from, to, faces: { north: { uv: north, texture: '#all' }, south: { uv: south, texture: '#all' } } })
  const jar = jarOf({
    vein: model(sheet([0, 0, 1], [16, 16, 1], [16, 0, 0, 16], [0, 0, 16, 16])),
    pieces: model(sheet([0, 8, 1], [8, 16, 1], [8, 0, 0, 8], [0, 0, 8, 8]), sheet([0, 0, 1], [16, 8, 1], [16, 8, 0, 16], [0, 8, 16, 16])),
    // The same with the picture on the north turned by a half, as the engine cuts it.
    half: model(
      { from: [8, 0, 1], to: [16, 8, 1], faces: { north: { uv: [0, 8, 8, 0], texture: '#all' } } },
      { from: [0, 8, 1], to: [16, 16, 1], faces: { north: { uv: [0, 16, 16, 8], texture: '#all' } } },
      { from: [0, 8, 1], to: [8, 16, 1], faces: { south: { uv: [0, 0, 8, 8], texture: '#all' } } },
      { from: [0, 0, 1], to: [16, 8, 1], faces: { south: { uv: [0, 8, 16, 16], texture: '#all' } } }
    )
  }, { a: picture([255, 0], [255, 255]) })
  const of = (name, turn) => dots(jar, jar, [{ model: `block/${name}`, ...turn }])
  const none = { down: 0, up: 0, north: 0, south: 0, west: 0, east: 0 }
  // Around y a picture on the four sides stays upright by itself. On top it turns back.
  assert.deepEqual([{}, { y: 90 }, { y: 180 }].map(locks), [none, { ...none, down: 1, up: 3 }, { ...none, down: 2, up: 2 }])
  for (const y of [0, 90, 180, 270]) assert.equal(of('pieces', { y }), of('vein', { y, uvlock: true }))
  for (const x of [90, 270]) {
    assert.deepEqual([locks({ x }).north, locks({ x }).south], [2, 0])
    assert.equal(of('half', { x }), of('vein', { x, uvlock: true }))
    // The lock moves the picture on the pieces, not the pieces.
    assert.notEqual(of('pieces', { x, uvlock: true }), of('vein', { x, uvlock: true }))
  }
})

test('a block made of parts keeps them for every state that is not lent', () => {
  const all = ['0', '1', '2'].flatMap(age => ['true', 'false'].map(up => ({ age, up })))
  const lent = { props: { age: '1', up: 'false' }, all, free: ['age'] }
  const own = [{ when: { up: 'true' }, apply: 'wall' }, { when: { OR: [{ up: 'true' }, { up: 'false' }] }, apply: 'side' }, { apply: 'glow' }]
  const left = partsLeft(own, [lent])
  for (const props of all) assert.deepEqual(partsOf({ multipart: left }, props), props.age === '1' && props.up === 'false' ? [] : partsOf({ multipart: own }, props))
})

test('fire on the ground lends its age to fire of another color, and to nothing else', () => {
  const flat = is({ collision: [], outline: [], solid: false, hides: false, light: 15 })
  const g = game({ fire: { class: 'FireBlock', sound: 'wool', states: { age: ['0', '1'], up: ['true', 'false'] }, is: () => flat } })
  const { spare } = spareOf(g)
  assert.deepEqual(spare.map(s => [s.id, s.to]), [[3, 1]])
  const thin = { is: is({ collision: [], outline: [[0, 0, 0, 16, 1, 16]], solid: false, hides: false, light: 10 }), opaque: false, shape: { shape: 'cross', veil: 0 } }
  const there = () => ({ block: 'fire', props: {}, is: flat, facts: facts({ class: 'FireBlock' }), wet: false })
  const found = match([block('soul_fire', [look(thin)], { class: 'SoulFireBlock', sound: 'wool' }), block('petals', [look({ ...thin, name: 'petals' })], { class: 'FlowerBedBlock' })], [...spare, { ...spare[0], id: 9 }], there, 498)
  assert.deepEqual(found.shown.map(s => s.block.name), ['soul_fire'])
})

test('a pack that changes a real block, or misses a look, is found', () => {
  const g = game({ target: TARGET })
  const newest = game({ sulfur: {} })
  const { spare } = spareOf(g)
  const shown = [{ block: { name: 'sulfur' }, looks: [{ look: { props: {} }, carrier: spare[0] }] }]
  const said = variants => {
    const files = new Map(Object.entries({
      'assets/minecraft/blockstates/target.json': { variants },
      'assets/minecraft/models/block/sulfur.json': newest.jar.json('models/block/sulfur.json')
    }))
    return strangers({ files, readPath: p => files.has(p) ? JSON.stringify(files.get(p)) : undefined }, g.jar, newest.jar, shown, g.list)
  }
  const model = 'minecraft:block/sulfur'
  assert.deepEqual(said({ 'power=1': { model } }), [])
  assert.match(said({ 'power=2': { model } }).join(), /"power":"1".* isn't drawn as sulfur.*"power":"2".* isn't drawn as the client does/s)
  assert.match(said({ 'power=1': { model }, 'power=9': { model } }).join(), /the block is never power=9/)
  assert.match(said({}).join(), /isn't drawn as sulfur/)
})

test('every look in the engine\'s table has a state no real block has', () => {
  for (const protocol of [47, ...CLIENTS.filter(c => c.blocks).flatMap(c => c.protocols)]) {
    const { looks, real } = shownOn(protocol)
    assert.ok(looks.length > 0)
    const lent = new Set(real.map(p => p[0]))
    for (const [id, carrier] of looks) assert.ok(id !== carrier && lent.has(carrier) || looks.some(l => l[0] === carrier))
    for (const [id, twin] of real) assert.ok(!lent.has(twin), `${id} goes as ${twin}, which goes as another`)
  }
})
