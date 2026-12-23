// How the newest client draws each block state: which models, turned which way, and what shape that is.
import { inflateSync } from 'node:zlib'
import { bare, resolve } from './files.js'
import { PAINTED } from './tint.js'

const pairsOf = key => key ? key.split(',').map(p => p.split('=')) : []
const holds = (props, when) => Object.entries(when).every(([key, wanted]) => String(wanted).split('|').includes(props[key]))

/** Whether a part with the condition `when` draws the state with `props`. */
export function applies (props, when) {
  if (!when) return true
  if (when.OR) return when.OR.some(w => applies(props, w))
  if (when.AND) return when.AND.every(w => applies(props, w))
  return holds(props, when)
}

/**
 * What draws the state with `props` in `definition`, a blockstates file: a list of parts, each one
 * model ({ model, x, y, uvlock }) or several to pick from by chance.
 */
export function partsOf (definition, props) {
  if (definition.multipart) return definition.multipart.filter(p => applies(props, p.when)).map(p => p.apply)
  const found = Object.entries(definition.variants).find(([key]) => pairsOf(key).every(([k, v]) => props[k] === v))
  return found ? [found[1]] : []
}

/**
 * A function that says how `jar`'s game draws a state, as a text that is the same for two states drawn
 * the same, whatever their models are called. Null for one it draws nothing of, or by code. With `loose`
 * the text leaves out what hardly shows: which faces another block hides, and how
 * the faces are shaded.
 */
export function drawings (jar, loose = false) {
  const draw = drawer(jar, loose)
  return (block, props) => {
    const file = `blockstates/${block}.json`
    return jar.has(file) ? draw(partsOf(jar.json(file), props)) : null
  }
}

const drawers = [new WeakMap(), new WeakMap()]
/** What `drawings` says of the parts that draw a state, with `jar`'s models. */
export function drawer (jar, loose = false) {
  const all = drawers[loose ? 1 : 0]
  if (!all.has(jar)) all.set(jar, newDrawer(jar, loose))
  return all.get(jar)
}

function newDrawer (jar, loose) {
  const models = new Map()
  const model = name => {
    if (!models.has(name)) {
      const { elements, textures, flat } = resolve(jar, name)
      const all = elements?.map(({ from, to, rotation: r, shade = true, faces }) => [
        from, to, r && [r.origin, r.axis, r.angle, r.rescale ?? false], loose || shade,
        SIDES.filter(side => faces[side]).map(side => {
          const { uv, cullface, rotation = 0, tintindex, texture: t } = faces[side]
          return [side, uv, loose || cullface, rotation, tintindex, texture(textures, t)]
        })
      ])
      models.set(name, elements?.length ? JSON.stringify([all, loose || flat]) : null)
    }
    return models.get(name)
  }
  const known = new Map()
  return parts => {
    const key = JSON.stringify(parts)
    if (!known.has(key)) {
      const all = parts.map(p => [p].flat().map(({ model: m, ...turned }) => [model(m), turned]))
      known.set(key, !all.length || all.flat().some(([m]) => m === null) ? null : JSON.stringify(all))
    }
    return known.get(key)
  }
}

const pictures = new WeakMap()
/** What `alpha` gives for the picture `name`, or null if `jar` has none of that name. */
export function alphaOf (jar, name) {
  if (!pictures.has(jar)) pictures.set(jar, new Map())
  const seen = pictures.get(jar)
  if (!seen.has(name)) seen.set(name, jar.has(`textures/${name}.png`) ? alpha(jar.read(`textures/${name}.png`)) : null)
  return seen.get(name)
}

/**
 * How much of a picture shows, dot by dot, 0 to 255: { width, height, at }. It reads the pictures Mojang
 * makes: up to 8 bits a channel, not interlaced.
 */
