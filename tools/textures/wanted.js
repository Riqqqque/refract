// What a version lacks of the newest game's blocks, and which of them its players meet most.
import { gunzipSync } from 'node:zlib'
import { wetness } from './carriers.js'
import { blocks, states } from './data.js'
import { partsOf, shapeOf } from './states.js'

/**
 * The blocks no state of which comes through whole: `down` and `up` are the mappings to and from the
 * version. Each has its `looks`, one for every group of states that look and act alike. A block that
 * the client works by itself, such as a door, has one for every state that differs in more than what
 * `idle` names: the client's guess at what a click does then comes out right.
 */
export function wanted (jar, facts, down, up, idle) {
  const out = []
  for (const block of blocks.values()) {
    const all = [...states(block)]
    if (all.some(([id]) => up[down[id]] === id)) continue
    const definition = jar.json(`blockstates/${block.name}.json`)
    const own = facts.get(block.name)
    const still = idle(own.class)
    const looks = new Map()
    for (const [id, props] of all) {
      const parts = partsOf(definition, props)
      const is = own.at(id - block.minStateId)
      const wet = wetness(block, props)
      const drawn = JSON.stringify(parts)
      const key = [drawn, wet, is.key, still && JSON.stringify({ ...props, ...Object.fromEntries(still.map(k => [k, 0])) })].join('|')
      if (!looks.has(key)) looks.set(key, { drawn, parts, wet, is, props, shape: shapeOf(jar, parts), states: [], usual: false })
      looks.get(key).states.push(id)
      if (id === block.defaultState) looks.get(key).usual = true
    }
    out.push({ name: block.name, facts: own, looks: [...looks.values()] })
  }
  return out
}

// Where the newest game's data names a block, from what players see most of to what they see least of.
const PLACES = [
  ['ground', /^data\/minecraft\/worldgen\/(material_rule|noise_settings)\//],
  ['nature', /^data\/minecraft\/(worldgen\/(feature|placed_feature|carver|processor_list)|structure)\//],
  ['building', /^data\/minecraft\/recipe\//]
]

// What of the second is built: a village, a trial chamber.
const BUILT = /^data\/minecraft\/(structure|worldgen\/processor_list)\//

/**
 * How often players meet each block: { place, files }, where `place` is the first of PLACES that names
 * it and `files` how many files of any place do. The name of a feature counts as well: what a
 * `sculk_patch` puts down, only the game's code says. `wild` counts those files that aren't of a building.
 */
export function met (jar) {
  const out = new Map([...blocks.keys()].map(name => [name, { place: PLACES.length, files: 0, wild: 0 }]))
  for (const path of jar.files.keys()) {
    const place = PLACES.findIndex(([, is]) => is.test(path))
    if (place < 0 || path.endsWith('/')) continue
    const bytes = jar.readPath(path)
    const said = path.endsWith('.nbt') ? gunzipSync(bytes).toString('latin1') : bytes.toString('utf8')
    for (const name of new Set([...[...said.matchAll(/minecraft:([a-z0-9_]+)/g)].map(m => m[1]), ...path.includes('/worldgen/') ? wordsOf(path) : []])) {
      const known = out.get(name)
      if (!known) continue
      known.place = Math.min(known.place, place)
      if (PLACES[place][0] !== 'building') known.files++
      if (PLACES[place][0] !== 'building' && !BUILT.test(path)) known.wild++
    }
  }
  return out
}

// Every run of whole words in a file's name.
function wordsOf (path) {
  const words = path.replace(/^.*\/|\.json$/g, '').split('_')
  return words.flatMap((_, i) => words.slice(i).map((_, n) => words.slice(i, i + n + 1).join('_')))
}

// It gets what is left when all others have been served: six poplar trees name it, and all of them are in one forest.
export const LAST = 'shelf_mushroom'

/**
 * Puts the blocks players meet most first: what the ground is made of, what stands on it or lies in it,
 * what is built from recipes, and the rest. Among those of one place, the more files name a block for
 * each state it takes, the earlier it comes: a cluster of crystals that takes twelve states waits for
 * twelve plants that take one. `scarce`, for a game with room for few: what grows and lies in the wild goes before what
 * is only in buildings, which are far between. `needs` says how many states a block takes.
 */
export function inOrder (list, often, scarce = false, needs = b => b.looks.length) {
  const at = new Map(list.map((b, i) => [b.name, i]))
  const last = (a, b) => (a.name === LAST) - (b.name === LAST)
  if (scarce) {
    const rank = b => { const { place, wild, files } = often.get(b.name); return [place === 1 && !wild ? 1.5 : place, -(place === 1 && wild ? wild : files) / b.looks.length] }
    return [...list].sort((a, b) => { const [x, y] = [rank(a), rank(b)]; return last(a, b) || x[0] - y[0] || x[1] - y[1] || at.get(a.name) - at.get(b.name) })
  }
  return [...list].sort((a, b) => {
    const [x, y] = [often.get(a.name), often.get(b.name)]
    return last(a, b) || x.place - y.place || (y.files + 1) / needs(b) - (x.files + 1) / needs(a) || at.get(a.name) - at.get(b.name)
  })
}

export const placeName = place => PLACES[place]?.[0] ?? 'nowhere'
