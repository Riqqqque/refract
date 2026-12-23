// Blocks no state is left for that a client still gets to see as themselves: the client has the usual stand-in, which it bumps into,
// aims at and digs, and Refract lays a *coat* over it, items on display that draw the newer block (engine/steps/s777_778/coats.calx).
//
// A coat only hides a stand-in it covers whole: one stair another, a wall a wall. And it is as bright as the place it is in, which is
// dark in a whole block. So this is for what has the form of its stand-in and lets light by. A side that fills one of the block's, such as the
// lower one of stairs, keeps the light from getting through. The game draws it as bright as the block beside it, so it is a model of its own that is
// shown from there: a ceiling of slabs would else be as bright from below as the roof is from above.
import { createHash } from 'node:crypto'
import { itemId } from './data.js'
import { bare, lastOf, resolve, shaped, text, turnedBy } from './files.js'
import { DEFINED, NAMED } from './items.js'
import { PLACES, UV, alphaOf, facing, leaning, lock, locks, texture, turned } from './states.js'
import { wornModel } from './worn.js'

/** The first protocol that can have coats: 1.9, whose models can go by how worn an item is. */
export const COATS = 107

/** The first protocol whose items can say by a number which model they have. */
export const NUMBERED = 477

/** The first protocol with items on display. Before it an armor stand nobody sees wears the item on its head. */
const DISPLAYS = 762

// A small stand is less than a block high. That matters from 1.16 on, where a stand is as bright as the brightest place it reaches into. What it wears on its
// head has 0.7 * 0.625 of its size (`CustomHeadLayer`), and its middle is so high above the stand's feet: 1.501 (`LivingEntityRenderer`) less the way down to the joint
// of its head, and up again by a quarter of a block (1.14.4, 1.16.5, 1.17.1 and 1.19.3 jars). The feet are that much above the floor of their place (`FEET` in
// engine/steps/s777_778/coats.calx).
const WORN = 0.7 * 0.625
const MIDDLE = 1.501 - 0.03125 - 0.7 * 1.0625 + 0.7 * 0.25
const FEET = 20 / 4096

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

// Before 1.14 a model goes by how worn an item is (worn.js), so these are items that wear out, by their names in 26.4. Not a helmet, which would be worn and
// not shown, nor the two swords that most newer items go as (items.js). The game looks through all of an item's models for each it draws here
// too, so each has as many as the others, as far as its uses go.
const WORN_ITEMS = [
  ...['diamond', 'iron', 'golden', 'chainmail'].flatMap(kind => ['chestplate', 'leggings', 'boots'].map(part => `${kind}_${part}`)),
  ...['diamond', 'iron', 'stone', 'golden', 'wooden'].flatMap(kind => ['pickaxe', 'axe', 'shovel', 'hoe'].map(part => `${kind}_${part}`)),
  'iron_sword', 'shears'
]

const first = p => [p].flat()[0]

// In the order the engine has them.
const SIDES = ['down', 'up', 'north', 'south', 'west', 'east']

// Hundreds of looks have the same form and other pictures: all stairs of a kind. A form is worked out once, with the names its file has for the pictures
// in their place, so that its thousands of dots are kept once too. How an element is turned is a number, 0 if it isn't.
const leans = new Map([['0', 0]])
const masks = new Map()
const numbered = (all, name) => all.get(name) ?? all.set(name, all.size).get(name)

// Which dots of a picture show, as a number, or null if there is none.
const maskKnown = new WeakMap()
function maskOf (picture) {
  if (!picture) return null
  if (!maskKnown.has(picture)) {
    const { width, height, at } = picture
    maskKnown.set(picture, numbered(masks, `${width} ${height} ${createHash('sha1').update(Uint8Array.from(at, a => a < 128 ? 0 : 1)).digest('hex')}`))
  }
  return maskKnown.get(picture)
}

