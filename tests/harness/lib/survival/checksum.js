// The checksum a game since 1.21.5 gives for a stack's `custom_data` in a click (`HashOps`, 26.4.1 jar): a CRC32C over a byte for the
// kind of each value, then the value, or the checksums of what is in it. The engine has the same in engine/checksums.calx.
import { isEmpty } from './items.js'

const TABLE = Uint32Array.from({ length: 256 }, (_v, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0x82F63B78 : n >>> 1
  return n >>> 0
})
const crc = bytes => ~bytes.reduce((state, b) => TABLE[(state ^ b) & 0xFF] ^ (state >>> 8), -1) >>> 0

/** `kind`, the numbers with the lowest byte first, and the byte `end` if there is one. */
function sum (kind, method, size, values, end = null) {
  const out = Buffer.alloc(1 + size * values.length + (end === null ? 0 : 1))
  out[0] = kind
  values.forEach((v, i) => out[method](v, 1 + i * size))
  if (end !== null) out[out.length - 1] = end
  return crc(out)
}

const long = v => Array.isArray(v) ? (BigInt(v[0]) << 32n) + BigInt(v[1] >>> 0) : BigInt(v)
const text = s => crc(Buffer.concat([Buffer.from(Uint32Array.of(s.length).buffer), Buffer.from(s, 'utf16le')]).reduce((all, b) => [...all, b], [12]))

/** The checksum of a tag as prismarine-nbt has it, `{ type, value }`. */
export function checksum ({ type, value }) {
  switch (type) {
    case 'byte': return sum(6, 'writeInt8', 1, [value])
    case 'short': return sum(7, 'writeInt16LE', 2, [value])
    case 'int': return sum(8, 'writeInt32LE', 4, [value])
    case 'long': return sum(9, 'writeBigInt64LE', 8, [long(value)])
    case 'float': return sum(10, 'writeFloatLE', 4, [value])
    case 'double': return sum(11, 'writeDoubleLE', 8, [value])
    case 'string': return text(value)
    case 'list': return sum(4, 'writeUInt32LE', 4, (value.value ?? []).map(v => checksum({ type: value.type, value: v })), 5)
    case 'compound': {
      const all = Object.entries(value).map(([key, tag]) => [text(key), checksum(tag)]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
      return sum(2, 'writeUInt32LE', 4, all.flat(), 3)
    }
    case 'byteArray': return sum(14, 'writeInt8', 1, value, 15)
    case 'intArray': return sum(16, 'writeInt32LE', 4, value, 17)
    case 'longArray': return sum(18, 'writeBigInt64LE', 8, value.map(long), 19)
  }
  throw new Error(`no checksum for a tag of type ${type}`)
}

/** A wire stack as a click has it. Of the components only `custom_data` gets its checksum, the others 0. */
export const hashed = stack => isEmpty(stack)
  ? null
  : {
      itemId: stack.itemId,
      itemCount: stack.itemCount,
      components: (stack.components ?? []).map(({ type, data }) => ({ type, hash: type === 'custom_data' ? checksum(data) | 0 : 0 })),
      removeComponents: stack.removeComponents ?? []
    }
