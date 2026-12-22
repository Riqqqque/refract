// The blocks and items of the version Refract translates from, and those of older ones.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const load = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const NEWEST = fileURLToPath(new URL('../../data/supplement/pc/26.4/', import.meta.url))
export const blocks = new Map(load(path.join(NEWEST, 'blocks.json')).map(b => [b.name, b]))
export const items = new Map(load(path.join(NEWEST, 'items.json')).map(i => [i.name, i]))

const RARITIES = ['common', 'uncommon', 'rare', 'epic']
const rarities = new Map(load(path.join(NEWEST, 'rarities.json')).map(i => [i.name, RARITIES.indexOf(i.rarity) + 1]))

/** How rare an item is, from 1 for a common one to 4, or 0 if it and `other`, which it goes as, are common. */
export function rarity (name, other) {
  const [real, shown] = [name, other].map(n => rarities.get(n) ?? 1)
  return real === 1 && shown === 1 ? 0 : real
}

export function itemId (name) {
  if (!items.has(name)) throw new Error(`26.4 has no item ${name}`)
  return items.get(name).id
}

/** Where minecraft-data's `kind` for a Java version is, or data/supplement's. */
export function dataPath (minecraftData, version, kind) {
  const ours = fileURLToPath(new URL(`../../data/supplement/pc/${version}/${kind}.json`, import.meta.url))
  if (fs.existsSync(ours)) return ours
  const paths = load(path.join(minecraftData, 'data/dataPaths.json')).pc
  const found = paths[version] ?? paths[version.split('.').slice(0, 2).join('.')]
  if (!found?.[kind]) throw new Error(`minecraft-data has no ${kind} for ${version}`)
  return path.join(minecraftData, 'data', found[kind], `${kind}.json`)
}

export const dataFile = (...which) => load(dataPath(...which))

const valuesOf = p => p.type === 'bool' ? ['true', 'false'] : (p.values ?? Array.from({ length: p.num_values }, (_, i) => i)).map(String)

/** Every state of a block of 1.13 or newer, as [ID, properties]. */
export function * states (block) {
  for (let id = block.minStateId; id <= block.maxStateId; id++) {
    let rest = id - block.minStateId
    const props = {}
    for (const p of [...block.states].reverse()) {
      const values = valuesOf(p)
      props[p.name] = values[rest % values.length]
      rest = Math.floor(rest / values.length)
    }
    yield [id, props]
  }
}

/** The states of a block of 26.4 that have `wanted`, as [ID, properties]. */
export function statesOf (name, wanted) {
  const block = blocks.get(name)
  if (!block) throw new Error(`26.4 has no block ${name}`)
  for (const [key, value] of Object.entries(wanted)) {
    const p = block.states.find(s => s.name === key)
    if (!p || !valuesOf(p).includes(value)) throw new Error(`${name} has no ${key}=${value}`)
  }
  return [...states(block)].filter(([, props]) => Object.entries(wanted).every(([k, v]) => props[k] === v))
}

/** What state `id` of 26.4 is: [name, properties]. */
export function stateOf (id) {
  for (const b of blocks.values()) {
    if (id < b.minStateId || id > b.maxStateId) continue
    for (const [n, props] of states(b)) if (n === id) return [b.name, props]
  }
  throw new Error(`26.4 has no state ${id}`)
}