const known = new WeakMap()
/**
 * What a player sees of `parts`, with the models of `jar` and the pictures of `drawn`, as { form, pictures }, or null for what a game draws by itself. `form` has
 * the middle of each dot that shows, as { at, side, lean, of, dot }, and the boxes nothing is seen through, as [from, to]. `side` is where it faces, `lean` how its
 * element is turned, `of` which of `pictures` it is from and `dot` which column and row of that.
 */
function seen (jar, parts, drawn = jar) {
  const list = parts.map(first).map(({ model, x = 0, y = 0, uvlock }) => {
    const { elements = [], textures } = resolve(jar, model)
    const names = [...new Set(elements.flatMap(e => Object.values(e.faces).map(f => lastOf(textures, f.texture.slice(1)))))]
    const pictures = names.map(name => texture(textures, `#${name}`))
    return { elements, textures, turn: { x, y }, uvlock: !!uvlock, names, pictures, files: pictures.map(name => alphaOf(drawn, name)), file: elements.length ? shaped(jar, model) : null }
  })
  if (list.some(p => p.files.includes(null))) return null
  if (!known.has(jar)) known.set(jar, new Map())
  const all = known.get(jar)
  const key = JSON.stringify(list.map(p => [p.file, p.turn, p.uvlock, p.names, p.files.map(maskOf)]))
  if (!all.has(key)) all.set(key, formOf(list))
  return { form: all.get(key), pictures: list.flatMap(p => p.pictures) }
}

// How an element is turned in a model that is turned `by`, with its model and by itself, as `turn_of` in engine/textures/turned.calx has it: more than 45 degrees are
// a quarter and some back, and less than a hair is none.
function turnOf ({ rotation: r }, by) {
  let angle = r?.angle ?? 0
  let turn = by
  if (Math.abs(angle) > 45 && !by.x && r.axis === 'y' && r.origin[0] === 8 && r.origin[2] === 8) {
    turn = { ...by, y: (by.y + (angle < 0 ? 90 : 270)) % 360 }
    angle += angle < 0 ? 90 : -90
  }
  return [turn, Math.abs(angle) < 0.01 ? undefined : { ...r, angle }]
}

function formOf (list) {
  const spots = []
  const boxes = []
  let before = 0
  for (const { elements, textures, turn: by, uvlock, names, files } of list) {
    for (const e of elements) {
      const [turn, askew] = turnOf(e, by)
      let whole = !askew
      const lean = numbered(leans, JSON.stringify(leaning(askew, turn) ?? 0))
      for (const [side, face] of Object.entries(e.faces)) {
        const which = names.indexOf(lastOf(textures, face.texture.slice(1)))
        const { width, height, at } = files[which]
        const uv = face.uv ?? UV[side](e)
        const size = width / 16
        const { on, back } = uvlock ? lock(side, by) : { on: p => p, back: p => p }
        const ends = [on([uv[0], uv[1]]), on([uv[2], uv[3]])]
        const [u, v] = [0, 1].map(i => [Math.min, Math.max].map(end => Math.round(end(ends[0][i], ends[1][i]) * size * 1e6) / 1e6))
        const to = SIDES.indexOf(facing(side, turn))
        for (let r = Math.floor(v[0]); r < Math.min(Math.ceil(v[1]), height); r++) {
          for (let c = Math.floor(u[0]); c < Math.ceil(u[1]); c++) {
            if (at[r * width + c] < 128) { whole = false; continue }
            const middle = back([[c, u], [r, v]].map(([n, [low, high]]) => (Math.max(n, low) + Math.min(n + 1, high)) / 2 / size))
            const [s, t] = middle.map((n, i) => (n - uv[i]) / (uv[i + 2] - uv[i]))
            const [a, b] = [[s, t], [1 - t, s], [1 - s, 1 - t], [t, 1 - s]][(face.rotation ?? 0) / 90]
            spots.push({ at: turned(PLACES[side](e, a, b), turn), side: to, lean, of: before + which, dot: c * 4096 + r })
          }
        }
      }
      if (whole) {
        const ends = [turned(e.from, turn), turned(e.to, turn)]
        boxes.push([Math.min, Math.max].map(end => [0, 1, 2].map(i => end(ends[0][i], ends[1][i]))))
      }
    }
    before += names.length
  }
  const id = createHash('sha1').update(Float64Array.from(spots.flatMap(({ at: [x, y, z], side, lean }) => [x, y, z, side, lean]))).update(JSON.stringify(boxes)).digest('hex')
  return { id, spots, boxes }
}

