// What the files of a pack are made of, and which of the newest client's files a model needs.
//
// A pack holds the newest client's files under their own names, as they are, wherever the older
// client has no file of that name. What an older game can't read is changed where the pack is made,
// by the edits here: the repository has the edits, never the files.

/** What a file of a pack is made of. The numbers are those of `Make` in recipe.calx. */
export const text = json => ({ kind: 0, json })
export const copy = file => ({ kind: 1, file })
export const tint = (file, color) => ({ kind: 2, file, color })
/** `file` with each [from, length, replacement] of `edits` done to its text, in order. */
export const edit = (file, edits) => edits.length ? { kind: 4, file, edits } : copy(file)

/**
 * The model in `file` cut along the holes in `pictures`: [{ key, name, file }], where a picture without holes
 * has no `file`. `how` as engine/textures/cutout.calx reads it. The models in the files `more` become part of it.
 */
export const pieces = (file, how, pictures, more = []) => ({ kind: 5, file, how, pictures, ...more.length && { more } })

/**
 * The model in `file` turned by `x` and `y` as a blockstates file does, with every element larger by `grow` thousandths of a sixteenth on each side and
 * without what only a block has. `how` says as engine/textures/turned.calx reads it how the pictures are turned first, and `without` which sides of the
 * block go, a bit for each. The models `more`, [{ file, how, x, y }], become part of it.
 */
export const turnedBy = (file, how, x, y, grow, without, more = []) => ({ kind: 6, file, how, turn: x / 90 + y / 90 * 4, grow, without, ...more.length && { more: more.map(m => m.file), turns: more.map(m => [m.how, m.x / 90 + m.y / 90 * 4]) } })

// In the order the engine has them.
const SIDES = ['down', 'up', 'north', 'south', 'west', 'east']

/** A name such as `minecraft:block/stone` or `block/stone` as a path: `block/stone`. */
export const bare = name => name.replace(/^minecraft:/, '')

/** The protocols that first read a form older games fail on or take for something else. */
export const SINCE = {
  // Light from the front on a model with sides, in a slot. 1.15.2 to 1.16.5 light the wrong sides then.
  front: 755,
  // All of the world's height, and so the clouds where they should be. The games before see the world 64 blocks too high
  // (docs/steps/notes/s754_755.md), and draw their clouds at a height of their own, which is right above the sea.
  sky: 755,
  // A texture of a model as {"sprite": ..., "force_translucent": ...}, not just its name.
  sprites: 775,
  // "shade_direction_override" in place of "shade": false.
  shade: 777,
  // A picture of a model that is named through another one of the same file, such as "particle": "#side". Before 1.15 the
  // game finds nothing then, and what breaks off the block is purple and black.
  inner: 573,
  // What is worn is told in `equipment` and not in `models/equipment`.
  equipment: 769,
  // How an item looks on a shelf: before 1.21.9 the name fails the whole definition.
  shelf: 773,
  // The darker copper of a copper trim on copper armor.
  darkerCopper: 773,
  // The folder and most names the pictures of blocks have now.
  pictures: 393,
  // A model with elements of its own that has a parent too: 1.8 takes one or the other.
  both: 107,
  // A PNG without a palette that is gray, or has one color for what is see-through. Before 1.13 the game
  // leaves its pictures to Java, which makes gray ones too bright and such a color black.
  plainPictures: 393
}

const misread = png => png[25] === 0 || png[25] === 4 || (png[25] === 2 && png.includes('tRNS'))

// Finds what `pattern` matches in the text and gives [from, length, replacement] for each.
const changes = (s, pattern, by) => [...s.matchAll(pattern)].map(m => [m.index, m[0].length, by(m)])

/** The keys of a model's `textures` that name another key of theirs. One that names itself waits for a model made of this one. */
export const inner = textures => Object.keys(textures).filter(key => {
  const name = textures[key]
  return typeof name === 'string' && name.startsWith('#') && name !== `#${key}` && name.slice(1) in textures
})

