// Looks a finished pack through the way the game it is for reads it: everything a file names must be in
// the pack or in the client, in a form that client knows. It only reads the zip, so it also finds what
// the rest of the tool got wrong.
import { states } from './data.js'
import { inner, SINCE } from './files.js'
import { partsOfLine } from './old.js'
import { drawer, dots, drawings, partsOf } from './states.js'
import { PAINTED } from './tint.js'

/** The first protocol that turns a model's element by any angle, and not just by steps of 22.5. */
const ANY_ANGLE = 776

const spread = name => name.includes(':') ? name.split(':') : ['minecraft', name]

/** Whether `pack` leaves the clouds of a game as they shouldn't be: up to 1.16.5 they would hang right above the sea. */
export function clouds (pack, protocol) {
  const gone = pack.files.has('assets/minecraft/textures/environment/clouds.png')
  return gone === protocol < SINCE.sky ? [] : [gone ? 'this game has no clouds, for no reason' : 'the clouds of this game are at sea level']
}

/** What is wrong with `pack`, a jar.js `Jar` of the finished zip, on top of `client`. */
export function faults (pack, client, protocol) {
  const out = []
  const has = path => pack.files.has(path) || client.files.has(path)
  const made = recolored(client)
  const need = (path, name, folder, end) => {
    const [space, rest] = spread(name)
    if (folder === 'textures' && made.has(rest)) return
    if (!has(`assets/${space}/${folder}/${rest}${end}`)) out.push(`${path} names ${name}, which is nowhere`)
  }
  const model = (path, name) => { if (!/^(minecraft:)?builtin\//.test(name)) need(path, name, 'models', '.json') }
  for (const [path] of pack.files) {
    const bytes = pack.readPath(path)
    if (path.endsWith('.png')) {
      const [width, height] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
      if (width !== height && !path.includes('/entity/') && !path.includes('/trims/') && !has(`${path}.mcmeta`)) out.push(`${path} is ${width} by ${height}, and doesn't move`)
      // Before 1.13 Java's own reader opens it: gray without a palette comes out too bright, and what tRNS clears black.
      const gray = bytes[25] === 0 || bytes[25] === 4
      if (protocol < 393 && (gray || (bytes[25] === 2 && bytes.includes('tRNS')))) out.push(`${path} is kept in a way the game misreads`)
      continue
    }
    let json
    try {
      json = JSON.parse(bytes)
    } catch (e) {
      out.push(`${path}: ${e.message}`)
      continue
    }
    if (path.includes('/equipment/')) {
      const folder = path.slice(0, path.lastIndexOf('/') + 1)
      if (folder.includes('/models/') !== protocol < SINCE.equipment) out.push(`${path} is where this game doesn't look`)
      const theirs = folder.replace(/^assets\/\w+\//, 'assets/minecraft/')
      const known = new Set([...client.files.keys()].filter(f => f.startsWith(theirs)).flatMap(f => Object.keys(JSON.parse(client.readPath(f)).layers)))
      for (const [layer, list] of Object.entries(json.layers)) {
        if (!known.has(layer)) out.push(`${path}: this game has no layer ${layer}`)
        for (const { texture } of list) need(path, texture.replace(/^(\w+:)?/, `$1entity/equipment/${layer}/`), 'textures', '.png')
      }
    } else if (path.includes('/models/')) {
      if (json.parent) model(path, json.parent)
      if (json.parent && json.elements && protocol < SINCE.both) out.push(`${path} has both a parent and elements`)
      for (const o of json.overrides ?? []) model(path, o.model)
      for (const [key, t] of Object.entries(json.textures ?? {})) {
        if (typeof t !== 'string' && protocol < SINCE.sprites) out.push(`${path}: ${key} is no text`)
        const name = t.sprite ?? t
        if (!name.startsWith('#')) need(path, name, 'textures', '.png')
      }
      if (protocol < SINCE.inner) for (const key of inner(json.textures ?? {})) out.push(`${path}: ${key} names a picture through another`)
      if (json.elements && json.gui_light === 'front' && protocol < SINCE.front) out.push(`${path} is lit from the front`)
      for (const e of json.elements ?? []) {
        if (e.shade_direction_override && protocol < SINCE.shade) out.push(`${path}: its light is written the new way`)
        if ([...e.from, ...e.to].some(v => v < -16 || v > 32)) out.push(`${path}: an element is too large`)
        const { angle, axis } = e.rotation ?? { angle: 0, axis: 'x' }
        if (protocol < ANY_ANGLE && (!axis || angle % 22.5 !== 0 || Math.abs(angle) > 45)) out.push(`${path}: an element is turned by ${angle}`)
        for (const f of Object.values(e.faces)) if (!f.texture) out.push(`${path}: a face has no texture`)
      }
    } else if (path.includes('/atlases/')) {
      if (!client.files.has(path)) out.push(`${path} is a list this game doesn't have`)
      for (const { type, resource } of json.sources) {
        if (type === 'single') need(path, resource, 'textures', '.png')
        else out.push(`${path} has a source of the kind ${type}`)
      }
    } else if (path.includes('/items/')) {
      walk(json, (key, value) => { if (key === 'model' || key === 'base') model(path, value) })
      if (protocol < SINCE.shelf && JSON.stringify(json).includes('"on_shelf"')) out.push(`${path} says how it lies on a shelf`)
    } else if (path.includes('/blockstates/')) {
      walk(json, (key, value) => { if (key === 'model') model(path, protocol < 393 ? value.replace(/^(\w+:)?/, '$1block/') : value) })
    }
  }
  return out
}

// A picture painted in one color stands for the gray one.
const plain = drawn => drawn && drawn.replace(new RegExp(`${PAINTED}\\b`, 'g'), '$1')

/** The files of a pack on top of the client's, as resolve of files.js asks for them. */
export class Layers {
  constructor (pack, client) { Object.assign(this, { pack, client }) }

  find (file) {
    const own = file.match(/^(\w+)\/refract:(.*)$/)
    const path = own ? `assets/refract/${own[1]}/${own[2]}` : `assets/minecraft/${file}`
    return [this.pack, this.client].find(j => j.files.has(path))?.readPath(path)
  }

  has (file) { return this.find(file) !== undefined }
  json (file) { return JSON.parse(this.find(file)) }
}

/**
 * Reads the blocks of a finished pack back as the game does, state by state: the topmost file that says
 * something of a state wins, and in one file `variants` wins over `multipart`. Each carrier must be drawn as
 * the newest game draws its look, and every other state as the client draws it. `shown` is match.js's, `list`
 * the client's blocks as minecraft-data has them.
 */
export function strangers (pack, client, newest, shown, list) {
  const out = []
  const known = new Map(list.map(b => [b.name, b]))
  const files = new Layers(pack, client)
  const both = drawer(files, true)
  const [older, newer] = [drawings(client, true), drawings(newest, true)]
  const looks = new Map()
  for (const { block, looks: all } of shown) for (const { look, carrier, how } of all) looks.set(carrier.id, { look: [block.name, look.as ?? look.props], colored: block.facts?.tinted, colors: carrier.facts.tinted, cut: how === 'pieces' && look.parts })
  // What the game colors: faces with a number there. In the text of `drawings` it comes after the turn.
  const gray = drawn => drawn && drawn.replace(/,(\d+),\d+,(\\"[a-z0-9_/]+\\"\])/g, ',$1,null,$2')
  let found = 0
  for (const path of pack.files.keys()) {
    const [, name] = /^assets\/minecraft\/blockstates\/(\w+)\.json$/.exec(path) ?? []
    if (!name) continue
    const block = known.get(name)
    if (!block) { out.push(`${path} is for a block the game doesn't have`); continue }
    const every = [...states(block)]
    const file = JSON.parse(pack.readPath(path))
    for (const key of Object.keys(file.variants ?? {})) {
      const wanted = key ? key.split(',').map(p => p.split('=')) : []
      if (!every.some(([, props]) => wanted.every(([k, v]) => props[k] === v))) out.push(`${path}: the block is never ${key}`)
    }
    for (const [id, props] of every) {
      const said = file.variants ? partsOf({ variants: file.variants }, props) : []
      const parts = said.length || !file.multipart ? said : partsOf({ multipart: file.multipart }, props)
      const drawn = parts.length ? both(parts) : file.multipart ? null : older(name, props)
      const { look, colored, colors, cut } = looks.get(id) ?? {}
      if (look) found++
      // A model in pieces shows dot for dot what the whole one does.
      if (cut) {
        if (dots(files, newest, parts) !== dots(newest, newest, cut, colors && !colored)) out.push(`${path}: ${JSON.stringify(props)} doesn't show ${look[0]} ${JSON.stringify(look[1])} dot for dot`)
        continue
      }
      // Nothing colors a block that has no color, whatever its model says.
      const wanted = !look ? older(name, props) : colors && !colored ? gray(newer(...look)) : newer(...look)
      if (plain(drawn) !== wanted) out.push(`${path}: ${JSON.stringify(props)} isn't drawn as ${look ? `${look[0]} ${JSON.stringify(look[1])}` : 'the client does'}`)
    }
  }
  if (found !== looks.size) out.push(`${looks.size - found} carriers have no file`)
  return out
}

/** The same for 1.8 to 1.12.2, where a file has lines and no states: the pack may say something of a carrier's line only. */
export function oldStrangers (pack, client, newest, shown) {
  const out = []
  const files = new Layers(pack, client)
  const [both, newer] = [drawer(files, true), drawer(newest, true)]
  const looks = new Map(shown.flatMap(({ block, looks }) => looks.map(l => [l.carrier.line, { ...l, name: block.name, colored: block.facts.tinted }])))
  let found = 0
  for (const path of pack.files.keys()) {
    const [, name] = /^assets\/minecraft\/blockstates\/(\w+)\.json$/.exec(path) ?? []
    if (!name) continue
    const { variants, ...more } = JSON.parse(pack.readPath(path))
    if (Object.keys(more).length) out.push(`${path} says more than its lines`)
    for (const variant of Object.keys(variants)) {
      const line = `${name}#${variant}`
      const said = looks.get(line)
      if (!said || !client.json(`blockstates/${name}.json`).variants[variant]) { out.push(`${path}: nothing goes on ${variant}`); continue }
      found++
      const parts = partsOfLine(files, line)
      const { look, how, colored } = said
      const cut = how === 'pieces' || look.parts.length > 1
      const same = cut
        ? together(dots(files, newest, parts, !colored)) === together(dots(newest, newest, look.parts, !colored))
        : plain(both(parts)) === newer(look.parts)
      if (!same) out.push(`${path}: ${variant} isn't drawn as ${said.name} ${JSON.stringify(look.props)}`)
    }
  }
  if (found !== looks.size) out.push(`${looks.size - found} carriers have no line in a file`)
  return out
}

// What `dots` says of several parts, as if they were one.
function together (drawn) {
  const parts = JSON.parse(drawn)
  const [[[turn]]] = parts
  return JSON.stringify([turn, parts.some(([[, flat]]) => flat), parts.flatMap(([[, , all]]) => all).sort()])
}

// The pictures the game makes itself by giving one of its own other colors: armor trims.
function recolored (client) {
  const names = new Set()
  for (const [path] of client.files) {
    if (!/^assets\/minecraft\/atlases\/.*\.json$/.test(path)) continue
    for (const { textures = [], permutations = {}, separator = '_' } of JSON.parse(client.readPath(path)).sources) {
      for (const t of textures) for (const p of Object.keys(permutations)) names.add(`${spread(t)[1]}${separator}${p}`)
    }
  }
  return names
}

// Every text in `json` with its key.
function walk (json, tell) {
  for (const [key, value] of Object.entries(json ?? {})) {
    if (typeof value === 'string') tell(key, value)
    else if (value && typeof value === 'object') walk(value, tell)
  }
}