// How much of a stand-in may show in the holes of its coat, of all its dots: a door's windows have some of the old one's wood in them, and leaves have leaves.
const THROUGH = 1 / 3

/** Whether `coat` hides `under`, which lies in the same place, but for a little in its holes. Both are forms. */
const covered = new Map()
function covers (coat, under) {
  const key = `${coat.id} ${under.id}`
  if (!covered.has(key)) covered.set(key, bared(coat, under))
  const { holes, beyond } = covered.get(key)
  return !beyond && holes <= THROUGH
}

// Which part of the dots of `under` shows through `coat`, and which beside it.
export function bared (coat, under) {
  const near = new Map()
  for (const { at, side, lean } of coat.spots) {
    const key = `${side} ${lean} ${at.map(Math.floor)}`
    if (!near.has(key)) near.set(key, [])
    near.get(key).push(at)
  }
  const beside = [-1, 0, 1]
  const bare = under.spots.filter(({ at, side, lean }) => !hidden(at, side, lean))
  // A dot may stick out by one: a torch is as much higher than the lantern over it.
  const [low, high] = [Math.min, Math.max].map((end, i) => [0, 1, 2].map(axis => coat.spots.reduce((n, { at }) => end(n, at[axis]), i ? -Infinity : Infinity) + (i ? 1 : -1) * 1.1))
  const beyond = bare.filter(({ at }) => at.some((n, i) => n < low[i] || n > high[i])).length
  return { holes: (bare.length - beyond) / under.spots.length, beyond: beyond / under.spots.length }

  function hidden (at, side, lean) {
    if (coat.boxes.some(([from, to]) => at.every((n, i) => n > from[i] - HAIR && n < to[i] + HAIR))) return true
    const [x, y, z] = at.map(Math.floor)
    return beside.some(i => beside.some(j => beside.some(k => near.get(`${side} ${lean} ${[x + i, y + j, z + k]}`)?.some(p => p.every((n, a) => Math.abs(n - at[a]) < NEAR)))))
  }
}

// Whether the client can read the elements of a model, as blocks.js has it for looks: turned around one axis.
const plain = (jar, parts) => parts.every(p => (resolve(jar, first(p).model).elements ?? []).every(({ rotation: r }) => !r || r.axis))

// How many states some looks are for.
const many = looks => looks.reduce((n, { states }) => n + states.length, 0)

/**
 * Which of the blocks `left` a coat can show, as [{ block, bare, some }], and why the others can't. `under` gives what the client draws for a
 * state of the newest game, as `partsOf` does, or null. `sign` gives for one that goes as a sign what the newest game draws that sign with, or null: an older
 * one draws it by code, in the same shape. `bare` are the looks that go without one: two slabs on each other, which are a whole block, and up to half of the states
 * where the stand-in lies another way than the block, as a button on the ground does up to 1.12.2 (`some`). With `whole` a whole block gets one too. That is
 * for games that have hardly a state to lend, so that most whole blocks are left.
 */
