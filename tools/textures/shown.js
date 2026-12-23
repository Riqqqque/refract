// What a client with the pack gets in place of what, read back from the table the engine has.
import fs from 'node:fs'
import { items as newest, stateOf } from './data.js'

const TABLE = new URL('../../engine/gen/looks.bin', import.meta.url)
/** `How.Worn` of the engine: such a table says more of each item, and what the items go as. */
const WORN = 3
/** More than any item can be used. */
export const MOST_USES = 2048

let names
const named = id => (names ??= new Map([...newest].map(([name, i]) => [i.id, name]))).get(id)

/**
 * The block states of the pack for `protocol`, as pairs of 26.4's IDs: `looks` are newer blocks, each with
 * the state it borrows, and `real` are states that lent theirs, each with the one that looks the same. `items` are the
 * names of the items that go as another one because of the pack, name => name. `coats` are the newer blocks that stay their stand-in and
 * have displays over it (coats.js): for each block which models each of its states has, { first, model, states: [[model * 8 + side]], pattern }, where blocks
 * with the same `pattern` have the same. From 1.9 to 1.13.2 a model is an item and how worn it is. There `wears` are those items, by 26.4's IDs, and the
 * `model` of a block is `MOST_USES` times the place of its item among them, plus the wear less 1.
 */
export function shownOn (protocol, table = fs.readFileSync(TABLE)) {
  let at = 9
  const varint = () => { let n = 0; for (let i = 0; ; i += 7) { const b = table[at++]; n |= (b & 127) << i; if (b < 128) return n } }
  for (let packs = varint(); packs > 0; packs--) {
    const length = varint()
    const next = at + length
    const protocols = Array.from({ length: varint() }, varint)
    if (!protocols.includes(protocol)) { at = next; continue }
    at += 20
    varint()
    for (let turns = varint(); turns > 0; turns--) { varint(); varint() }
    const worn = table[at] === WORN
    at += 5
    const skip = (rows, numbers) => { for (let n = rows * numbers; n > 0; n--) varint() }
    const items = new Map()
    let item = 0
    for (let rows = varint(); rows > 0; rows--) {
      item += varint()
      const as = varint()
      if (as) items.set(named(item), named(as - 1))
      if (worn) skip(1, 2)
    }
    if (worn) skip(varint(), 4)
    const pairs = []
    let first = 0
    for (let runs = varint(); runs > 0; runs--) {
      first += varint()
      const [count, target, step] = [varint(), varint(), varint()]
      for (let i = 0; i < count; i++) pairs.push([first + i, target + i * step])
    }
    const lent = new Set(pairs.map(p => p[0]))
    const list = one => Array.from({ length: varint() }, one)
    const wears = list(varint)
    const patterns = list(() => list(() => list(varint)))
    let block = 0
    const coats = list(() => {
      block += varint()
      const pattern = varint()
      const model = varint()
      const item = varint()
      return { first: block, pattern, model: worn ? item * MOST_USES + model : model, states: patterns[pattern] }
    })
    return { looks: pairs.filter(p => lent.has(p[1])), real: pairs.filter(p => !lent.has(p[1])), items, coats, wears: worn ? wears : [] }
  }
  return { looks: [], real: [], items: new Map(), coats: [], wears: [] }
}

/** State `id` of 26.4 as a command has it: `oak_log[axis=x]`. */
export function stateText (id) {
  const [name, props] = stateOf(id)
  const list = Object.entries(props).map(p => p.join('='))
  return list.length ? `${name}[${list}]` : name
}
