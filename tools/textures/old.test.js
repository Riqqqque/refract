// The rules of their own that 1.8 to 1.12.2 have, on made-up blocks: none of the games is here.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wetness } from './carriers.js'
import { CLIENTS } from './clients.js'
import { blocks, stateOf } from './data.js'
import { match } from './match.js'
import { joined, oldCarriers, partsOfLine, upright } from './old.js'
import { shownOn } from './shown.js'
import { inOrder } from './wanted.js'

const CUBE = [[0, 0, 0, 16, 16, 16]]
const is = own => Object.freeze({ collision: CUBE, outline: CUBE, light: 0, dims: 15, solid: true, hard: 1, moved: false, hides: true, key: JSON.stringify(own ?? {}), ...own })
const facts = own => ({ class: 'Block', does: {}, sound: 'stone', friction: 0.6, layer: 'solid', tool: false, dug: ['pickaxe'], ...own })
const faces = Object.fromEntries(['down', 'up', 'north', 'south', 'west', 'east'].map(side => [side, { texture: '#all' }]))

/** A client's jar with `files`: name without its end => what is in it. */
function jarOf (files) {
  const all = new Map(Object.entries(files).map(([name, json]) => [`${name}.json`, json]))
  return { has: f => all.has(f), json: f => all.get(f) }
}
const cube = picture => ({ textures: { all: picture }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces }] })

// Two double slabs by their numbers, 0 with a seam and 8 without, as whole stone looks, and stone.
const slabs = (own = {}) => {
  const slab = (id, line, more = {}) => ({ id, block: 'smooth_stone_slab', props: { type: 'double' }, line, placed: false, is: is(), facts: facts({ class: 'SlabBlock' }), wet: false, ...more })
  const all = [slab(0, 'slab#seam'), slab(8, 'slab#all', own), { id: 16, block: 'smooth_stone', props: {}, line: 'stone#normal', placed: false, is: is(), facts: facts(), wet: false }]
  const jar = jarOf({
    'blockstates/slab': { variants: { seam: { model: 'seam' }, all: { model: 'whole' } } },
    'blockstates/stone': { variants: { normal: { model: 'whole' } } },
    'models/block/seam': cube('blocks/seam'),
    'models/block/whole': cube('blocks/whole')
  })
  return oldCarriers(jar, all, [16, 0, 8])
}

test('a line lends itself when all its states have a twin that looks and acts the same', () => {
  const [spare, ...more] = slabs()
  assert.equal(more.length, 0)
  assert.deepEqual([spare.line, spare.ids, [...spare.twins], spare.as, spare.by], ['slab#all', [8], [[8, 16]], 2, 'two slabs'])
  // One that sounds otherwise doesn't, but for the oak slab only a command gives.
  const wood = { facts: facts({ class: 'SlabBlock', sound: 'wood' }) }
  assert.deepEqual(slabs(wood), [])
  assert.equal(slabs({ ...wood, block: 'petrified_oak_slab' }).length, 1)
  // Not one that takes twice as long to dig, and none whose looks depend on the blocks beside it.
  assert.deepEqual(slabs({ is: is({ hard: 2 }) }), [])
  assert.deepEqual(slabs({ placed: true }), [])
})

test('the oak slab only a command gives lends its line to the other, though its number is lower', () => {
  const slab = (id, block, line, sound) => ({ id, block, props: { type: 'top' }, line, placed: false, is: is(), facts: facts({ class: 'SlabBlock', sound }), wet: false })
  const jar = jarOf({ 'blockstates/old': { variants: { top: { model: 'top' } } }, 'blockstates/oak': { variants: { top: { model: 'top' } } }, 'models/block/top': cube('blocks/oak') })
  const spare = oldCarriers(jar, [slab(0, 'petrified_oak_slab', 'old#top', 'stone'), slab(8, 'oak_slab', 'oak#top', 'wood')], [0, 8])
  assert.deepEqual(spare.map(s => [s.line, [...s.twins], s.by]), [['old#top', [[0, 8]], 'petrified']])
})