export function coated ({ newest, client, left, under: now, sign = () => null, whole = false }) {
  const drawn = ([parts, sign]) => sign ? seen(newest, sign) : parts && seen(client, parts)
  const out = []
  const not = []
  for (const { block } of left) {
    const bare = []
    const shows = []
    // Flames have other holes from one moment to the next.
    let why = /fire$/.test(block.name) ? 'shows' : null
    for (const look of block.looks) {
      if (why) break
      if (!look.parts.length) continue
      if (!whole && (look.shape.shape === 'cube' || look.shape.shape === 'clear cube')) { bare.push(look); continue }
      if (look.shape.tinted) { why = 'color'; continue }
      if (!plain(newest, look.parts)) { why = 'unread'; continue }
      const coat = seen(newest, look.parts)
      const below = [...new Set(look.states.map(id => JSON.stringify([now(id), sign(id)])))].map(s => drawn(JSON.parse(s)))
      if (!coat || below.some(b => !b?.form.spots.length)) { why = 'code'; continue }
      if (!below.every(b => covers(coat.form, b.form))) { bare.push(look); shows.push(look) }
    }
    if (!why && many(shows) > many(block.looks) / 2) why = 'shows'
    if (!why && bare.length === block.looks.length) why = 'cube'
    if (why) not.push({ block, why })
    else out.push({ block, bare, some: shows.length > 0 })
  }
  return { coats: out, not }
}

const BLOCK = { from: [0, 0, 0], to: [16, 16, 16] }
const FACES = { down: [1, 0], up: [1, 16], north: [2, 0], south: [2, 16], west: [0, 0], east: [0, 16] }
const quarter = (n, a, b) => [[a, b], [1 - b, a], [1 - a, 1 - b], [b, 1 - a]][n]

// The sides of its block that `part` fills with the whole of one picture: { side: [picture, quarters it is turned] }.
function lids (newest, part) {
  const { form, pictures } = seen(newest, [part])
  form.lids ??= lidsOf(form)
  return Object.fromEntries(Object.entries(form.lids).map(([side, [of, turn]]) => [side, [pictures[of], turn]]))
}

function lidsOf ({ spots }) {
  const out = {}
  for (const [side, [axis, edge]] of Object.entries(FACES)) {
    const there = spots.filter(s => !s.lean && SIDES[s.side] === side && s.at[axis] === edge)
    if (there.length !== 256 || there.some(s => s.of !== there[0].of)) continue
    const turn = [0, 1, 2, 3].find(n => there.every(({ at, dot }) => PLACES[side](BLOCK, ...quarter(n, (Math.floor(dot / 4096) + 0.5) / 16, (dot % 4096 + 0.5) / 16)).every((p, i) => Math.abs(p - at[i]) < 0.01)))
    if (turn !== undefined) out[side] = [there[0].of, turn]
  }
  return out
}

// The models that draw one part of a coat, as [name in the pack, the side it is shown from or 0]: those of `lids`, and what is left.
const made = new WeakMap()
function dressed (files, part) {
  if (!made.has(files)) made.set(files, new Map())
  const all = made.get(files)
  const key = JSON.stringify(part)
  if (!all.has(key)) all.set(key, dress(files, part))
  return all.get(key)
}

// What a model says for a head, so that it fills the block it is for: the one whose `side` the stand is beside, or its own. In sixteenths of a block.
function onHead ({ protocol }, side = 0) {
  if (protocol >= DISPLAYS) return {}
  const [axis, end] = FACES[SIDES[side - 1]] ?? [0, 8]
  const by = [0, 0.5 - FEET - MIDDLE, 0]
  by[axis] -= (end - 8) / 8
  const round = n => Math.round(n * 1e6) / 1e6
  return { display: { head: { translation: by.map(n => round(n / WORN * 16)), scale: [1, 1, 1].map(n => round(n / WORN)) } } }
}

