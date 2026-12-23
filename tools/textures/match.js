// Chooses which carrier shows which look, for one version.
//
// What a look must have is asked first: it fits the carrier's way of being drawn, and nothing the
// player bumps into, swims in, slides on or sees by gets worse than it is with the stand-in the block
// has today. Of the carriers that pass, the one that costs least is taken: digging time and sound,
// then what a click does, then what is aimed at. Blocks come in the order of wanted.js, and one that
// can't have all of its looks gets none.
import { apart, atRest, besideMiddle, missed } from './facts.js'
import { fewer } from './fewer.js'
import { FLAT } from './old.js'
import { reach } from './states.js'
import { tintOf } from './tint.js'
import { LAST } from './wanted.js'

/** Why a block has no look, as the report counts them. */
export const WHY = {
  same: 'looks right as it is',
  code: 'drawn by the game\'s code, not by a model',
  nothing: 'nothing to see',
  unread: 'its model has a form the game can\'t read',
  shape: 'no spare state of its shape',
  clear: 'no spare state that lets light through',
  light: 'it gives light, and no spare state does',
  quick: 'the spare states of its shape break at a touch',
  room: 'the spare states of its shape are taken'
}

const DRAWS = { solid: 0, cutout: 1, translucent: 2, tripwire: 2, undefined: 2 }

/** The most of what is behind it a carrier can show, as `veil` of states.js counts it. */
export const draws = carrier => about(carrier.block, carrier.facts).draws

// How fast a tool digs: of stone, of iron, and a good one of diamond with a spell on it.
const SPEEDS = [4, 6, 18]

// The first protocol whose client asks the server about each dig and puts back what it wasn't granted. A block that
// breaks at a touch comes back until the server is through, which the engine has told it to be on its own time
// (`clicked` in engine/dig_speed.calx). Older clients are shown it again only if that takes long.
export const ASKS = 759

// How many ticks a block may flicker like that, by hand or with a tool that is meant for it, of netherite with every spell
// and with a beacon near as well.
const FLICKERS = 20
const BEST = [35, 49]

// Ticks to dig a state with `tool`, or by hand without one. One that takes less than a tick breaks at a touch.
function ticks (is, facts, tool, speed) {
  return is.hard * (tool && facts.dug.includes(tool) ? 30 / speed : facts.tool ? 100 : 30)
}

const digging = (...args) => Math.max(ticks(...args), 1)

// What a wrong digging time costs. The engine gives the client the server's speed (engine/dig_speed.calx), but only once
// the dig has begun, so the right time is still the best. Too fast is worse than too slow: from under 0.7 of the time on
// the block comes back if the help is late, and one that breaks at a touch sends no finish. 'slow' for one that takes over
// three seconds by itself, and four times as long as it should, with every tool, unless `slowly`.
function pace (real, facts, is, by, protocol, slowly) {
  if (real.hard < 0 || is.hard < 0) return real.hard === is.hard ? 0 : 3
  const tool = facts.dug[0]
  if (protocol >= ASKS && real.hard > 0) {
    if ([...facts.dug, null].some(t => [...SPEEDS, ...BEST].some(speed => ticks(is, by, t, speed) <= 1 && ticks(real, facts, t, speed) > FLICKERS))) return 'quick'
  }
  // By hand as well what is dug by hand.
  let slow = true
  const each = [...tool ? SPEEDS : [], ...facts.tool ? [] : [0]].map(speed => {
    const [wanted, given] = [digging(real, facts, speed && tool, speed), digging(is, by, speed && tool, speed)]
    const ratio = given / wanted
    slow &&= ratio > 4 && given > 60
    return ratio >= 0.7 ? Math.abs(Math.log2(ratio)) : 0.7 - Math.log2(ratio) + (given === 1 ? 1 : 0)
  })
  return slow && !slowly ? 'slow' : each.reduce((a, b) => a + b) / each.length
}

const volume = ([missing, extra]) => missing * 4 + extra

// The first protocol for which a block may be given more room than there is by itself: older ones have so little that what
// goes where is a matter of its own.
export const OWN = 477