export function alpha (png) {
  const [width, height, depth, kind] = [png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25]]
  let trns = null
  const data = []
  for (let at = 8; at < png.length;) {
    const [length, type] = [png.readUInt32BE(at), png.toString('latin1', at + 4, at + 8)]
    const body = png.subarray(at + 8, at + 8 + length)
    if (type === 'tRNS') trns = body
    if (type === 'IDAT') data.push(body)
    at += length + 12
  }
  const out = Buffer.alloc(width * height, 255)
  if (kind < 4 && !trns) return { width, height, at: out }
  const channels = [1, 0, 3, 1, 2, 0, 4][kind]
  const row = Math.ceil(width * channels * depth / 8)
  const step = Math.max(1, channels * depth >> 3)
  const bytes = inflateSync(Buffer.concat(data))
  const small = (line, x) => line[x * depth >> 3] >> (8 - depth - (x * depth & 7)) & ((1 << depth) - 1)
  // One color or gray that counts as nothing.
  const none = kind < 3 && Array.from({ length: channels }, (_, i) => trns.readUInt16BE(i * 2))
  let last = Buffer.alloc(row)
  for (let y = 0; y < height; y++) {
    const from = y * (row + 1)
    const line = Buffer.from(bytes.subarray(from + 1, from + 1 + row))
    for (let i = 0; i < row; i++) {
      const [a, b, c] = [i >= step ? line[i - step] : 0, last[i], i >= step ? last[i - step] : 0]
      const p = a + b - c
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]
      line[i] += [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][bytes[from]]
    }
    for (let x = 0; x < width; x++) {
      if (kind >= 4) out[y * width + x] = line[x * channels + channels - 1]
      else if (kind === 3) out[y * width + x] = trns[small(line, x)] ?? 255
      else if (none.every((n, i) => n === (channels === 3 ? line[x * 3 + i] : small(line, x)))) out[y * width + x] = 0
    }
    last = line
  }
  return { width, height, at: out }
}

export const UV = { down: e => [e.from[0], 16 - e.to[2], e.to[0], 16 - e.from[2]], up: e => [e.from[0], e.from[2], e.to[0], e.to[2]], north: e => [16 - e.to[0], 16 - e.to[1], 16 - e.from[0], 16 - e.from[1]], south: e => [e.from[0], 16 - e.to[1], e.to[0], 16 - e.from[1]], west: e => [e.from[2], 16 - e.to[1], e.to[2], 16 - e.from[1]], east: e => [16 - e.to[2], 16 - e.to[1], 16 - e.from[2], 16 - e.from[1]] }

// What a face shows of what is behind it, by the part of its texture that is on it: 0 nothing, 1 all of
// it through holes, 2 some of it as through colored glass.
function veil (jar, name, element, side) {
  const picture = alphaOf(jar, name)
  if (!picture) return 1
  const uv = element.faces[side].uv ?? UV[side](element)
  const [u, v] = [0, 1].map(i => [Math.min(uv[i], uv[i + 2]), Math.max(uv[i], uv[i + 2])])
  // A moving picture has its frames below each other, each as high as it is wide.
  const size = picture.width / 16
  let most = 0
  for (let y = Math.floor(v[0] * size); y < Math.min(Math.ceil(v[1] * size), picture.height); y++) {
    for (let x = Math.floor(u[0] * size); x < Math.ceil(u[1] * size); x++) {
      const a = picture.at[y * picture.width + x]
      if (a === 0) most = Math.max(most, 1)
      else if (a < 255) return 2
    }
  }
  return most
}

/**
 * Whether the holes in the picture `name` stay where they are and all else in it hides what is behind, so that
 * a model can be cut along them. A moving picture may have them elsewhere in its next frame.
 */
export function still (jar, name) {
  const picture = alphaOf(jar, name)
  if (!picture) return false
  const { width, height, at } = picture
  if (height % width) return false
  const frame = width * width
  return at.every((a, i) => (a === 0 || a === 255) && a === at[i % frame])
}

/** Whether the picture `name` has a dot that shows what is behind it. */
export const holed = (jar, name) => alphaOf(jar, name).at.some(a => a < 255)