function dress (files, part) {
  const out = []
  const { newest } = files
  const own = lids(newest, part)
  for (const [side, [picture, turn]] of Object.entries(own)) {
    const shape = `coat/${side}${turn ? turn * 90 : ''}`
    const g = GROW / 1000
    files.put(`assets/refract/models/${shape}.json`, text({ textures: { particle: '#all' }, elements: [{ from: BLOCK.from.map(n => n - g), to: BLOCK.to.map(n => n + g), faces: { [side]: { uv: [0, 0, 16, 16], texture: '#all', ...(turn && { rotation: turn * 90 }) } } }], ...onHead(files, SIDES.indexOf(side) + 1) }))
    files.texture(picture)
    const name = `coat/${side}${turn ? turn * 90 : ''}/${bare(picture).replace(/^block\//, '')}`
    files.put(`assets/refract/models/${name}.json`, text({ parent: `refract:${shape}`, textures: { all: picture } }))
    out.push([`refract:${name}`, SIDES.indexOf(side) + 1])
  }
  const left = seen(newest, [part]).form.spots.filter(s => !own[SIDES[s.side]] || !onEdge(s))
  if (!left.length) return out
  // Before 1.14 whole blocks have coats, and it's dark in those. So the books in a chiseled bookshelf are shown from the place beside it, as a whole side is, and so
  // are the two sides of mud bricks that have their picture mirrored.
  if (files.protocol < NUMBERED && left.every(onEdge)) {
    for (const side of SIDES.keys()) if (left.some(s => s.side === side)) out.push(rest(files, part, 63 & ~(1 << side), side + 1))
  } else out.push(rest(files, part, SIDES.reduce((all, side, i) => all | (own[side] ? 1 << i : 0), 0), 0))
  return out
}

// Whether a dot lies on the side of the block that it faces.
function onEdge ({ at, side, lean }) {
  const [axis, edge] = FACES[SIDES[side]]
  return !lean && at[axis] === edge
}

// The shape, turned and a little larger, once for all blocks that have it, and the pictures of this one: [name in the pack, the side it is shown from or 0].
function rest (files, { model, x = 0, y = 0, uvlock }, without, side) {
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
  files.put(`assets/refract/models/${own}.json`, text({ parent: `refract:${shape}`, textures: pictures, ...onHead(files, side) }))
  return [`refract:${own}`, side]
}

/**
 * Puts the models of `coats` in the pack. Returns what the engine must know, { items, patterns, blocks }: the items they go as, by their IDs, a block's always as
 * the same one; which of its models each state of a block has, times 8 and what `dressed` says of it, the same for all stairs; and
 * [first state, pattern, first model, item] for each block. `numbers` is for dressItems, and `models` has the name of each.
 *
 * Before 1.14 `wears` is { named, uses, bases }: the client's name for an item of 26.4, how often it can be used, and what dressWorn returned, to which the
 * models of coats are added. There a block's first model is counted within its item, and `worn` has each item's name in the client and its uses.
 */
export function dressCoats (files, coats, wears) {
  const on = wears ? WORN_ITEMS.filter(wears.uses) : ITEMS
  const bases = new Map(wears?.bases.map(b => [b.name, { ...b, models: [...b.models] }]))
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
    if (wears) {
      const has = name => bases.get(name)?.looks ?? 0
      const item = emptiest(on.map(name => [has(name), wears.uses(name) - 1]), local.length)
      const name = on[item]
      if (!bases.has(name)) bases.set(name, { id: itemId(name), name, uses: wears.uses(name), looks: 0, worn: 0, models: [] })
      const base = bases.get(name)
      blocks.push([from, known.get(key), base.looks, item])
      base.models.push(...local)
      base.looks += local.length
    } else {
      const item = i % on.length
      if (!numbers.has(on[item])) numbers.set(on[item], [])
      numbers.get(on[item]).push(...local.map((name, n) => [COAT_NUMBERS + models.length + n, name]))
      blocks.push([from, known.get(key), models.length, item])
    }
    models.push(...local)
  }
  for (const { name, uses, models, worn } of bases.values()) {
    files.files.set(`assets/minecraft/models/item/${wears.named(name)}.json`, wornModel(files, wears.named(name), uses, models, worn))
  }
  if (files.protocol >= NAMED) {
    for (const [i, base] of ITEMS.entries()) if (numbers.has(base)) files.put(...named(files, i, numbers.get(base)))
    numbers.clear()
  }
  return { items: on.map(itemId), patterns: [...known.keys()].map(k => JSON.parse(k)), blocks, models, numbers, bases: [...bases.values()].sort((a, b) => a.id - b.id), worn: wears && on.map(name => [wears.named(name), wears.uses(name)]) }
}

