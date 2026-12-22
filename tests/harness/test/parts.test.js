import assert from 'node:assert/strict'
import test from 'node:test'
import { joined, partOf } from '../lib/parts.js'
import { PROTOCOLS } from '../lib/versions.js'

test('the parts of a sweep hold every version once', () => {
  for (const parts of [1, 2, 3, 7]) {
    const all = Array.from({ length: parts }, (_, i) => partOf(PROTOCOLS, `${i + 1}/${parts}`))
    assert.deepEqual(joined(all.flat().map(protocol => ({ protocol })), PROTOCOLS).map(r => r.protocol), PROTOCOLS)
    assert.ok(Math.max(...all.map(p => p.length)) - Math.min(...all.map(p => p.length)) <= 1)
  }
  for (const wrong of ['0/3', '4/3', '3', 'a/b', '1/0']) assert.throws(() => partOf(PROTOCOLS, wrong), /a part is/)
})

test('a part that is missing, there twice or unknown is an error', () => {
  const of = (...protocols) => protocols.map(protocol => ({ protocol }))
  assert.throws(() => joined(of(47), [47, 107]), /missing 107/)
  assert.throws(() => joined(of(47, 107, 107), [47, 107]), /twice or unknown 107/)
  assert.throws(() => joined(of(47, 5), [47]), /unknown 5/)
  assert.throws(() => joined([], [47]), /missing 47/)
})
