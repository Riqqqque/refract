// How each block acts in an older client's hands: what the player bumps into, what they aim at, and what breaks at one click.
//
// All of it from tables in the repository, so it needs neither Minecraft nor a built Refract: the shapes of every version's
// blocks (`tools/blocks/shapes.mjs`), what each block state goes as, and what the pack shows it as.
import fs from 'node:fs'
import path from 'node:path'
import { blocks, states } from '../../../tools/textures/data.js'
import { below } from '../../../tools/textures/mappings.js'
import { shownOn } from '../../../tools/textures/shown.js'
import { DERIVED, outside } from '../../../tools/blocks/table.mjs'
import { shapesOf } from '../../../tools/blocks/shapes.mjs'
import { repoRoot } from './paths.js'

/** What can differ, in the order the page has it. */
export const ACTS = ['touch', 'open', 'closed', 'form', 'outline']

/** The stones with a silverfish in them that some clients get as the plain stone, from the engine (`sent_as`). */
function sentAs (protocol) {
  const text = fs.readFileSync(path.join(repoRoot(), 'engine/textures/alike.calx'), 'utf8')
  const [, first, last] = text.match(/if protocol < (\d+) or protocol > (\d+) \{/)?.map(Number) ?? []
  const stones = [...text.matchAll(/^ {4}\((\d+), (\d+), (\d+)\),/gm)].map(m => m.slice(1).map(Number))
  if (!last || !stones.length) throw new Error('engine/textures/alike.calx is no longer written the way this reads it')
  return protocol < first || protocol > last ? [] : stones.flatMap(([from, to, count]) => Array.from({ length: count }, (_, i) => [from + i, to + i]))
}

const packs = JSON.parse(fs.readFileSync(path.join(repoRoot(), 'tools/textures/made.json'), 'utf8')).packs
/** Whether the pack for `protocol` shows blocks, and not items alone. */
const hasBlocks = protocol => packs.some(p => p.blocks && p.protocols.includes(protocol))

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b) || (!outside(a, b).length && !outside(b, a).length)
const known = new Map()
/** What differs between the server's kind of state and the client's. Few pairs of kinds make up all states. */
function differs (ours, theirs) {
  if (ours === theirs) return []
  if (!known.has(ours)) known.set(ours, new Map())
  const mine = known.get(ours)
  if (!mine.has(theirs)) {
    mine.set(theirs, [
      theirs.touch && !ours.touch && 'touch',
      !same(ours.hit, theirs.hit) && (!theirs.hit.length ? 'open' : !ours.hit.length ? 'closed' : 'form'),
      !same(ours.aim, theirs.aim) && 'outline'
    ].filter(Boolean))
  }
  return mine.get(theirs)
}

/**
 * The blocks that act otherwise on `protocol`, by name, each with what differs in any of its states: `touch` (breaks at one click),
 * `open` (solid, and the client walks in), `closed` (the other way round), `form` (another shape to bump into) and `outline`
 * (another shape to aim at). With the pack, if the version gets one without asking for it.
 */
export function actsOtherwise (protocol, pack = protocol > 47) {
  const [server, theirs, down] = [shapesOf(779), shapesOf(protocol), below(protocol)]
  const shown = pack && hasBlocks(protocol) ? shownOn(protocol) : { looks: [], real: [] }
  const as = new Map([...sentAs(protocol), ...shown.looks, ...shown.real])
  const out = new Map()
  for (const block of blocks.values()) {
    const found = new Set()
    for (const [id, props] of states(block)) {
      if (protocol < 393 && DERIVED({ block, props })) continue
      const kind = theirs[down[as.get(id) ?? id]]
      if (!kind || !server[id]) throw new Error(`Protocol ${protocol} has no shape for ${block.name}`)
      for (const what of differs(server[id], kind)) {
        // Before 1.13 the one state of a wall that isn't left out has no post and no sides, which nobody can build. That a wall
        // has another outline is so on 1.13 too, where every state is compared.
        if (what === 'outline' || protocol >= 393 || !block.name.endsWith('_wall')) found.add(what)
      }
    }
    if (found.size) out.set(block.name, ACTS.filter(a => found.has(a)))
  }
  return out
}