// Which of `all`, as [how many models it has, how many fit], has the fewest and room for so many more.
function emptiest (all, more) {
  const [[at] = []] = all.map(([has, most], i) => [i, has, most]).filter(([, has, most]) => has + more <= most).sort((a, b) => a[1] - b[1])
  if (at === undefined) throw new Error(`no item has room for ${more} more models of coats`)
  return at
}

// What stands for all models of item number `i` where a stack names its own model: [path, file].
function named ({ protocol }, i, list) {
  const usual = 'minecraft:block/stone'
  if (protocol < DEFINED) return [`assets/refract/models/item/coat_${i}.json`, text({ parent: usual, overrides: list.map(([n, model]) => ({ predicate: { custom_model_data: n }, model })) })]
  const model = name => ({ type: 'minecraft:model', model: name })
  return [`assets/refract/items/coat_${i}.json`, text({ model: { type: 'minecraft:range_dispatch', property: 'minecraft:custom_model_data', entries: list.map(([n, name]) => ({ threshold: n, model: model(name) })), fallback: model(usual) } })]
}

/** What is wrong with the coats of a finished pack: each must show, dot for dot, what the newest game does. `files` has the pack's and the client's. */
export function torn (files, newest, coats, { patterns, blocks, worn }, protocol) {
  const out = []
  const tables = new Map()
  const model = (item, n) => {
    if (worn) {
      const [name, uses] = worn[item]
      if (!tables.has(item)) tables.set(item, files.json(`models/item/${name}.json`).overrides)
      const is = { damaged: 0, damage: (n - COAT_NUMBERS + 1) / uses }
      return tables.get(item).findLast(o => Object.entries(o.predicate).every(([key, from]) => is[key] >= from))?.model
    }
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
        if (!same.has(key)) same.set(key, none.includes(look) ? !given.length : alike(seen(files, given.map(m => ({ model: m })), newest), seen(newest, look.parts)))
        if (!same.get(key)) { out.push(`${block.name} ${JSON.stringify(look.props)} isn't shown by ${given}`); break }
      }
    }
  }
  return out
}

// Whether two show the same: each dot of the one is where the other has the same dot of the same picture.
function alike (one, other) {
  if (!one || !other || one.form.spots.length !== other.form.spots.length) return false
  const needs = needed(one.form, other.form)
  return !!needs && [[needs[0], one, other], [needs[1], other, one]].every(([list, a, b]) => list.every(([of, those]) => those.some(o => a.pictures[of] === b.pictures[o])))
}

// Which pictures of two forms must be the same for that, as [one of the one's, those of the other that will do], both ways. Null if the forms differ.
const compared = new WeakMap()
function needed (one, other) {
  if (!compared.has(one)) compared.set(one, new Map())
  const all = compared.get(one)
  if (!all.has(other)) {
    const [there, back] = [matches(one, other), matches(other, one)]
    all.set(other, there && back && [there, back])
  }
  return all.get(other)
}

function matches (one, other) {
  const key = s => (s.dot * 512 + s.lean) * 8 + s.side
  const those = Map.groupBy(other.spots, key)
  const out = new Map()
  for (const spot of one.spots) {
    const found = [...new Set((those.get(key(spot)) ?? []).filter(s => s.at.every((n, i) => Math.abs(n - spot.at[i]) < 0.1)).map(s => s.of))]
    if (!found.length) return null
    out.set(`${spot.of} ${found}`, [spot.of, found])
  }
  return [...out.values()]
}
