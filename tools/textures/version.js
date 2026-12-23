// One version's pack: which looks go on what of its own, and the files that give them those looks.
import { chooseBlocks, dressBlocks } from './blocks.js'
import { meta } from './clients.js'
import { COATS, NUMBERED, coated, dressCoats } from './coats.js'
import { dataFile, itemId, items, stateOf } from './data.js'
import { FACTS } from './facts/all.mjs'
import { factsOf } from './facts.js'
import { Files, SINCE, text } from './files.js'
import { dressItems, dressWorn, restsFor } from './items.js'
import { fetchJar } from './jar.js'
import { above, below } from './mappings.js'
import { ASKS } from './match.js'
import { FLAT, dressStones, drawnHere, oldStates, partsBeside } from './old.js'
import { partsOf } from './states.js'

// The first protocol (1.17) whose client learns from the server which tools dig a block.
const TAGGED = 755

/** The first protocol whose models can go by how worn an item is. */
export const WORN = 107

/**
 * [first, count, target, step]: `count` states from `first` go to `target`, `target + step`... Those of two blocks are
 * never in one, by what `blockOf` says of a state: a server's own pack can change the one block and not the other.
 */
export function runs (pairs, blockOf = () => '') {
  const out = []
  for (const [from, to] of pairs) {
    const last = out.at(-1)
    if (last && from === last[0] + last[1] && blockOf(from) === blockOf(last[0])) {
      const step = to - (last[2] + (last[1] - 1) * last[3])
      if ((last[1] === 1 && (step === 0 || step === 1)) || (last[1] > 1 && step === last[3])) {
        last[1]++
        last[3] = step
        continue
      }
    }
    out.push([from, 1, to, 0])
  }
  return out
}

/** The items a client lacks, each with the client's name for its stand-in. */
export function missingItems (protocol, names) {
  const down = below(protocol, 'item')
  const up = above(protocol, 'item')
  return [...items.values()].filter(i => up[down[i.id]] !== i.id).map(i => ({ name: i.name, id: i.id, base: names.get(down[i.id]) }))
}

/** The items by the IDs the mappings have: before 1.13 those are the ID times 16, plus the variant. */
const nameOf = (list, protocol) => {
  const names = new Map(list.map(i => [i.id, i.name]))
  return { get: id => names.get(protocol < 393 ? id >> 4 : id) }
}

// Before 1.13 there is one spawn egg, and its data says of which mob. The mappings only have the egg, so these are the
// mobs the games up to 1.12.2 have one for, by the first protocol that has them.
const EGGS = [
  [107, 'creeper skeleton spider zombie slime ghast zombified_piglin enderman cave_spider silverfish blaze magma_cube bat witch endermite guardian shulker pig sheep cow chicken squid wolf mooshroom ocelot horse rabbit villager'],
  [210, 'polar_bear'],
  [315, 'elder_guardian wither_skeleton stray husk zombie_villager skeleton_horse zombie_horse donkey mule evoker vex vindicator llama'],
  [335, 'parrot']
].flatMap(([since, mobs]) => mobs.split(' ').map(mob => [`${mob}_spawn_egg`, since]))

/** The items a client from 1.9 to 1.13.2 lacks, each with its stand-in as an item of 26.4: [{ name, id, base }]. */
export function lackedWorn (protocol) {
  const [down, up] = [below(protocol, 'item'), above(protocol, 'item')]
  const all = [...items.values()]
  const own = new Set(EGGS.filter(([, since]) => protocol >= since).map(([egg]) => egg))
  return missingItems(protocol, new Map()).filter(i => !own.has(i.name)).map(i => ({ ...i, base: all[up[down[i.id]]].name }))
}

