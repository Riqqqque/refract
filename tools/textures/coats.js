// Blocks no state is left for that a client still gets to see as themselves: the client has the usual stand-in, which it bumps into,
// aims at and digs, and Refract lays a *coat* over it, items on display that draw the newer block (engine/steps/s777_778/coats.calx).
//
// A coat only hides a stand-in it covers whole: one stair another, a wall a wall. And it is as bright as the place it is in, which is
// dark in a whole block. So this is for what has the form of its stand-in and lets light by. A side that fills one of the block's, such as the
// lower one of stairs, keeps the light from getting through. The game draws it as bright as the block beside it, so it is a model of its own that is
// shown from there: a ceiling of slabs would else be as bright from below as the roof is from above.
import { itemId } from './data.js'
import { bare, lastOf, resolve, shaped, text, turnedBy } from './files.js'
import { DEFINED, NAMED } from './items.js'
import { PLACES, UV, alphaOf, facing, leaning, lock, locks, partsOf, texture, turned } from './states.js'

/** The first protocol with items on display. */
export const COATS = 762

/** The number of a coat's model, in `custom_model_data`, is this plus its place among those of its pack. */
export const COAT_NUMBERS = 14100000

// The items a coat goes as. The game looks through all the numbers of an item for each it draws, so they are shared out. All are whole blocks
// without holes, which the game draws without looking for what shines through.
const ITEMS = ['stone', 'granite', 'polished_granite', 'diorite', 'polished_diorite', 'andesite', 'polished_andesite', 'cobblestone', 'bedrock', 'bricks', 'mossy_cobblestone', 'obsidian', 'netherrack', 'clay', 'end_stone', 'nether_bricks']

// How much larger a coat is than what lies under it, on each side, in thousandths of a sixteenth of a block. That is enough for the game to tell which is
// in front where the player can reach, and so little that the frame around the block and the cracks in it still show. Farther off the engine moves
// the whole coat toward the player.
const GROW = 3

// How far a dot of the stand-in may be from one of the coat and still lie under it, in sixteenths of a block. A dot is one wide.
const NEAR = 0.75
const HAIR = 0.01

const first = p => [p].flat()[0]

/**
 * What a player sees of `parts`, with the models of `jar` and the pictures of `pictures`: the middle of each dot that shows, as { at, side, lean, dot }, and
 * the boxes nothing is seen through, as [from, to]. `side` is where it faces, `lean` how its element is turned, and `dot` which of what picture it is.
 */
function seen (jar, parts, pictures = jar) {
  const spots = []
  const boxes = []
  for (const { model, x = 0, y = 0, uvlock } of parts.map(first)) {
    const { elements = [], textures } = resolve(jar, model)
    const turn = { x, y }
    for (const e of elements) {
      let whole = !e.rotation?.angle
      const lean = JSON.stringify(leaning(e.rotation?.angle ? e.rotation : undefined, turn) ?? 0)
      for (const [side, face] of Object.entries(e.faces)) {
        const name = texture(textures, face.texture)
        const picture = alphaOf(pictures, name)
        if (!picture) return null
        const { width, height, at } = picture
        const uv = face.uv ?? UV[side](e)
        const size = width / 16
        const { on, back } = uvlock ? lock(side, turn) : { on: p => p, back: p => p }
        const ends = [on([uv[0], uv[1]]), on([uv[2], uv[3]])]
        const [u, v] = [0, 1].map(i => [Math.min, Math.max].map(end => Math.round(end(ends[0][i], ends[1][i]) * size * 1e6) / 1e6))
        const to = facing(side, turn)
        for (let r = Math.floor(v[0]); r < Math.min(Math.ceil(v[1]), height); r++) {
          for (let c = Math.floor(u[0]); c < Math.ceil(u[1]); c++) {
            if (at[r * width + c] < 128) { whole = false; continue }
            const middle = back([[c, u], [r, v]].map(([n, [low, high]]) => (Math.max(n, low) + Math.min(n + 1, high)) / 2 / size))
            const [s, t] = middle.map((n, i) => (n - uv[i]) / (uv[i + 2] - uv[i]))
            const [a, b] = [[s, t], [1 - t, s], [1 - s, 1 - t], [t, 1 - s]][(face.rotation ?? 0) / 90]
            spots.push({ at: turned(PLACES[side](e, a, b), turn), side: to, lean, dot: `${name} ${c} ${r}` })
          }
        }
      }
      if (whole) {
        const ends = [turned(e.from, turn), turned(e.to, turn)]
        boxes.push([Math.min, Math.max].map(end => [0, 1, 2].map(i => end(ends[0][i], ends[1][i]))))
      }
    }
  }
  return { spots, boxes }
}

