// The blocks that hide what lies against them, for the displays over stand-ins, are the ones the tables say.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { FILE, SOURCE, solid } from '../../../tools/blocks/solid.mjs'
import { blocks, statesOf } from '../../../tools/textures/data.js'

test('engine/gen/solid.calx is up to date', () => {
  assert.ok(fs.readFileSync(FILE, 'utf8').replaceAll('\r\n', '\n') === SOURCE, 'run node tools/blocks/solid.mjs')
})

test('stone hides what is behind it, and glass, leaves and a slab don\'t', () => {
  const is = (name, props = {}) => statesOf(name, props).every(([id]) => solid.has(id))
  for (const name of ['stone', 'oak_log', 'netherrack', 'red_concrete']) assert.ok(is(name), name)
  for (const [name, b] of blocks) if (/^(air|glass|tinted_glass|ice|water|spawner|oak_stairs)$|_leaves$|_grate$|shulker_box$/.test(name)) for (let id = b.minStateId; id <= b.maxStateId; id++) assert.ok(!solid.has(id), name)
  assert.ok(!is('oak_slab', { type: 'bottom' }) && !is('piston', { extended: 'true', facing: 'up' }) && is('piston', { extended: 'false', facing: 'up' }))
})