/** Everything about the pack for one line of clients.js. `world` is what is known of the newest version. */
export async function make (entry, world, minecraftData) {
  const newest = world.jar
  const { version, protocols, format } = entry
  const protocol = protocols.at(-1)
  const client = await fetchJar(version)
  const files = new Files(newest, client, protocol)
  files.put('pack.mcmeta', text(meta(format)))
  const flat = protocol < FLAT
  const list = entry.blocks && !flat && dataFile(minecraftData, version, 'blocks')
  const up = above(protocol)
  const chosen = entry.blocks && chooseBlocks({
    ...world,
    newest: world,
    client: { jar: client, facts: !flat && factsOf(FACTS, version, client, protocol >= TAGGED ? world.facts : null) },
    list,
    old: flat && oldStates(FACTS, version, { up, next: await flattened(minecraftData) }),
    protocol,
    down: below(protocol),
    up
  })
  // What the client draws for a state of the newest game that goes as its stand-in.
  const drawn = id => {
    const state = chosen.states[below(protocol)[id]]
    if (flat) return partsBeside(client, state, id)
    const file = `blockstates/${state.block}.json`
    return client.has(file) ? partsOf(client.json(file), state.props) : null
  }
  // What the newest game draws the sign with that such a state goes as, if it goes as one.
  const sign = id => {
    const [name, props] = stateOf(up[below(protocol)[id]])
    return /_sign$/.test(name) ? partsOf(newest.json(`blockstates/${name}.json`), props) : null
  }
  const wearing = protocol < NUMBERED
  if (flat && chosen) chosen.left = chosen.left.map(one => ({ ...one, block: drawnHere(one.block) }))
  const coats = protocol >= COATS && chosen ? coated({ newest, client, left: chosen.left.filter(one => one.why !== 'same'), under: drawn, sign, whole: wearing }).coats : []
  let laid = coats.length && !wearing ? dressCoats(files, coats) : null
  let looks = []
  let lacks = 0
  let bases = []
  const down = below(protocol, 'item')
  if (protocol >= WORN) {
    const list = dataFile(minecraftData, version, 'items')
    const names = nameOf(list, protocol)
    const missing = wearing ? lackedWorn(protocol) : missingItems(protocol, names)
    lacks = missing.length
    const named = name => names.get(down[itemId(name)])
    if (!wearing) looks = dressItems(files, missing, named, laid?.numbers)
    else {
      const lasts = new Map(list.map(i => [i.name, i.maxDurability ?? 0]))
      const uses = name => lasts.get(named(name))
      ;({ looks, bases } = dressWorn(files, missing, named, uses, items))
      if (coats.length) {
        laid = dressCoats(files, coats, { named, uses, bases })
        bases = laid.bases
      }
    }
  }
  if (chosen) dressBlocks(files, chosen.shown)
  // Among those told apart by their wear these have no number: they go as another item, and that is all.
  const stones = chosen && flat ? dressStones(files, chosen.shown, new Set(looks.map(i => i.name))) : []
  looks.push(...stones.map(({ name, as }) => ({ id: itemId(name), name, as, look: 0, uses: 0 })))
  if (!looks.length && !chosen?.shown.length) return null
  if (protocol < SINCE.sky) files.clearSky()
  // On 1.8 an item gets no look of its own, only its block's, and up to 1.13.2 only some do. What an older one of
  // these games lacks besides, such as 1.11's iron nugget, stays its stand-in there. All that stack go as the same sword
  // whatever their stand-in is, which on 1.11 is a gold nugget for a copper one.
  const dressed = new Set(looks.map(i => i.id))
  const worn = p => lackedWorn(p).filter(i => dressed.has(i.id)).map(i => [i.id, restsFor(i, items) ?? (items.get(i.name).stackSize > 1 || i.base)])
  const table = (p, registry) => registry === 'block_state' || !wearing ? below(p, registry) : worn(p)
  for (const registry of [...(protocol < WORN ? [] : ['item']), ...(chosen ? ['block_state'] : [])]) {
    const own = table(protocol, registry).join()
    const other = protocols.find(p => table(p, registry).join() !== own)
    if (other) throw new Error(`${other} and ${protocol} can't share a pack: their tables of ${registry}s differ`)
  }
  const pairs = chosen?.pairs ?? []
  return {
    version,
    protocols,
    client,
    files: files.files,
    items: looks.sort((a, b) => a.id - b.id),
    bases: bases.map(({ models, ...base }) => base),
    lacks,
    // The client's own stones, which go as others to make room and so are in `items` too.
    swaps: stones.length / 2,
    list,
    chosen,
    coats: laid && { all: coats, items: laid.items, patterns: laid.patterns, blocks: laid.blocks, worn: laid.worn, models: laid.models.length },
    states: runs(pairs, id => stateOf(id)[0]),
    turns: chosen && protocol < ASKS ? turning(chosen, pairs, below(protocol)) : []
  }
}

// What the first game without numbers and damages knows of its blocks, for the games before it.
let after
async function flattened (minecraftData) {
  after ??= { facts: factsOf(FACTS, '1.13.2', await fetchJar('1.13.2')), list: dataFile(minecraftData, '1.13.2', 'blocks'), down: below(404) }
  return after
}

// The states, as [first, count], that a client without the server's word on each dig changes by itself
// when a block beside them changes: those it gets as a block that turns and lends a state here.
function turning ({ shown, states }, pairs, down) {
  const kinds = new Set(shown.flatMap(s => s.looks).filter(l => l.carrier.turns).map(l => l.carrier.block))
  const to = new Map(pairs)
  const out = []
  for (let id = 0; id < down.length; id++) {
    if (!kinds.has(states[down[to.get(id) ?? id]]?.block)) continue
    const last = out.at(-1)
    if (last && last[0] + last[1] === id) last[1]++
    else out.push([id, 1])
  }
  return out
}