/** The edits that make a model of the newest client readable for `protocol`. */
function modelEdits (s, protocol) {
  const out = []
  if (protocol < SINCE.front) {
    out.push(...changes(s, /"gui_light"\s*:\s*"front"\s*,\s*|,\s*"gui_light"\s*:\s*"front"/g, () => ''))
  }
  if (protocol < SINCE.sprites) {
    out.push(...changes(s, /\{[^{}]*"sprite"\s*:\s*("[^"]+")[^{}]*\}/g, m => m[1]))
  }
  if (protocol < SINCE.shade) {
    out.push(...changes(s, /"shade_direction_override"\s*:\s*"[a-z]+"/g, () => '"shade": false'))
  }
  if (protocol < SINCE.darkerCopper) {
    out.push(...changes(s, /_copper_darker"/g, () => '_copper"'))
  }
  const { parent, elements, ambientocclusion, textures = {} } = JSON.parse(s)
  if (protocol < SINCE.both && parent && elements) {
    out.push(...changes(s, /"parent"\s*:\s*"[^"]+"\s*,\s*|,\s*"parent"\s*:\s*"[^"]+"/g, () => ''))
  }
  if (protocol < SINCE.inner) {
    const from = s.indexOf('"textures"')
    const to = s.indexOf('"elements"', from)
    for (const key of inner(textures)) {
      let last = textures[key]
      while (textures[last.slice?.(1)] && textures[last.slice(1)] !== last) last = textures[last.slice(1)]
      out.push(...changes(s, new RegExp(`("${key}"\\s*:\\s*)"${textures[key]}"`, 'g'), m => `${m[1]}"${last.sprite ?? last}"`).filter(([at]) => at > from && (to < 0 || at < to)))
    }
  }
  if (ambientocclusion === undefined && reachesOut(elements)) out.push([s.indexOf('{') + 1, 0, '"ambientocclusion": false,'])
  return out.sort((a, b) => a[0] - b[0])
}

/** The edits that make an item definition of the newest client readable for `protocol`. */
function definitionEdits (s, protocol) {
  return protocol < SINCE.shelf ? changes(s, /,\s*"on_shelf"/g, () => '') : []
}

// A file as text, whose characters edits count and the plugin counts as bytes.
function source (jar, file) {
  const bytes = jar.read(file)
  const s = bytes.toString('utf8')
  if (s.length !== bytes.length) throw new Error(`${file} has letters of more than one byte`)
  return s
}

const resolved = new WeakMap()
/** What a model comes to: its textures, elements and the way it is held, parents included. */
export function resolve (jar, name) {
  if (!resolved.has(jar)) resolved.set(jar, new Map())
  const known = resolved.get(jar)
  if (!known.has(name)) known.set(name, whole(jar, name))
  return known.get(name)
}

function whole (jar, name) {
  const file = `models/${bare(name)}.json`
  if (!jar.has(file)) return { builtin: bare(name), textures: {}, display: {} }
  const m = jar.json(file)
  const parent = m.parent ? resolve(jar, m.parent) : { textures: {}, display: {} }
  const textures = Object.fromEntries(Object.entries(m.textures ?? {}).map(([k, v]) => [k, bare(v.sprite ?? v)]))
  return {
    ...parent,
    ...(m.elements && { elements: m.elements.map(plain) }),
    ...(m.gui_light && { light: m.gui_light }),
    ...((m.ambientocclusion === false || m.ambientocclusion === undefined && reachesOut(m.elements)) && { flat: true }),
    textures: { ...parent.textures, ...textures },
    display: { ...parent.display, ...m.display }
  }
}

// Whether a model reaches more than a quarter of a block out of its own. 1.16.5 works out the soft shadow of such a
// side past its end, where it turns black: the petals of a spore blossom did. The game's own pitcher plant goes without
// that shadow, so every such model does.
function reachesOut (elements = []) {
  return elements.some(({ from, to, rotation: r }) => {
    const turn = r?.axis && [Math.cos(r.angle * Math.PI / 180), Math.sin(r.angle * Math.PI / 180), ...{ x: [1, 2], y: [2, 0], z: [0, 1] }[r.axis]]
    for (let n = 0; n < 8; n++) {
      const p = [0, 1, 2].map(i => (n >> i & 1 ? to : from)[i])
      if (turn) {
        const [cos, sin, i, j] = turn
        const [a, b] = [p[i] - r.origin[i], p[j] - r.origin[j]]
        p[i] = r.origin[i] + a * cos - b * sin
        p[j] = r.origin[j] + a * sin + b * cos
      }
      if (p.some(v => v < -4.01 || v > 20.01)) return true
    }
    return false
  })
}

// An element without what only its author reads, and with the shade written the old way.
function plain ({ name, __comment, comment, shade_direction_override: up, ...e }) {
  return up ? { ...e, shade: false } : e
}

/** The file a model has its elements from: its own or one of its parents'. */
export function shaped (jar, name) {
  const file = `models/${bare(name)}.json`
  const m = jar.json(file)
  return m.elements ? file : shaped(jar, m.parent)
}

/** Collects the files one pack needs. `newest` and `client` are jars. */
export class Files {
  constructor (newest, client, protocol) {
    Object.assign(this, { newest, client, protocol, files: new Map(), differing: new Map() })
  }

  /** Puts a file of our own in the pack. */
  put (path, made) {
    const old = this.files.get(path)
    if (old && JSON.stringify(old) !== JSON.stringify(made)) throw new Error(`${path} would be two files in one pack`)
    this.files.set(path, made)
  }

  /** The model `name` of the newest game under the name it goes by in the pack. */
  named (name) {
    const own = this.protocol < SINCE.pictures && this.reshaped(name)
    if (own) return own
    this.model(name)
    return `minecraft:${bare(name)}`
  }

  /** Makes sure the client has the model `name` and everything it is made of. */
  model (name) {
    const path = bare(name)
    if (path.startsWith('builtin/') || path.startsWith('refract:')) return
    const file = `models/${path}.json`
    const at = `assets/minecraft/${file}`
    if (this.files.has(at)) return
    if (this.client.has(file)) {
      if (!this.newest.has(file)) return
      const [a, b] = [this.newest, this.client].map(j => JSON.stringify(resolve(j, path)))
      if (a !== b) this.differing.set(path, [a, b])
      return
    }
    this.files.set(at, this.copied(file))
  }

  // The newest game's model in `file`, with what it is made of in the pack or in the client.
  copied (file) {
    const s = source(this.newest, file)
    const m = this.newest.json(file)
    const alone = m.elements && this.protocol < SINCE.both
    if (alone && m.parent && Object.keys(resolve(this.newest, m.parent).textures).length) throw new Error(`${file} needs pictures of its parent's`)
    const parent = m.parent && !alone && this.reshaped(m.parent)
    if (m.parent && !parent && !alone) this.model(m.parent)
    for (const t of Object.values(m.textures ?? {})) this.texture(t.sprite ?? t)
    const edits = [...modelEdits(s, this.protocol), ...parent ? changes(s, /("parent"\s*:\s*)"[^"]+"/g, x => `${x[1]}"${parent}"`) : []]
    return edit(file, edits.sort((a, b) => a[0] - b[0]))
  }

  // A model may have got another shape since the client: `flowerbed_3` did after 1.20.1. What is made of it gets a
  // copy of the newer one. Returns the copy's name, or null where the client's own will do. Before 1.13 pictures had other
  // names, and the model `pumpkin` a face.
  reshaped (name) {
    const path = bare(name)
    const file = `models/${path}.json`
    if (!this.client.has(file) || !this.newest.has(file)) return null
    const [a, b] = [this.newest, this.client].map(j => {
      const { elements, textures } = resolve(j, path)
      return JSON.stringify(this.protocol < SINCE.pictures ? [elements, textures] : elements)
    })
    if (a === b) return null
    this.put(`assets/refract/models/${path}.json`, this.copied(file))
    return `refract:${path}`
  }

  /**
   * The model `name` without what the game colors by the biome: a face with a `tintindex` is colored on
   * any block that has a color, also when the model's own block has none. Returns the name of the copy.
   */
  untinted (name) {
    const path = bare(name)
    const file = `models/${path}.json`
    const m = this.newest.json(file)
    const s = source(this.newest, file)
    const parent = m.parent && resolve(this.newest, m.parent).elements && !m.elements ? this.untinted(m.parent) : null
    if (m.parent && !(m.elements && this.protocol < SINCE.both)) this.model(m.parent)
    for (const t of Object.values(m.textures ?? {})) this.texture(t.sprite ?? t)
    const edits = [
      ...modelEdits(s, this.protocol),
      ...changes(s, /"tintindex"\s*:\s*-?\d+\s*,\s*|,\s*"tintindex"\s*:\s*-?\d+/g, () => ''),
      ...parent ? changes(s, /("parent"\s*:\s*)"[^"]+"/g, x => `${x[1]}"${parent}"`) : []
    ].sort((a, b) => a[0] - b[0])
    this.put(`assets/refract/models/${path}_plain.json`, edit(file, edits))
    return `refract:${path}_plain`
  }

  /**
   * The model `name` cut along the holes in its pictures, for blocks the client draws without. `holed` says
   * of a picture whether it has any, `as` gives the name of another picture in place of one, for `mark`, and `plain`
   * leaves out what the game colors by the biome. `lock` is what `locks` of states.js gives. The models `more` are
   * joined to it, which are drawn with the same pictures. Returns the model's name.
   */
  pieces (name, holed, { plain = false, as = t => `minecraft:${t}`, mark = '', lock = {}, more = [] } = {}) {
    const all = [name, ...more].map(n => resolve(this.newest, n))
    const elements = all.flatMap(m => m.elements)
    const flat = all.some(m => m.flat)
    const textures = Object.assign({}, ...all.map(m => m.textures))
    const keys = [...new Set([...elements.flatMap(e => Object.values(e.faces).map(f => f.texture.slice(1))), ...textures.particle ? ['particle'] : []])]
    const pictures = keys.map(key => {
      const last = lastOf(textures, key)
      const t = textures[last]
      const own = as(t, last)
      if (own === `minecraft:${t}`) this.texture(t)
      return { key, name: own, file: key !== 'particle' && holed(t) ? `textures/${t}.png` : null }
    })
    const turned = SIDES.map(side => elements.some(e => e.faces[side]) ? lock[side] ?? 0 : 0)
    const path = `${bare(name)}_pieces${more.length ? `_${more.length + 1}` : ''}${mark}${plain ? '_plain' : ''}${turned.some(Boolean) ? `_${turned.join('')}` : ''}`
    const how = turned.reduce((all, quarters, i) => all + (quarters << 2 + i * 2), (plain ? 1 : 0) + (flat ? 2 : 0))
    const files = [name, ...more].map(n => shaped(this.newest, n))
    this.put(`assets/refract/models/${path}.json`, pieces(files[0], how, pictures, files.slice(1)))
    return `refract:${path}`
  }

  texture (name) {
    if (name.startsWith('#') || name.startsWith('refract:')) return
    const file = `textures/${bare(name)}.png`
    if (this.client.has(file)) return
    // Armor trims are colored by the game itself, from a picture it has.
    if (bare(name).startsWith('trims/items/')) return
    this.files.set(`assets/minecraft/${file}`, this.readable(file))
    // How it moves.
    if (this.newest.has(`${file}.mcmeta`)) this.files.set(`assets/minecraft/${file}.mcmeta`, copy(`${file}.mcmeta`))
  }

  /** The definition of item `name`, which games read from 1.21.4 on, with its models. */
  definition (name) {
    const file = `items/${name}.json`
    const { model } = this.newest.json(file)
    this.files.set(`assets/minecraft/${file}`, edit(file, definitionEdits(source(this.newest, file), this.protocol)))
    for (const m of modelsOf(model)) this.model(m)
    for (const t of picturesOf(model)) this.picture(t)
  }

  /**
   * What the armor `name` looks like when worn, from 1.21.2 on: a file that names a picture for each layer, such as
   * a horse's. The client drops a file with a layer it doesn't know. Returns what to call it, or nothing if the game doesn't
   * know `layer`. The game's own files stay: netherite had no horse armor yet.
   */
  equipment (name, layer) {
    // Where the file is, and which files the client has there.
    const at = (protocol, file) => `${protocol < SINCE.equipment ? 'models/' : ''}equipment/${file}`
    const known = new Set(this.client.list(at(this.protocol, '')).flatMap(file => Object.keys(this.client.json(file).layers)))
    if (!known.has(layer)) return
    const layers = Object.entries(this.newest.json(`equipment/${name}.json`).layers).filter(([key]) => known.has(key))
    const file = at(this.protocol, `${name}.json`)
    const space = this.client.has(file) ? 'refract' : 'minecraft'
    this.put(`assets/${space}/${file}`, text({ layers: Object.fromEntries(layers) }))
    for (const [key, list] of layers) for (const { texture } of list) this.picture(`textures/entity/equipment/${key}/${bare(texture)}.png`)
    return `${space}:${name}`
  }

  /**
   * The armor `name` as a trim that covers all of the armor beneath, for games that draw trims and go by the item for the rest: a picture for the
   * leggings and one for the other pieces, and their place in the list the game has of such pictures.
   */
  trims (name) {
    if (name !== 'copper') throw new Error(`engine/textures/trims.calx has no trim for ${name} armor`)
    const pictures = { [`worn_${name}`]: 'humanoid', [`worn_leggings_${name}`]: 'humanoid_leggings' }
    for (const [own, layer] of Object.entries(pictures)) this.put(`assets/refract/textures/trims/models/armor/${own}.png`, copy(`textures/entity/equipment/${layer}/${name}.png`))
    this.put('assets/minecraft/atlases/armor_trims.json', text({ sources: Object.keys(pictures).map(own => ({ type: 'single', resource: `refract:trims/models/armor/${own}` })) }))
  }

  /** The picture in `file`, written anew in full color where the client would misread it. */
  readable (file) {
    return this.protocol < SINCE.plainPictures && misread(this.newest.read(file)) ? tint(file, 0xFFFFFF) : copy(file)
  }

  /** No clouds: a picture of Minecraft's own with nothing in it in the place of theirs. */
  clearSky () {
    this.files.set('assets/minecraft/textures/environment/clouds.png', this.readable('textures/block/redstone_dust_overlay.png'))
  }

  /** A picture that code draws with, such as a chest's. */
  picture (file) {
    if (!this.client.has(file)) this.files.set(`assets/minecraft/${file}`, this.readable(file))
  }
}

/** The name a face's texture goes by that has a picture, and no other name, behind it. */
export function lastOf (textures, key) {
  while (textures[key]?.startsWith('#')) key = textures[key].slice(1)
  return key
}

/** Every model an item definition names. */
export function modelsOf (model) {
  if (Array.isArray(model)) return model.flatMap(modelsOf)
  if (!model || typeof model !== 'object') return []
  if (model.type === 'minecraft:model') return [model.model]
  return [...(typeof model.base === 'string' ? [model.base] : []), ...Object.values(model).flatMap(modelsOf)]
}

/** The pictures that what an item definition has drawn by code is drawn with. */
function picturesOf (model) {
  if (Array.isArray(model)) return model.flatMap(picturesOf)
  if (!model || typeof model !== 'object') return []
  if (model.type === 'minecraft:chest') return [`textures/entity/chest/${bare(model.texture)}.png`]
  if (model.type === 'minecraft:copper_golem_statue') return [bare(model.texture)]
  return Object.values(model).flatMap(picturesOf)
}