// Whether a player on the ground beside it hardly notices going up on it.
const low = boxes => boxes.every(b => b[1] === 0 && b[4] <= 2)

// The first protocol whose client leaves out the dots of a hole where it draws what is see-through. Older ones
// draw nothing there, but nothing behind it either: of two crossed planes half of one is gone.
const LEAVES_OUT = 755

/**
 * How `look` goes on `carrier`: 'whole', as its model is; 'pieces', cut along the holes in its pictures; or the
 * reason (a key of WHY) why it can't.
 */
export function way (look, carrier, protocol) {
  const { is, only } = carrier
  const { shape, veil, still, covers } = look.shape
  if (is.solid && !look.opaque) return shape === 'cube' ? 'clear' : 'shape'
  const can = draws(carrier)
  const cut = veil === 1 && (can === 0 || (can === 2 && protocol < LEAVES_OUT))
  if (cut ? !still : veil > can) return 'clear'
  // A block next to it isn't drawn on the side the carrier covers. If the look leaves that open, one sees
  // through the world there.
  if (is.hides && !is.solid && !only && SIDES.some(side => hidden(is.outline, side) & ~covers[side])) return 'shape'
  return cut ? 'pieces' : 'whole'
}

const SIDES = ['down', 'up', 'north', 'south', 'west', 'east']
const LINE = Array.from({ length: 16 }, (_, i) => 1n << BigInt(i))
const ACROSS = LINE.reduce((a, b) => a | b)
const DOWN = LINE.reduce((a, _, i) => a | 1n << BigInt(i * 16), 0n)
const EDGES = [ACROSS, ACROSS << 240n, DOWN, DOWN << 15n]

// What of a neighbor's side a carrier hides, as `reach` counts it. The game leaves a side out if all of it is
// covered. Those of blocks, slabs, stairs and snow go from edge to edge, so a carrier that has none of the edges
// to itself, such as a cactus, hides nothing that shows.
const sides = new Map()
function hidden (outline, side) {
  if (!sides.has(outline)) {
    const boxes = outline.map(b => [b.slice(0, 3), b.slice(3)])
    sides.set(outline, Object.fromEntries(SIDES.map(s => {
      const all = reach(boxes, s)
      return [s, EDGES.some(e => (all & e) === e) ? all : 0n]
    })))
  }
  return sides.get(outline)[side]
}

/** How often a click on a look may go past its carrier. */
export const PAST = 0.5
// A button is there to be clicked, and the wall beside it opens no door.
export const PRESSED = 0.15
// The same for a click right on the middle of the look, from 1.14 on.
const MIDDLE = 0.45

// Why `look` can't go on `carrier` by the space the two take, or nothing. It is the same for all carriers of one likeness.
const likeness = c => [c.is.key, draws(c), !!c.only, about(c.block, c.facts).type === 'FireBlock'].join()
function unlike (block, look, carrier, now, protocol) {
  const how = way(look, carrier, protocol)
  if (how !== 'whole' && how !== 'pieces') return how
  const [real, is] = [look.is, carrier.is]
  // Where the server has something and the client nothing, a step ends with a jerk back. Not on what is as low as a carpet:
  // the server is told that the player walks on top of it (engine/steps/s777_778/obstacles.calx).
  const [bump, before] = [apart(real.collision, is.collision), apart(real.collision, now.is.collision)]
  if ((bump[0] > before[0] + 1e-6 && !(protocol >= OWN && low(real.collision))) || bump[1] > Math.max(before[1], 0.05) + 1e-6) return 'shape'
  // A player clicks what they see. What goes past the carrier hits the block behind it, and digs that. How the stand-in
  // does is no excuse, because that one looks like what it is. But for fire: up to 1.15.2 no game aims at one.
  const past = missed(atRest(real), atRest(is))
  const fire = about(carrier.block, carrier.facts).type === 'FireBlock'
  if (past > (about(block.name, block.facts).type === 'ButtonBlock' ? PRESSED : PAST) && !fire) return 'shape'
  if (protocol >= OWN && !fire && besideMiddle(atRest(real), atRest(is)) > MIDDLE) return 'shape'
}