test('a line names its models without their folder', () => {
  const jar = jarOf({ 'blockstates/a': { variants: { normal: { model: 'one', y: 90 }, many: [{ model: 'refract:one' }, { model: 'two' }] } } })
  assert.deepEqual(partsOfLine(jar, 'a#normal'), [{ model: 'block/one', y: 90 }])
  assert.deepEqual(partsOfLine(jar, 'a#many'), [[{ model: 'refract:block/one' }, { model: 'block/two' }]])
  assert.deepEqual(partsOfLine(jar, 'a#none'), [])
})

test('models are joined when they lie alike and mean the same pictures by their names', () => {
  const jar = jarOf({ 'models/block/a': cube('block/a'), 'models/block/b': cube('block/b'), 'models/block/more': { ...cube('block/a'), textures: { all: 'block/a', top: 'block/top' } } })
  assert.equal(joined(jar, [{ model: 'block/a' }, { model: 'block/more' }]), true)
  assert.equal(joined(jar, [{ model: 'block/a' }, { model: 'block/b' }]), false)
  assert.equal(joined(jar, [{ model: 'block/a', y: 90 }, { model: 'block/more' }]), false)
  assert.equal(joined(jar, [[{ model: 'block/a' }], { model: 'block/more' }]), false)
})

const look = (props, own = {}) => ({ props, drawn: JSON.stringify(props), usual: props.axis === 'y', is: is(), opaque: true, shape: { shape: 'cube', veil: 0 }, states: [props.axis ?? props.part], ...own })
const block = (name, looks, own = {}) => ({ name, looks, facts: facts(own) })

test('stone that lies on its side stands up, and a trunk stays as it is', () => {
  const three = ['x', 'y', 'z'].map(axis => look({ axis }))
  const basalt = upright(block('basalt', three))
  assert.equal(basalt.looks.length, 1)
  assert.deepEqual([basalt.looks[0].props.axis, basalt.looks[0].states], ['y', ['x', 'y', 'z']])
  assert.equal(upright(block('log', three, { sound: 'wood' })).looks.length, 3)
  const two = [look({ part: 'a' }, { usual: true }), look({ part: 'b' })]
  assert.equal(upright(block('other', two)).looks.length, 2)
})

test('where little can be shown, what is in the wild goes before what is in buildings', () => {
  const often = new Map([['brick', { place: 1, files: 90, wild: 0 }], ['ore', { place: 1, files: 4, wild: 4 }], ['ground', { place: 0, files: 1, wild: 1 }], ['made', { place: 2, files: 0, wild: 0 }]])
  const list = ['made', 'brick', 'ore', 'ground'].map(name => block(name, [look({ part: 'a' })]))
  assert.deepEqual(inOrder(list, often).map(b => b.name), ['ground', 'brick', 'ore', 'made'])
  assert.deepEqual(inOrder(list, often, true).map(b => b.name), ['ground', 'ore', 'brick', 'made'])
})

test('what has a stand-in of its own kind waits until the others have had their turn', () => {
  const [spare] = slabs()
  // A newer flower goes as a flower the game has already, and the other block as plain stone.
  const flower = block('flower', [look({ part: 'a' })], { class: 'FlowerBlock' })
  const ore = block('ore', [look({ part: 'b' })])
  const now = l => ({ block: 'any', props: {}, wet: false, ...l === flower.looks[0] ? { is: is({ solid: false }), facts: facts({ class: 'FlowerBlock' }) } : { is: is(), facts: facts() } })
  const first = protocol => match([flower, ore], [spare], now, protocol).shown.map(s => s.block.name)
  assert.deepEqual([first(340), first(404)], [['ore'], ['flower']])
})

test('what grows in water stays water, and is no plant in a hole in the sea', () => {
  for (const { protocols: [protocol] } of CLIENTS.filter(c => c.protocols[0] < 393)) {
    const dry = shownOn(protocol).looks.map(([id]) => stateOf(id)[0]).filter(name => wetness(blocks.get(name), {}))
    assert.deepEqual([protocol, ...new Set(dry)], [protocol])
  }
})
