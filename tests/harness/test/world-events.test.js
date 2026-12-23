import assert from 'node:assert/strict'
import test from 'node:test'
import { gaps, LEFT, told } from '../lib/world-events.js'

test('every event an older game doesn\'t know is told to it, or left out for a reason', () => {
  assert.deepEqual(gaps(), [])
})

test('an event that is missing, too new or has another sound is found', () => {
  const table = told()
  table.delete(1505)
  table.set(1501, { ...table.get(1501), since: 393 })
  table.set(1042, { ...table.get(1042), sounds: [[548, 'block.grindstone.use']] })
  table.set(3009, { since: 763, sounds: [] })
  const found = gaps(table)
  assert.equal(found.length, 4, found.join('\n'))
  for (const event of [1505, 1501, 1042, 3009]) assert(found.some(f => f.startsWith(`${event}:`)), `${event}`)
  assert(3009 in LEFT)
})