/**
 * What it costs to show `look` of `block` on `carrier`, or the reason (a key of WHY) why it can't be.
 * `now` is the state the version shows for it today, as an entry of `carriers().states`, and `protocol`
 * the version's. `slowly`: also one that is far too slow to dig by itself, which is 'slow' otherwise.
 */
export function cost (block, look, carrier, now, protocol, slowly = false) {
  const { is, facts } = carrier
  const real = look.is
  const [mine, its] = [about(block.name, block.facts), about(carrier.block, facts)]
  const no = unlike(block, look, carrier, now, protocol)
  if (no) return no
  if (carrier.only && !(mine.type === its.type && Object.entries(carrier.props).every(([k, v]) => carrier.free?.includes(k) || (look.props[k] ?? v) === v))) return 'shape'
  if (carrier.wet !== look.wet && carrier.wet !== now.wet) return 'shape'
  // What the biome colors can't go on what is colored by something else.
  const tint = look.shape.tinted ? mine.tint : null
  if (tint && tint !== its.tint && (its.tint || tint === 'own')) return 'shape'
  if (mine.climbs !== its.climbs) return 'shape'
  if (facts.friction !== block.facts.friction && now.facts.friction === block.facts.friction) return 'shape'
  // Redstone ore that is lit gives 9, and nobody lights a room with it.
  if (real.light > 9 && Math.abs(real.light - is.light) > Math.abs(real.light - now.is.light)) return 'light'

  let sum = 0
  const digs = pace(real, block.facts, is, facts, protocol, slowly)
  if (typeof digs === 'string') return digs
  sum += digs
  if (facts.sound !== block.facts.sound) sum += mine.sound === its.sound ? 0.2 : 1
  if (carrier.clicks && !mine.clicked) sum += 1.5
  if (carrier.by === 'two slabs') sum += 0.25
  if (carrier.turns) sum += 0.1
  if (is.moved) sum += real.moved ? 0 : 3
  sum += 4 * Math.min(1, missed(atRest(real), atRest(is)) + apart(real.outline, is.outline)[1]) + 8 * volume(apart(real.collision, is.collision))
  // One color in every biome.
  if (tint && !its.tint) sum += 0.5
  sum += Math.abs(real.light - is.light) / 15
  // More to draw than a model has.
  if (way(look, carrier, protocol) === 'pieces') sum += 0.3
  // Leaves and the like are few, and the only ones for what light gets through.
  if (!is.solid && look.opaque) sum += 2.5
  return sum > MOST ? 'shape' : sum
}

// From here on what a player feels and aims at has little to do with what they see.
const MOST = 14
// How much worse a carrier may be that a block moves to, to make room for another.
const WORSE = 2
// The games before 1.13 have so little to lend that two things wait there until everything else has had its turn: what has
// a stand-in of its own kind, as a jungle button is a button already and a cornflower a flower, and what fits badly.
const BADLY = 9
const kindred = (block, now) => block.looks.every(l => {
  const { is, facts } = now(l)
  return !is.solid && facts.class.replace(/^(Wood|Stone)(?=Button)/, '') === block.facts.class
})

// Sounds that pass for each other, by the names of their kinds.
const SOUNDS = [
  /wood|stem|sign|shelf|ladder|scaffold|creaking/,
  /stone|slate|tuff|basalt|brick|ore|copper|iron|metal|chain|anvil|calcite|sulfur|cinnabar|netherr|netherite|debris|bone|amethyst|coral|soulshale|vault|spawner|core/,
  /glass|ice$|ice_crystal|icicle|froglight|shroomlight|lantern/,
  /gravel|sand|mud|soul_soil|dirt|snow|sculk|nylium/,
  /wool|bed|slime|honey|sponge|ghast/
]

