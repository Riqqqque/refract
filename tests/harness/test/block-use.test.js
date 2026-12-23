import assert from 'node:assert/strict'
import test from 'node:test'
import { aim, middle } from '../lib/block-use/aim.js'
import { compareUse, differing, metAhead, withoutChance } from '../lib/block-use/compare.js'
import { blocks, nothingToHit, placing } from '../lib/block-use/plan.js'
import { settled, setup, turned } from '../lib/block-use/run.js'

const FULL = [[0, 0, 0, 16, 16, 16]]
const world = (extra = {}) => p => extra[`${p.x} ${p.y} ${p.z}`] ?? (p.y < 0 ? FULL : [])
const feet = { x: 0.5, y: 0, z: 0.5 }

test('a click lands on the first outline on its way', () => {
  const ground = aim(feet, { x: 0.5, y: 0, z: -1.5 }, world())
  assert.deepEqual([ground.pos, ground.face, ground.cursor], [{ x: 0, y: -1, z: -2 }, 1, { x: 0.5, y: 1, z: 0.5 }])
  assert.equal(Math.round(Math.abs(ground.yaw)), 180)
  assert.equal(aim(feet, { x: 0.5, y: 5, z: -9 }, world()), null)
  // A torch leaves the ground behind it in reach, a full block does not.
  const high = p => aim(feet, { x: 0.5, y: 0, z: -1.9 }, world({ '0 0 -2': p }))
  assert.deepEqual([high(FULL).pos.y, high(FULL).face], [0, 3])
  assert.equal(high([[6, 0, 0, 10, 2, 2]]).pos.y, 0)
  assert.equal(high([]).pos.y, -1)
})

test('a click on a low block goes to its top and one on a high block to its front', () => {
  const at = { x: 0, y: 0, z: -2 }
  const click = boxes => aim(feet, middle(at, boxes), world({ '0 0 -2': boxes })).face
  assert.equal(click([[0, 0, 0, 16, 2, 16]]), 1)
  assert.equal(click(FULL), 3)
})

test('every block is clicked and every item that places one is placed', () => {
  const items = placing()
  assert.ok(items.length > 1100 && items.some(c => c.item === 'cocoa_beans' && c.block === 'cocoa'))
  assert.ok(!items.some(c => /command_block|barrier/.test(c.item)))
  const all = new Set(blocks().map(b => b.block))
  for (const name of ['lantern', 'oak_door', 'golden_dandelion', 'copper_golem_statue']) assert.ok(all.has(name), name)
})

test('a block is set up whole, facing the player', () => {
  assert.deepEqual(setup('oak_door', '', 'north'), { low: 'oak_door[facing=south,half=lower]', high: 'oak_door[facing=south,half=upper]' })
  assert.deepEqual(setup('red_bed', '', 'east'), { low: 'red_bed[facing=east,part=foot]', behind: 'red_bed[facing=east,part=head]' })
  assert.deepEqual(setup('candle', '[lit=false]', 'west'), { low: 'candle[lit=false]' })
  assert.deepEqual(setup('oak_sign', '', 'west'), { low: 'oak_sign[rotation=12]' })
})

test('a block faces the player in every case, wherever its turn puts it', () => {
  // A shelf takes a book at its front only. Clicked at the front in one run and at the side in the next, it looks like a fault of ours.
  assert.deepEqual(blocks().filter(b => /facing=/.test(b.state)), [])
  for (const side of ['north', 'east', 'south', 'west']) assert.match(turned(setup('chiseled_bookshelf', '[slot_0_occupied=true]', side).low, side), /facing=west/)
})

test('what a click makes is told as if the player looked east', () => {
  const same = { north: 'lever[face=wall,facing=south]', west: 'lever[face=wall,facing=east]', south: 'lever[face=wall,facing=north]', east: 'lever[face=wall,facing=west]' }
  for (const [side, state] of Object.entries(same)) assert.equal(turned(state, side), same.east, side)
  assert.equal(turned('oak_sign[waterlogged=false,rotation=14]', 'north'), 'oak_sign[rotation=2,waterlogged=false]')
  assert.equal(turned('oak_fence[east=false,north=true,south=false,west=false]', 'north'), 'oak_fence[east=true,north=false,south=false,west=false]')
  assert.equal(turned('rail[shape=south_east]', 'north'), 'rail[shape=south_west]')
  assert.equal(turned('rail[shape=north_south]', 'south'), 'rail[shape=east_west]')
  assert.equal(turned('oak_log[axis=x]', 'west'), 'oak_log[axis=x]')
  assert.equal(turned('oak_log[axis=x]', 'south'), 'oak_log[axis=z]')
  assert.equal(turned('stone', 'south'), 'stone')
})

test('what depends on chance is left out of a state', () => {
  assert.equal(settled('cave_vines[berries=false,age=17]'), 'cave_vines[berries=false,age=0]')
  assert.equal(settled('sculk_sensor[waterlogged=false,sculk_sensor_phase=active,power=10]'), 'sculk_sensor[waterlogged=false,sculk_sensor_phase=inactive,power=0]')
  assert.equal(settled('wheat[age=3]'), 'wheat[age=3]')
})

