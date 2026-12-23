import assert from 'node:assert/strict'
import test from 'node:test'
import { shareOf } from '../lib/cli.js'

test('the shares of a list are the whole list, each thing once', () => {
  const list = Array.from({ length: 52 }, (_, i) => i)
  for (const parts of [1, 2, 3, 60]) {
    const shares = Array.from({ length: parts }, (_, i) => shareOf(list, `${i + 1}/${parts}`))
    assert.deepEqual(shares.flat().sort((a, b) => a - b), list)
    assert.ok(Math.max(...shares.map(s => s.length)) - Math.min(...shares.map(s => s.length)) <= 1)
  }
  for (const wrong of ['0/2', '3/2', '2', '1/0', 'a/b', '']) assert.throws(() => shareOf(list, wrong), /number of a number/)
})