/** The picture a face of a model shows, by the name it has there. */
export const texture = (textures, name) => {
  for (let i = 0; name?.startsWith('#') && i < 10; i++) name = textures[name.slice(1)]
  return name
}

const SIDES = ['down', 'up', 'north', 'south', 'west', 'east']
const full = e => e.from.every(n => n === 0) && e.to.every(n => n === 16) && !e.rotation && SIDES.every(s => e.faces[s])

const shapes = new WeakMap()
/**
 * The shape of a look and what is on it: { shape, tinted, box, names, veil, wrapped }, where `veil` is the most any
 * of its faces shows of what is behind, and `wrapped` whether one can't look into its space from any side.
 */
export function shapeOf (jar, parts) {
  if (!shapes.has(jar)) shapes.set(jar, new Map())
  const known = shapes.get(jar)
  const key = JSON.stringify(parts)
  if (!known.has(key)) known.set(key, newShape(jar, parts))
  return known.get(key)
}

function newShape (jar, parts) {
  const models = parts.flat().map(p => ({ ...p, ...resolve(jar, p.model) }))
  const elements = models.flatMap(m => (m.elements ?? []).map(e => ({ ...e, textures: m.textures })))
  if (!elements.length) return { shape: 'none', names: [], veil: 0, still: true, covers: coversOf([], () => []), wrapped: false }
  // What each face shows of what is behind it.
  const veils = new Map(elements.map(e => [e, Object.keys(e.faces).map(side => veil(jar, texture(e.textures, e.faces[side].texture), e, side))]))
  const faces = elements.flatMap(e => Object.values(e.faces).map(f => ({ ...f, texture: texture(e.textures, f.texture) })))
  const box = [0, 1, 2].map(i => [Math.min(...elements.map(e => Math.min(e.from[i], e.to[i]))), Math.max(...elements.map(e => Math.max(e.from[i], e.to[i])))])
  const most = {
    box,
    tinted: faces.some(f => f.tintindex !== undefined),
    names: [...new Set(faces.map(f => f.texture))],
    veil: Math.max(...[...veils.values()].flat())
  }
  most.still = most.names.every(name => still(jar, name))
  const whole = model => (resolve(jar, model).elements ?? []).filter(e => {
    const { textures } = resolve(jar, model)
    return !(e.rotation?.angle) && Object.keys(e.faces).every(side => !veil(jar, texture(textures, e.faces[side].texture), e, side))
  })
  most.covers = coversOf(parts, whole)
  const skin = coversOf(parts, whole, true)
  most.wrapped = SIDES.every(side => skin[side] === EVERY)
  // Every model it may be drawn with must be whole for it to hide what is behind it.
  const cube = parts.every(p => [p].flat().every(({ model }) => (resolve(jar, model).elements ?? []).some(full)))
  if (cube) return { shape: elements.some(e => full(e) && veils.get(e).some(v => v > 0)) ? 'clear cube' : 'cube', ...most }
  const flat = elements.every(e => [0, 1, 2].some(i => e.from[i] === e.to[i]))
  return { shape: flat ? 'planes' : 'boxes', ...most }
}

const EVERY = (1n << 256n) - 1n
const AXIS = { down: 1, up: 1, north: 2, south: 2, west: 0, east: 0 }
const OTHER = { down: 'up', up: 'down', north: 'south', south: 'north', west: 'east', east: 'west' }

/** Which of the 16 by 16 dots of `side` of a block the boxes reach that lie against it, a bit for each. */
export function reach (boxes, side) {
  const axis = AXIS[side]
  const [a, b] = [0, 1, 2].filter(i => i !== axis)
  let out = 0n
  for (const [from, to] of boxes) {
    if (side === 'down' || side === 'north' || side === 'west' ? from[axis] !== 0 : to[axis] !== 16) continue
    for (let i = Math.max(0, Math.ceil(from[a])); i < Math.min(16, Math.floor(to[a])); i++) {
      for (let j = Math.max(0, Math.ceil(from[b])); j < Math.min(16, Math.floor(to[b])); j++) out |= 1n << BigInt(i * 16 + j)
    }
  }
  return out
}

