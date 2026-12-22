import test from 'node:test'
import assert from 'node:assert/strict'
import minecraftData from 'minecraft-data'
import { blockIndex, itemIndex, itemProblem, properties, stateProblem } from '../lib/accuracy.js'

const legacy = minecraftData('1.8.9')
const blocks = blockIndex(47, legacy.blocksArray)
function check (name, props, block, meta) {
  return stateProblem(47, { name, props }, blocks.states.get(block * 16 + meta), blocks.names)
}

test('two slabs on each other may be the whole block, and one stays a slab', () => {
  // White wool is 35, the double stone slab 43 and the single one 44.
  assert.equal(check('white_wool_slab', { type: 'double', waterlogged: 'false' }, 35, 0), undefined)
  assert.equal(check('white_wool_slab', { type: 'double', waterlogged: 'false' }, 43, 0), undefined)
  assert.equal(check('white_wool_slab', { type: 'bottom', waterlogged: 'false' }, 35, 0), 'changed shape')
  assert.equal(check('white_wool_slab', { type: 'bottom', waterlogged: 'false' }, 43, 0) === undefined, false)
  // A door or stairs is no whole block.
  assert.equal(check('white_wool_slab', { type: 'double', waterlogged: 'false' }, 67, 0), 'changed shape')
})

test('numeric doors split the hinge and power from the facing and open bits', () => {
  const door = { half: 'upper', hinge: 'left', powered: 'true', facing: 'north', open: 'true' }
  assert.equal(check('oak_door', door, 64, 10), undefined)
  assert.match(check('oak_door', door, 64, 7), /half/)
  assert.match(check('oak_door', door, 64, 11), /hinge/)
  door.half = 'lower'
  assert.equal(check('oak_door', door, 64, 7), undefined)
  assert.match(check('oak_door', door, 64, 3), /open/)
})

test('mounts retain their attachment and trapdoors can open without power', () => {
  const button = { face: 'floor', facing: 'east', powered: 'true' }
  assert.equal(check('stone_button', button, 77, 13), undefined)
  assert.match(check('stone_button', button, 77, 5), /powered/)
  assert.match(check('stone_button', button, 77, 9), /face/)
  const lever = { face: 'ceiling', facing: 'west', powered: 'false' }
  assert.equal(check('lever', lever, 69, 7), undefined)
  assert.match(check('lever', lever, 69, 0), /axis/)
  const hatch = { half: 'top', facing: 'north', open: 'true', powered: 'false' }
  assert.equal(check('oak_trapdoor', hatch, 96, 12), undefined)
  assert.match(check('oak_trapdoor', hatch, 96, 8), /open/)
})

test('state decoding respects the property order and validates substitute geometry', () => {
  const stairs = minecraftData('1.21.4').blocksByName.oak_stairs
  const props = properties(stairs, stairs.minStateId + 71)
  assert.deepEqual(props, { facing: 'east', half: 'bottom', shape: 'straight', waterlogged: 'false' })
  assert.equal(check('poplar_stairs', props, 53, 0), undefined)
  assert.match(check('poplar_stairs', props, 53, 1), /facing/)
  assert.match(check('poplar_stairs', props, 1, 0), /shape/)
  assert.match(check('poplar_stairs', props, 53, 15), /unrecognised/)
})

test('an inventory variant needs a real item, the right count and the right metadata', () => {
  const index = itemIndex(47, legacy.itemsArray)
  const checkSlot = (name, blockId, itemDamage, itemCount = 3) =>
    itemProblem(47, { name, count: 3 }, { blockId, itemDamage, itemCount }, index)
  assert.match(checkSlot('structure_void', 132, 0), /unknown/)
  assert.equal(checkSlot('structure_void', 166, 0), undefined)
  assert.equal(checkSlot('red_cushion', 171, 14), undefined)
  assert.match(checkSlot('red_cushion', 171, 3), /red_carpet/)
  assert.match(checkSlot('red_cushion', 171, 14, 1), /stack size/)
  assert.match(checkSlot('red_wool', 35, 0), /red_wool/)
  assert.match(checkSlot('ocean_monument_map', 1, 0), /filled_map/)
})

test('what stands in for something to hit is no vine on no side', () => {
  const named = blockIndex(404, minecraftData('1.13.2').blocksArray)
  const vine = side => [...named.states.values()].find(s => s.name === 'vine' && ['north', 'east', 'south', 'west', 'up'].every(k => (s.props[k] === 'true') === (k === side)))
  const problem = (name, props, side) => stateProblem(404, { name, props }, vine(side), named.names)
  const lichen = { down: 'true', north: 'false', east: 'false', south: 'false', west: 'false', up: 'false' }
  assert.equal(problem('weeping_vines', { age: '0' }), 'a vine on no side')
  assert.equal(problem('weeping_vines', { age: '0' }, 'north'), undefined)
  assert.equal(problem('sculk_vein', lichen), 'a vine on no side')
  assert.equal(problem('sculk_vein', { ...lichen, up: 'true' }, 'up'), undefined)
  // On nothing at all, which no game places.
  assert.equal(problem('sculk_vein', { ...lichen, down: 'false' }), undefined)
  // The old numbers have none for the ceiling: the client looks for a block above.
  assert.equal(check('sculk_vein', { ...lichen, up: 'true' }, 106, 0), undefined)
})
