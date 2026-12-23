// Reads engine/mappings/mappings.bin, and data.calx for where each table is in it (docs/dev/MAPPINGS.md has the format).
import fs from 'node:fs'

const data = fs.readFileSync(new URL('../../engine/mappings/mappings.bin', import.meta.url))
const source = fs.readFileSync(new URL('../../engine/mappings/data.calx', import.meta.url), 'utf8')
const word = at => data.readUInt16LE(at * 2)
const listed = name => JSON.parse(source.match(new RegExp(`${name}: [^=]+= (\\[[^\\]]*\\])`))[1].replace(/,\s*\]/, ']'))
const registries = listed('REGISTRIES')
const protocols = listed('PROTOCOLS')
const directory = listed('DIRECTORY')

const tables = new Map()
function table (lo, registry, down) {
  const at = directory[(protocols.indexOf(lo) * registries.length + registries.indexOf(registry)) * 2 + Number(down)]
  if (!tables.has(at)) {
    const numbers = at + 4 + word(at + 2) * 3
    const shifts = word(at + 3) === 0
    tables.set(at, Array.from({ length: word(at) }, (_, id) => ((shifts ? id : 0) + word(numbers + id)) & 0xffff))
  }
  return tables.get(at)
}

// Through all steps from the first at `client`, each made of the one after it.
const steps = protocols.filter(p => p < 778).sort((a, b) => a - b)
const composed = new Map()
function compose (client, registry, down) {
  const at = steps.findIndex(p => p >= client)
  if (at < 0) return
  const key = `${steps[at]} ${registry} ${down}`
  if (!composed.has(key)) {
    const step = table(steps[at], registry, down)
    const rest = at + 1 < steps.length ? compose(steps[at + 1], registry, down) : null
    composed.set(key, Object.freeze(!rest ? step : down ? rest.map(id => step[id]) : step.map(id => rest[id])))
  }
  return composed.get(key)
}

/** What each block state or item (`registry`) of 26.4 is on `client`, by the steps' tables. */
export const below = (client, registry = 'block_state') => compose(client, registry, true)

/** What each block state or item of `client` is on 26.4. */
export const above = (client, registry = 'block_state') => compose(client, registry, false)
