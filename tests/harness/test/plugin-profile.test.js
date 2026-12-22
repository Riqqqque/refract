import assert from 'node:assert/strict'
import test from 'node:test'
import { pluginProfile } from '../lib/backend.js'

const from = '[13:07:19] [Server thread/INFO]: System chat: '

test('reads what /profile plugins says about Refract', () => {
  assert.deepEqual(pluginProfile(`${from}  refract 0.2.0 (native)  0.00 ms/t  2 calls  3296.0 µs a call  max 6.02 ms  0 over budget, 0 faults  heap 228 KB`),
    { calls: 2, meanUs: 3296, slowestMs: 6.02, overBudget: 0, faults: 0 })
  assert.deepEqual(pluginProfile(`${from}  refract 0.3.0 (native)  1.20 ms/t  1 call  10.0 µs a call  max 21.50 ms  2 over budget, 1 fault`),
    { calls: 1, meanUs: 10, slowestMs: 21.5, overBudget: 2, faults: 1 })
})

test('takes no other line for it', () => {
  assert.equal(pluginProfile(`${from}Plugins  1 loaded`), null)
  assert.equal(pluginProfile(`${from}    by handler: on_load 6.02 ms (91%)  ·  async 0.57 ms (9%)`), null)
  assert.equal(pluginProfile(`${from}  hello 0.2.0 (native)  0.00 ms/t  2 calls  3296.0 µs a call  max 6.02 ms  0 over budget, 0 faults`), null)
})
