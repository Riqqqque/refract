// What a middle click on each block gives, as the engine has it, is what the tables say.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { FILE, SOURCE, given } from '../../../tools/blocks/picks.mjs'
import { blocks, items } from '../../../tools/textures/data.js'

test('engine/gen/picks.calx is up to date', () => {
  assert.ok(fs.readFileSync(FILE, 'utf8').replaceAll('\r\n', '\n') === SOURCE, 'run node tools/blocks/picks.mjs')
})

test('a middle click gives an item for every block but those nobody can pick', () => {
  const without = [...blocks.keys()].filter(name => !given(name))
  assert.deepEqual(without, ['air', 'water', 'lava', 'moving_piston', 'fire', 'soul_fire', 'nether_portal', 'end_portal', 'end_gateway', 'frosted_ice', 'void_air', 'cave_air', 'bubble_column'])
  assert.deepEqual(['poplar_wall_sign', 'wheat', 'potted_cherry_sapling', 'lime_candle_cake', 'kelp_plant', 'soul_wall_torch'].map(n => given(n)), ['poplar_sign', 'wheat_seeds', 'cherry_sapling', 'cake', 'kelp', 'soul_torch'])
  assert.equal(given('piston_head', { type: 'sticky' }), 'sticky_piston')
  for (const name of blocks.keys()) assert.ok(!given(name) || items.has(given(name)), name)
})
