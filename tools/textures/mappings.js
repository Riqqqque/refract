// Reads engine/mappings/mappings.bin (docs/dev/MAPPINGS.md has the format).
import fs from 'node:fs'

const data = fs.readFileSync(new URL('../../engine/mappings/mappings.bin', import.meta.url))
let at = 0
function varint () {
  let value = 0
  for (let shift = 0; ; shift += 7) {
    const byte = data[at++]
    value |= (byte & 127) << shift
    if (byte < 128) return value
  }
}
const list = read => Array.from({ length: varint() }, read)

at = 5
const registries = list(() => { const length = varint(); at += length; return data.toString('latin1', at - length, at) })
const protocols = list(varint)
const entries = list(() => ({ lo: protocols[varint()], registry: registries[data[at++]], down: data[at++] === 1, size: varint(), _: varint(), offset: varint(), length: varint() }))
const start = at

const tables = new Map()
function table (entry) {
  if (tables.has(entry)) return tables.get(entry)
  const out = []
  tables.set(entry, out)
  at = start + entry.offset
  const end = at + entry.length
  while (at < end) {
    const head = varint(); const stop = out.length + (head >>> 1); const v = varint()
    const delta = v & 1 ? -(v >>> 1) - 1 : v >>> 1
    while (out.length < stop) out.push(head & 1 ? v : out.length + delta)
  }
  return out
}

// Through all steps from the first at `client`, each made of the one after it.
const steps = protocols.filter(p => p < 778).sort((a, b) => a - b)
const composed = new Map()
function compose (client, registry, down) {
  const at = steps.findIndex(p => p >= client)
  if (at < 0) return
  const key = `${steps[at]} ${registry} ${down}`
  if (!composed.has(key)) {
    const step = table(entries.find(e => e.lo === steps[at] && e.registry === registry && e.down === down))
    const rest = at + 1 < steps.length ? compose(steps[at + 1], registry, down) : null
    composed.set(key, Object.freeze(!rest ? step : down ? rest.map(id => step[id]) : step.map(id => rest[id])))
  }
  return composed.get(key)
}

/** What each block state or item (`registry`) of 26.4 is on `client`, by the steps' tables. */
export const below = (client, registry = 'block_state') => compose(client, registry, true)

/** What each block state or item of `client` is on 26.4. */
export const above = (client, registry = 'block_state') => compose(client, registry, false)
