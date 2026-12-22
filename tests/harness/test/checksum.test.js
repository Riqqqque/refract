import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checksum, hashed } from '../lib/survival/checksum.js'

test('a checksum of custom_data is the one the game makes', () => {
  // What `NbtOps.convertTo(HashOps.CRC32C_INSTANCE, …)` of the 26.4.1 jar gives, as in engine/checksums.calx.
  const mark = { type: 'compound', value: { 'Refract|773': { type: 'int', value: 1651 } } }
  const fields = {
    byte: [{ type: 'byte', value: -3 }, -722991802],
    short: [{ type: 'short', value: -300 }, 1041873889],
    int: [{ type: 'int', value: 70000 }, -743182218],
    long: [{ type: 'long', value: [-2, -705032704] }, 1145392769],
    float: [{ type: 'float', value: 1.5 }, -1709970540],
    double: [{ type: 'double', value: -0.1 }, 1438588090],
    text: [{ type: 'string', value: 'dør 😀' }, -472567871],
    '': [{ type: 'string', value: '' }, 1615905556],
    bytes: [{ type: 'byteArray', value: [1, -1] }, 584560778],
    ints: [{ type: 'intArray', value: [1, -1] }, -1024574055],
    longs: [{ type: 'longArray', value: [[0, 1], [-1, -1]] }, -2095440496],
    list: [{ type: 'list', value: { type: 'string', value: ['a', 'b'] } }, 1583971709],
    none: [{ type: 'list', value: { type: 'end', value: [] } }, -1978007022],
    inner: [mark, 1027325616],
    empty: [{ type: 'compound', value: {} }, -982207288]
  }
  for (const [name, [tag, want]] of Object.entries(fields)) assert.equal(checksum(tag) | 0, want, name)
  assert.deepEqual(hashed({ itemId: 9, itemCount: 5, components: [{ type: 'custom_data', data: { name: '', ...mark } }, { type: 'damage', data: 4 }] }),
    { itemId: 9, itemCount: 5, components: [{ type: 'custom_data', hash: 1027325616 }, { type: 'damage', hash: 0 }], removeComponents: [] })
  assert.equal(hashed({ itemCount: 0 }), null)
})