const known = new WeakMap()
function seenOnce (jar, parts) {
  if (!known.has(jar)) known.set(jar, new Map())
  const all = known.get(jar)
  const key = JSON.stringify(parts)
  if (!all.has(key)) all.set(key, seen(jar, parts))
  return all.get(key)
}

/** Whether `coat` leaves nothing to be seen of `under`, which lies in the same place. Both are what `seen` gives. */
function covers (coat, under) {
  const near = new Map()
  for (const { at, side, lean } of coat.spots) {
    const key = `${side} ${lean} ${at.map(Math.floor)}`
    if (!near.has(key)) near.set(key, [])
    near.get(key).push(at)
  }
  const beside = [-1, 0, 1]
  return under.spots.every(({ at, side, lean }) => {
    if (coat.boxes.some(([from, to]) => at.every((n, i) => n > from[i] - HAIR && n < to[i] + HAIR))) return true
    const [x, y, z] = at.map(Math.floor)
    return beside.some(i => beside.some(j => beside.some(k => near.get(`${side} ${lean} ${[x + i, y + j, z + k]}`)?.some(p => p.every((n, a) => Math.abs(n - at[a]) < NEAR)))))
  })
}

// Whether the client can read the elements of a model, as blocks.js has it for looks: turned around one axis.
const plain = (jar, parts) => parts.every(p => (resolve(jar, first(p).model).elements ?? []).every(({ rotation: r }) => !r || r.axis))

/**
 * Which of the blocks `left` a coat can show, as [{ block, bare }], and why the others can't. `under` gives the stand-in of a state as an entry of
 * `carriers().states`. `bare` are the looks that go without one: two slabs on each other, which are a whole block.
 */
export function coated ({ newest, client, left, under: standIn }) {
  const now = id => {
    const { block, props } = standIn(id)
    const file = `blockstates/${block}.json`
    return client.has(file) ? partsOf(client.json(file), props) : null
  }
  const out = []
  const not = []
  for (const { block } of left) {
    const bare = []
    let why = null
    for (const look of block.looks) {
      if (!look.parts.length) continue
      if (look.shape.shape === 'cube' || look.shape.shape === 'clear cube') { bare.push(look); continue }
      if (look.shape.tinted) { why = 'color'; break }
      if (!plain(newest, look.parts)) { why = 'unread'; break }
      const coat = seenOnce(newest, look.parts)
      const below = [...new Set(look.states.map(id => JSON.stringify(now(id))))].map(s => JSON.parse(s)).map(parts => parts && seenOnce(client, parts))
      if (!coat || below.some(b => !b?.spots.length)) { why = 'code'; break }
      if (!below.every(b => covers(coat, b))) { why = 'shows'; break }
    }
    if (!why && bare.length === block.looks.length) why = 'cube'
    if (why) not.push({ block, why })
    else out.push({ block, bare })
  }
  return { coats: out, not }
}

const BLOCK = { from: [0, 0, 0], to: [16, 16, 16] }
const FACES = { down: [1, 0], up: [1, 16], north: [2, 0], south: [2, 16], west: [0, 0], east: [0, 16] }
const quarter = (n, a, b) => [[a, b], [1 - b, a], [1 - a, 1 - b], [b, 1 - a]][n]