// A point or a direction turned as a blockstates file turns a model: around x, then around y.
const TURNS = [([x, y, z]) => [x, z, -y], ([x, y, z]) => [-z, y, x]]
export function turned (point, { x = 0, y = 0 }, middle = 8) {
  let p = point.map(n => n - middle)
  for (const [i, angle] of [x, y].entries()) for (let n = 0; n < angle / 90; n++) p = TURNS[i](p)
  return p.map(n => n + middle)
}

// How much of each side of its space a look covers from within, whichever model the game picks for it: `reach`
// of the boxes `whole` gives for a model, which let nothing through. `outside`: how much of it is seen from there.
function coversOf (parts, whole, outside = false) {
  const out = {}
  for (const side of SIDES) {
    out[side] = 0n
    for (const p of parts) {
      let all = -1n
      for (const { model, z = 0, ...turn } of [p].flat()) {
        const boxes = whole(model).filter(e => {
          // A plane hides what is behind it from one side only.
          const flat = [0, 1, 2].find(i => e.from[i] === e.to[i])
          if (outside) return SIDES.some(s => e.faces[s] && facing(s, turn) === side)
          return flat === undefined || SIDES.some(s => AXIS[s] === flat && e.faces[s] && facing(s, turn) === OTHER[side])
        }).map(({ from, to }) => {
          const [p, q] = [turned(from, turn), turned(to, turn)]
          return [p.map((n, i) => Math.min(n, q[i])), p.map((n, i) => Math.max(n, q[i]))]
        })
        all &= z ? 0n : reach(boxes, side)
      }
      out[side] |= all
    }
  }
  return out
}

/** The side of its place that `side` of a model comes to by `turn`. */
export function facing (side, turn) {
  const to = turned([0, 1, 2].map(i => i === AXIS[side] ? (side === 'down' || side === 'north' || side === 'west' ? -1 : 1) : 0), turn, 0)
  return SIDES.find(s => to[AXIS[s]] === (s === 'down' || s === 'north' || s === 'west' ? -1 : 1))
}

// Along a side: where the picture's left and top are, from the element's corners. As UV above has it.
export const PLACES = {
  down: ({ from: f, to: t }, a, b) => [f[0] + a * (t[0] - f[0]), f[1], t[2] - b * (t[2] - f[2])],
  up: ({ from: f, to: t }, a, b) => [f[0] + a * (t[0] - f[0]), t[1], f[2] + b * (t[2] - f[2])],
  north: ({ from: f, to: t }, a, b) => [t[0] - a * (t[0] - f[0]), t[1] - b * (t[1] - f[1]), f[2]],
  south: ({ from: f, to: t }, a, b) => [f[0] + a * (t[0] - f[0]), t[1] - b * (t[1] - f[1]), t[2]],
  west: ({ from: f, to: t }, a, b) => [f[0], t[1] - b * (t[1] - f[1]), f[2] + a * (t[2] - f[2])],
  east: ({ from: f, to: t }, a, b) => [t[0], t[1] - b * (t[1] - f[1]), t[2] - a * (t[2] - f[2])]
}

// The other way: where a picture's dot is, of 16 by 16, that lies at a point of a side.
const SPOTS = {
  down: ([x, , z]) => [x, 16 - z],
  up: ([x, , z]) => [x, z],
  north: ([x, y]) => [16 - x, 16 - y],
  south: ([x, y]) => [x, 16 - y],
  west: ([, y, z]) => [z, 16 - y],
  east: ([, y, z]) => [16 - z, 16 - y]
}
const BLOCK = { from: [0, 0, 0], to: [16, 16, 16] }