const abouts = new WeakMap()
function about (name, facts) {
  if (!abouts.has(facts)) {
    abouts.set(facts, {
      draws: /Leaves/.test(facts.class) ? 1 : DRAWS[facts.layer],
      type: facts.class.replace(/^(WeatheringCopper|Soul(?=Fire))/, ''),
      tint: tintOf(name, facts),
      climbs: /Ladder|Vine|Scaffolding/.test(facts.class),
      clicked: ['use', 'useWithoutItem', 'useItemOn'].some(k => k in facts.does),
      sound: SOUNDS.findIndex(s => s.test(facts.sound))
    })
  }
  return abouts.get(facts)
}

// Carriers that cost the same, and those of one block, which a block's looks are better all from.
// Each kind has a number, since it is asked for millions of times.
const numbers = new Map()
const kindsKnown = new WeakMap()
const kindOf = c => {
  const known = kindsKnown.get(c)
  if (known !== undefined) return known
  const name = [c.block, c.by, c.is.key, c.wet, c.only && JSON.stringify(c.props)].join()
  if (!numbers.has(name)) numbers.set(name, numbers.size)
  kindsKnown.set(c, numbers.get(name))
  return numbers.get(name)
}
const familyOf = c => [c.block, c.by].join()

/**
 * { shown: [{ block, looks: [{ look, carrier, cost }], cost }], left: [{ block, why }], doubles: [{ look, carrier }], free }
 * for `blocks` in their order. `now(look)` is the state the version shows for a look today.
 */