// The sides of its block that `part` fills with the whole of one picture: { side: [picture, quarters it is turned] }.
function lids (newest, part) {
  const out = {}
  const spots = Map.groupBy(seenOnce(newest, [part]).spots, s => s.side)
  for (const [side, [axis, edge]] of Object.entries(FACES)) {
    const there = (spots.get(side) ?? []).filter(s => s.at[axis] === edge && s.lean === '0').map(s => ({ at: s.at, dot: s.dot.split(' ') }))
    const [name] = there[0]?.dot ?? []
    if (there.length !== 256 || there.some(s => s.dot[0] !== name)) continue
    const turn = [0, 1, 2, 3].find(n => there.every(({ at, dot: [, c, r] }) => PLACES[side](BLOCK, ...quarter(n, (Number(c) + 0.5) / 16, (Number(r) + 0.5) / 16)).every((p, i) => Math.abs(p - at[i]) < 0.01)))
    if (turn !== undefined) out[side] = [name, turn]
  }
  return out
}

// The models that draw one part of a coat, as [name in the pack, the side it is shown from or 0]: those of `lids`, and what is left.
function dressed (files, part) {
  const out = []
  const { newest } = files
  const own = lids(newest, part)
  for (const [side, [picture, turn]] of Object.entries(own)) {
    const shape = `coat/${side}${turn ? turn * 90 : ''}`
    const g = GROW / 1000
    files.put(`assets/refract/models/${shape}.json`, text({ textures: { particle: '#all' }, elements: [{ from: BLOCK.from.map(n => n - g), to: BLOCK.to.map(n => n + g), faces: { [side]: { uv: [0, 0, 16, 16], texture: '#all', ...(turn && { rotation: turn * 90 }) } } }] }))
    files.texture(picture)
    const name = `coat/${side}${turn ? turn * 90 : ''}/${bare(picture).replace(/^block\//, '')}`
    files.put(`assets/refract/models/${name}.json`, text({ parent: `refract:${shape}`, textures: { all: picture } }))
    out.push([`refract:${name}`, SIDES.indexOf(side) + 1])
  }
  const without = SIDES.reduce((all, side, i) => all | (own[side] ? 1 << i : 0), 0)
  if (seenOnce(newest, [part]).spots.length > 256 * out.length) out.push([rest(files, part, without), 0])
  return out
}

// The shape, turned and a little larger, once for all blocks that have it, and the pictures of this one.
function rest (files, { model, x = 0, y = 0, uvlock }, without) {
  const { newest } = files
  const file = shaped(newest, model)
  const locked = uvlock && (x || y)
  const mark = `${x ? `_x${x}` : ''}${y ? `_y${y}` : ''}${locked ? '_l' : ''}${without ? `_${without}` : ''}`
  const turn = locked ? locks({ x, y }) : {}
  const how = SIDES.reduce((all, side, i) => all + ((turn[side] ?? 0) << i * 2), 0)
  const shape = `coat/${bare(file).replace(/^models\/|\.json$/g, '').replace('/', '_')}${mark}`
  files.put(`assets/refract/models/${shape}.json`, turnedBy(file, how, x, y, GROW, without))
  const { elements, textures } = resolve(newest, model)
  const keys = [...new Set(elements.flatMap(e => Object.values(e.faces).map(f => f.texture.slice(1))))]
  const pictures = Object.fromEntries(keys.map(key => [key, textures[lastOf(textures, key)]]))
  for (const t of Object.values(pictures)) files.texture(t)
  const own = `coat/${bare(model).replace(/^block\//, '')}${mark}`
  files.put(`assets/refract/models/${own}.json`, text({ parent: `refract:${shape}`, textures: pictures }))
  return `refract:${own}`
}

// In the order the engine has them.
const SIDES = ['down', 'up', 'north', 'south', 'west', 'east']

/**
 * Puts the models of `coats` in the pack. Returns what the engine must know, { items, patterns, blocks }: the items they go as, by their IDs, a block's always as
 * the same one; which of its models each state of a block has, times 8 and what `dressed` says of it, the same for all stairs; and
 * [first state, pattern, first model, item] for each block. `numbers` is for dressItems, and `models` has the name of each.
 */