test('a case is compared by what became of the blocks', () => {
  const want = { changes: { '0,0,-2': 'stone' }, left: 9 }
  const click = { hit: '0,-1,-2 1 0.50,1.00,0.50', answered: true }
  const kinds = (reference, result) => compareUse({ a: reference }, { a: result }).rows.map(r => r.kind)
  assert.deepEqual(kinds(want, { changes: { '0,0,-2': 'stone' }, left: 9, click }), [])
  assert.deepEqual(kinds(want, { changes: {}, left: 10, click }), ['nothing happens'])
  assert.deepEqual(kinds(want, { changes: { '0,0,-2': 'dirt' }, left: 9, click }), ['another block'])
  assert.deepEqual(kinds(want, { changes: { '0,0,-3': 'stone' }, left: 9, click }), ['other places'])
  assert.deepEqual(kinds(want, { changes: { '0,0,-2': 'stone' }, left: 8, click: { ...click, answered: false } }), ['no answer for the client\'s guess', 'another count left'])
  assert.deepEqual(kinds({ ...want, varies: true }, { changes: {}, left: 9, click }), [])
  assert.deepEqual(kinds({ changes: {} }, { click: { hit: null } }), [])
  assert.deepEqual(kinds({ changes: { '0,0,0': 'stone' } }, { click: { hit: null } }), ['can\'t be clicked'])
})

test('a second click on another side of the block says nothing about the block', () => {
  const want = { changes: { '0,0,-2': 'sea_pickle', '2,0,0': 'sea_pickle' }, again: '0,0,-2 1', left: 7 }
  const got = (again, changes, left) => compareUse({ a: want }, { a: { changes, left, clicks: { again: { hit: again, answered: true } } } })
  assert.deepEqual(got('0,0,-2 3 0.50,0.64,0.90', { '0,0,-2': 'sea_pickle', '0,0,-1': 'sea_pickle', '2,0,0': 'sea_pickle' }, 6), { rows: [], counts: {}, elsewhere: 1 })
  assert.equal(got('0,0,-2 3 0.50,0.64,0.90', { '0,0,-2': 'sea_pickle', '0,0,2': 'sea_pickle' }, 8).counts['other places'], 1)
  assert.equal(got('0,0,-2 1 0.50,1.00,0.50', { '0,0,-2': 'sea_pickle', '0,0,-1': 'sea_pickle', '2,0,0': 'sea_pickle' }, 7).counts['other places'], 1)
})

test('a round is played again if one of its cases differs or was never answered', () => {
  const rounds = [
    { kind: 'place', item: 'stone', water: false }, { kind: 'place', item: 'stone', water: true }, { kind: 'place', item: 'lever', water: false },
    { kind: 'use', held: null, blocks: [{ block: 'bell', state: '' }, { block: 'cake', state: '[bites=0]' }] }
  ]
  const same = { changes: {}, click: { hit: '0,0,-2 3 0.50,0.50,1.00', answered: true } }
  const reference = { 'place stone': same, 'place stone in water': same, 'place lever': same, 'use bell|hand': same, 'use cake[bites=0]|hand': same }
  const results = { 'place stone': same, 'place stone in water': { ...same, changes: { '1,0,-1': 'stone' } }, 'use bell|hand': same, 'use cake[bites=0]|hand': same }
  assert.deepEqual(differing(rounds, reference, results), [rounds[1], rounds[2]])
  delete results['use cake[bites=0]|hand']
  assert.deepEqual(differing(rounds, reference, results), rounds.slice(1))
})

test('a click that met another block, because of the form of a stand-in, says nothing about the block', () => {
  const at = (side, hit) => ({ side, click: { hit: `${hit} 0.50,0.50,0.50`, answered: true } })
  // The front of the block, whichever side of the player it is on.
  for (const [side, hit] of [['north', '0,0,-2 3'], ['south', '0,0,2 2'], ['east', '2,0,0 4'], ['west', '-2,0,0 5']]) assert.equal(metAhead(at(side, hit)), '0,0,2 front')
  assert.equal(metAhead(at('west', '-3,0,0 1')), '0,0,3 up')
  assert.equal(metAhead({ side: 'west', click: null }), null)
  const reference = { 'use tube_coral_fan|stone': { changes: { '-1,0,0': 'stone' }, met: '0,0,2 up' } }
  const past = compareUse(reference, { 'use tube_coral_fan|stone': { ...at('east', '3,0,0 4'), changes: { '1,0,0': 'stone' } } })
  assert.deepEqual([past.rows, past.elsewhere], [[], 1])
  assert.equal(compareUse(reference, { 'use tube_coral_fan|stone': at('east', '2,0,0 1') }).counts['nothing happens'], 1)
})

test('what a fire or a dragon egg does by chance is no difference', () => {
  const key = 'use oak_stairs|flint_and_steel'
  const [was, is] = withoutChance(key, { '-1,0,0': 'fire[age=0,up=false]' }, { '-1,0,0': 'fire[age=3,up=false]', '0,0,0': 'air', '0,0,1': 'fire[age=1,up=true]' })
  assert.deepEqual(was, is)
  // No fire at all is one.
  assert.notDeepEqual(...withoutChance(key, { '-1,0,0': 'fire[age=0,up=false]' }, {}))
  assert.notDeepEqual(...withoutChance(key, { '-1,0,0': 'fire[age=0,up=false]' }, { '-1,0,0': 'stone' }))
  assert.deepEqual(...withoutChance('use dragon_egg|stone', { '0,0,0': 'air' }, { '0,0,0': 'air', '-2,1,3': 'dragon_egg' }))
  assert.notDeepEqual(...withoutChance('use dragon_egg|stone', { '0,0,0': 'air' }, {}))
})

test('a version clicks only what its players can aim at', () => {
  assert.ok(nothingToHit(340, 'kelp') && !nothingToHit(393, 'kelp'))
  assert.ok(nothingToHit(578, 'soul_fire') && !nothingToHit(735, 'soul_fire'))
  assert.ok(!nothingToHit(47, 'campfire') && !nothingToHit(47, 'fire_coral'))
})