// What a blockstates file's "uvlock" does with a side's picture: it lies on the side the model's turn brings it to
// as if that had not been turned. Gives the place in the picture for one before it, and the way back.
export function lock (side, turn) {
  const to = facing(side, turn)
  return {
    on: ([u, v]) => SPOTS[to](turned(PLACES[side](BLOCK, u / 16, v / 16), turn)),
    back: ([u, v]) => SPOTS[side](turned(turned(PLACES[to](BLOCK, u / 16, v / 16), { y: 360 - (turn.y ?? 0) }), { x: 360 - (turn.x ?? 0) }))
  }
}

// How an element is turned, seen from outside the model.
export function leaning (r, turn) {
  if (!r?.axis) return r && [r, turn]
  const axis = turned(['x', 'y', 'z'].map(a => a === r.axis ? 1 : 0), turn, 0)
  const sign = axis.reduce((a, b) => a + b)
  return [turned(r.origin, turn), axis.map(n => Math.abs(n)), r.angle * sign, r.rescale ?? false]
}

/**
 * Every dot that shows of a look, with its place in the world, as a text: the same for a model and for that model
 * cut in pieces. `jar` has the models, `newest` the pictures. `plain`: without what the biome colors.
 */
export function dots (jar, newest, parts, plain = false) {
  const own = name => bare(name).replace(new RegExp(`^${PAINTED}$`), '$1')
  return JSON.stringify(parts.map(p => [p].flat().map(({ model, x: tilt = 0, y: spin = 0, uvlock, ...rest }) => {
    const { elements, textures, flat } = resolve(jar, model)
    const turn = { x: tilt, y: spin }
    const out = []
    for (const e of elements) {
      for (const [side, face] of Object.entries(e.faces)) {
        const name = own(texture(textures, face.texture))
        const { width, height, at } = alphaOf(newest, name)
        const uv = face.uv ?? UV[side](e)
        const size = width / 16
        const { on, back } = uvlock ? lock(side, turn) : { on: p => p, back: p => p }
        const ends = [on([uv[0], uv[1]]), on([uv[2], uv[3]])]
        // Some models have 12.749999999999998 for 12.75: that hair of the next dot shows nowhere.
        const [u, v] = [0, 1].map(i => [Math.min, Math.max].map(end => Math.round(end(ends[0][i], ends[1][i]) * size * 1e6) / 1e6))
        const how = JSON.stringify([facing(side, turn), name, leaning(e.rotation, turn), e.shade !== false, face.cullface && facing(face.cullface, turn), plain ? undefined : face.tintindex])
        for (let y = Math.floor(v[0]); y < Math.min(Math.ceil(v[1]), height); y++) {
          for (let x = Math.floor(u[0]); x < Math.ceil(u[1]); x++) {
            if (at[y * width + x] < 128) continue
            // The middle of what the side has of the dot, first in the picture and then on the side.
            const middle = back([[x, u], [y, v]].map(([n, [low, high]]) => (Math.max(n, low) + Math.min(n + 1, high)) / 2 / size))
            const [s, t] = middle.map((n, i) => (n - uv[i]) / (uv[i + 2] - uv[i]))
            const [a, b] = [[s, t], [1 - t, s], [1 - s, 1 - t], [t, 1 - s]][(face.rotation ?? 0) / 90]
            out.push(`${how} ${x} ${y} ${turned(PLACES[side](e, a, b), turn).map(n => Math.round(n * 100) / 100 + 0).join(' ')}`)
          }
        }
      }
    }
    return [rest, flat, out.sort()]
  })))
}

/**
 * How many quarters clockwise "uvlock" turns the picture on each side of a model that `turn` turns: { side: 0 to 3 }.
 * A model in pieces has its pictures turned before they are cut, because the lock turns a picture and not its holes.
 */
export const locks = turn => Object.fromEntries(SIDES.map(side => {
  // Which part of the picture the middle of its left edge shows then. Turned clockwise it is the lower one.
  const [u, v] = lock(side, turn).on([0, 8])
  return [side, u === 0 ? 0 : v === 16 ? 1 : u === 16 ? 2 : 3]
}))