export function dressCoats (files, coats) {
  const models = []
  const known = new Map()
  const blocks = []
  const numbers = new Map()
  const all = [...coats].map(c => ({ ...c, from: Math.min(...c.block.looks.flatMap(l => l.states)) })).sort((a, b) => a.from - b.from)
  for (const [i, { block, bare: none, from }] of all.entries()) {
    const parts = new Map(block.looks.flatMap(look => look.states.map(id => [id, none.includes(look) ? [] : look.parts.map(first)])))
    const local = []
    const pattern = [...parts].sort((a, b) => a[0] - b[0]).map(([, list]) => list.flatMap(part => dressed(files, part)).map(([name, from]) => {
      if (!local.includes(name)) local.push(name)
      return local.indexOf(name) * 8 + from
    }))
    const key = JSON.stringify(pattern)
    if (!known.has(key)) known.set(key, known.size)
    const item = i % ITEMS.length
    if (!numbers.has(ITEMS[item])) numbers.set(ITEMS[item], [])
    numbers.get(ITEMS[item]).push(...local.map((name, n) => [COAT_NUMBERS + models.length + n, name]))
    blocks.push([from, known.get(key), models.length, item])
    models.push(...local)
  }
  if (files.protocol >= NAMED) {
    for (const [i, base] of ITEMS.entries()) if (numbers.has(base)) files.put(...named(files, i, numbers.get(base)))
    numbers.clear()
  }
  return { items: ITEMS.map(itemId), patterns: [...known.keys()].map(k => JSON.parse(k)), blocks, models, numbers }
}

// What stands for all models of item number `i` where a stack names its own model: [path, file].
function named ({ protocol }, i, list) {
  const usual = 'minecraft:block/stone'
  if (protocol < DEFINED) return [`assets/refract/models/item/coat_${i}.json`, text({ parent: usual, overrides: list.map(([n, model]) => ({ predicate: { custom_model_data: n }, model })) })]
  const model = name => ({ type: 'minecraft:model', model: name })
  return [`assets/refract/items/coat_${i}.json`, text({ model: { type: 'minecraft:range_dispatch', property: 'minecraft:custom_model_data', entries: list.map(([n, name]) => ({ threshold: n, model: model(name) })), fallback: model(usual) } })]
}

/** What is wrong with the coats of a finished pack: each must show, dot for dot, what the newest game does. `files` has the pack's and the client's. */
export function torn (files, newest, coats, { patterns, blocks }, protocol) {
  const out = []
  const tables = new Map()
  const model = (item, n) => {
    if (!tables.has(item)) {
      const said = protocol < NAMED ? files.json(`models/item/${ITEMS[item]}.json`).overrides : protocol < DEFINED ? files.json(`models/refract:item/coat_${item}.json`).overrides : files.json(`items/refract:coat_${item}.json`).model.entries
      tables.set(item, said.filter(o => o.threshold ?? o.predicate.custom_model_data !== undefined).map(o => o.threshold === undefined ? [o.predicate.custom_model_data, o.model] : [o.threshold, o.model.model]))
    }
    // The last one that isn't above the number.
    return tables.get(item).filter(([from]) => from <= n).at(-1)?.[1]
  }
  const same = new Map()
  for (const [from, pattern, first, item] of blocks) {
    const { block, bare: none } = coats.find(c => c.block.looks.some(l => l.states.includes(from)))
    for (const look of block.looks) {
      for (const id of look.states) {
        const given = patterns[pattern][id - from].map(n => model(item, COAT_NUMBERS + first + (n >> 3)))
        const key = JSON.stringify([given, none.includes(look) ? [] : look.parts])
        if (!same.has(key)) same.set(key, none.includes(look) ? !given.length : alike(seen(files, given.map(m => ({ model: m })), newest), seenOnce(newest, look.parts)))
        if (!same.get(key)) { out.push(`${block.name} ${JSON.stringify(look.props)} isn't shown by ${given}`); break }
      }
    }
  }
  return out
}

function alike (one, other) {
  if (!one || !other || one.spots.length !== other.spots.length) return false
  const sorted = ({ spots }) => Map.groupBy(spots, s => `${s.side} ${s.dot} ${s.lean}`)
  const [a, b] = [sorted(one), sorted(other)]
  return [...a].every(([key, all]) => b.get(key)?.length === all.length && all.every(({ at }) => b.get(key).some(s => s.at.every((n, i) => Math.abs(n - at[i]) < 0.1))))
}