export function match (blocks, spare, now, protocol) {
  // Kind of carrier => those of it nothing is on yet.
  const free = new Map()
  for (const c of spare) {
    const kind = kindOf(c)
    if (!free.has(kind)) free.set(kind, [])
    free.get(kind).push(c)
  }
  // Those kinds by likeness, so that what a look can't go on is asked once for all that are alike.
  const kinds = new Map()
  let at = 0
  for (const [kind, [one]] of free) {
    const alike = likeness(one)
    if (!kinds.has(alike)) kinds.set(alike, [])
    kinds.get(alike).push({ kind, one, at: at++ })
  }
  const shared = new Map()
  const [shown, left, later] = [[], [], []]
  // The kinds of carrier a look can go on, the best first, what each costs, and what the others lack. That is asked again and
  // again while others make room.
  const asked = [new Map(), new Map()]
  const offers = (block, look, slowly) => {
    const before = asked[slowly ? 1 : 0].get(look)
    if (before) return before
    const [state, fits, said] = [now(look), [], new Set()]
    for (const all of kinds.values()) {
      const no = unlike(block, look, all[0].one, state, protocol)
      if (no) {
        said.add(no)
        continue
      }
      for (const { kind, one, at } of all) {
        const sum = cost(block, look, one, state, protocol, slowly)
        if (typeof sum === 'number') fits.push({ kind, one, at, cost: sum })
        else said.add(sum)
      }
    }
    fits.sort((a, b) => a.cost - b.cost || a.at - b.at)
    const made = { said, fits, known: new Map(fits.map(o => [o.kind, o.cost])) }
    asked[slowly ? 1 : 0].set(look, made)
    return made
  }
  const pick = (block, slowly) => choose(block, free, shared, offers, slowly)
  const give = (block, last) => {
    if (!last && block.name === LAST) return later.push({ block })
    // One that can do with fewer looks begins with the fewest.
    const less = protocol >= OWN && !block.why ? fewer(block).at(-1) : null
    let found = block.why ? block : pick(less ?? block, last)
    if (found.why === 'room' && last && protocol >= OWN) found = squeezed(less ?? block) ?? found
    if (found.why) return (last || block.why ? left : later).push({ block, why: found.why })
    if (!last && protocol < FLAT && (found.cost > BADLY || kindred(block, now))) return later.push({ block })
    take(found.looks)
    shown.push({ block, ...found, ...less && { fewer: true } })
  }
  const take = looks => {
    for (const l of looks) {
      const list = free.get(kindOf(l.carrier))
      if (list.includes(l.carrier)) list.splice(list.indexOf(l.carrier), 1)
      const key = sameness(l.look)
      if (!shared.has(key)) shared.set(key, new Set())
      shared.get(key).add(l.carrier)
      l.how = way(l.look, l.carrier, protocol)
    }
  }

  // A block there is no room for: others move to carriers that do for them too.
  const squeezed = block => {
    const moved = []
    for (;;) {
      const found = pick(block, true)
      if (!found.why) return found
      const back = found.lacks && moves(found.lacks)
      if (!back) break
      moved.push(back)
    }
    for (const back of moved.reverse()) back()
    return null
  }

  // What nobody else wants goes to those that began with fewer looks than they have.
  const more = entry => {
    const others = new Set(shown.filter(s => s !== entry).flatMap(s => s.looks.map(l => l.carrier)))
    const before = entry.looks
    for (const { look, carrier } of before) {
      if (others.has(carrier)) continue
      shared.get(sameness(look))?.delete(carrier)
      const list = free.get(kindOf(carrier))
      if (!list.includes(carrier)) list.push(carrier)
    }
    for (const [n, b] of [entry.block, ...fewer(entry.block).slice(0, -1)].entries()) {
      const found = pick(b, true)
      if (found.why) continue
      take(found.looks)
      return Object.assign(entry, found, { fewer: n > 0 })
    }
    take(before)
  }

  // Frees a carrier for the look of `option`, and gives what undoes that, or null if nobody can move.
  const moves = ({ known: its }) => {
    let best = null
    const held = new Map()
    for (const { block, looks } of shown) {
      for (const l of looks) {
        if (!its.has(kindOf(l.carrier))) continue
        if (!held.has(l.carrier)) held.set(l.carrier, [])
        held.get(l.carrier).push({ block, l })
      }
    }
    const open = [...free].filter(([kind, list]) => list.length && !its.has(kind)).map(([, list]) => list[0])
    for (const [carrier, those] of held) {
      for (const to of open) {
        let more = -Infinity
        for (const { block, l } of those) {
          more = Math.max(more, (offers(block, l.look, true).known.get(kindOf(to)) ?? Infinity) - l.cost)
          if (more > WORSE) break
        }
        more += its.get(kindOf(carrier)) / 100
        if (more <= WORSE && (!best || more < best.more)) best = { more, carrier, those, to }
      }
    }
    if (!best) return null
    const { carrier, those, to } = best
    const key = sameness(those[0].l.look)
    const costs = those.map(({ block, l }) => offers(block, l.look, true).known.get(kindOf(to)))
    const before = those.map(({ l }) => ({ ...l }))
    const swap = (from, on) => {
      shared.get(key).delete(from)
      shared.get(key).add(on)
      free.get(kindOf(on)).splice(free.get(kindOf(on)).indexOf(on), 1)
      free.get(kindOf(from)).push(from)
    }
    swap(carrier, to)
    those.forEach(({ l }, i) => Object.assign(l, { carrier: to, cost: costs[i], how: way(l.look, to, protocol) }))
    return () => {
      swap(to, carrier)
      those.forEach(({ l }, i) => Object.assign(l, before[i]))
    }
  }

  // What only a carrier can show that is far too slow to dig by itself waits until the others have had their turn, and on
  // the oldest games what BADLY says.
  for (const block of blocks) give(block, false)
  for (const { block } of later) give(block, true)
  for (const entry of shown.filter(s => s.fewer)) more(entry)
  return { shown, left, doubles: left.flatMap(({ block }) => doubled(block, shared, now, protocol)), free: [...free.values()].flat() }
}

// Two slabs on each other are drawn as the whole block of their material. Slabs have no carriers of their own, but where the
// whole block has one, two of them go on it. That takes nothing from anyone, and a single slab stays the stand-in it is.
function doubled (block, shared, now, protocol) {
  if (block.facts.class !== 'SlabBlock' && !/CopperSlab/.test(block.facts.class)) return []
  return block.looks.filter(l => l.props.type === 'double' && !l.wet).flatMap(look => {
    const fits = [...shared.get(sameness(look)) ?? []].map(carrier => ({ look, carrier, cost: cost(block, look, carrier, now(look), protocol, true) }))
    return fits.filter(f => typeof f.cost === 'number').sort((a, b) => a.cost - b.cost).slice(0, 1)
  })
}

// Two blocks may share a carrier when it shows both of them right: copper with wax and without.
const sameness = look => look.drawn

function choose (block, free, shared, offers, slowly) {
  const options = block.looks.map(look => {
    const { said, fits, known } = offers(block, look, slowly)
    const both = [...shared.get(sameness(look)) ?? []].filter(c => known.has(kindOf(c)))
    return { look, said, known, fits: fits.filter(o => free.get(o.kind).length), both }
  })
  const none = options.filter(o => !o.fits.length && !o.both.length)
  const bare = none.find(o => !o.known.size) ?? none[0]
  if (bare) return bare.known.size ? { why: 'room', lacks: bare } : { why: ['light', 'quick', 'clear', 'shape'].find(w => bare.said.has(w)) }
  // One kind of block for all of them if there is one, so that every side of a log digs alike.
  const families = new Set(options.flatMap(o => [...o.fits.map(f => f.one), ...o.both]).map(familyOf))
  let [best, lacks] = [null, null]
  for (const family of [...families, null]) {
    const found = assign(options, free, family, block.fewer)
    if (found.lacks) { lacks = found.lacks; continue }
    // How the block mostly stands, a log upright, counts as much as all its other looks.
    const weight = x => x.look.usual ? Math.max(1, found.length - 1) : 1
    const sum = found.reduce((n, x) => n + x.cost * weight(x), 0) / found.reduce((n, x) => n + weight(x), 0) + (family === null ? 0.2 : 0)
    if (!best || sum < best.cost - 1e-9) best = { looks: found, cost: sum }
  }
  return best ?? { why: 'room', lacks }
}

// Gives each look the cheapest carrier that is left, of one family or of any: the look with the fewest to
// choose from first. Looks that are drawn alike may take the same. `{ lacks }`: the look there is none for.
// `sparing`: they take the same where they can, even if another did better.
function assign (options, free, family, sparing) {
  const may = o => family === null || familyOf(o) === family
  const lists = options.map((o, i) => ({ ...o, i, fits: o.fits.filter(f => may(f.one)), both: o.both.filter(may) }))
  const choice = new Map(lists.map(l => [l, l.both.length + l.fits.reduce((n, f) => n + free.get(f.kind).length, 0)]))
  const used = new Map()
  const own = new Map()
  const out = []
  for (const l of [...lists].sort((a, b) => choice.get(a) - choice.get(b) || a.i - b.i)) {
    const key = sameness(l.look)
    const same = [...l.both, ...own.get(key) ?? []].filter(c => l.known.has(kindOf(c))).map(c => [l.known.get(kindOf(c)), c]).sort((a, b) => a[0] - b[0])[0]
    const next = l.fits.find(f => (used.get(f.kind) ?? 0) < free.get(f.kind).length)
    if (!same && !next) return { lacks: l }
    let carrier = same?.[1]
    if (!same || (!sparing && next && next.cost < same[0])) {
      const n = used.get(next.kind) ?? 0
      carrier = free.get(next.kind)[n]
      used.set(next.kind, n + 1)
      own.set(key, [...own.get(key) ?? [], carrier])
    }
    out[l.i] = { look: l.look, carrier, cost: l.known.get(kindOf(carrier)) }
  }
  return out
}

// Blocks the game draws more of than their models: what is written on a sign or lies on a shelf.
const BY_CODE = /Sign|Shelf$|Skull|Head|Chest|Banner|Pot$|Statue|DecoratedPot|EndPortal|EndGateway/

/** Says of each block of wanted.js what the choice goes by, and why it can't have a look if it can't. */
export function prepare (block) {
  for (const look of block.looks) look.opaque = look.shape.wrapped
  const bare = block.looks.filter(l => l.shape.shape === 'none')
  if (bare.length === block.looks.length) block.why = bare.some(l => l.is.outline.length && l.parts.length) ? 'code' : 'nothing'
  if (BY_CODE.test(block.facts.class.replace(/Block$/, '')) && !/^(Bookshelf|ChiseledBookShelf|FlowerPot)/.test(block.facts.class)) block.why = 'code'
  return block
}
