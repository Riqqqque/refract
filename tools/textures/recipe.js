// The recipe: what the plugin fetches and how it makes the packs from it, as bytes built into the
// engine. engine/textures/recipe.calx reads it and has the same layout in its comment.
//
// A pack is a list of entries, and each entry says everything its zip needs: name, sizes and CRC. So
// the plugin computes nothing while it puts packs together, and can do it a few entries at a time.
import { createHash } from 'node:crypto'
import { crc32, deflateRawSync } from 'node:zlib'

export class Bytes {
  parts = []
  length = 0
  raw (bytes) { const b = Buffer.from(bytes); this.parts.push(b); this.length += b.length; return this }
  varint (n) {
    const out = []
    for (; n > 127; n = Math.floor(n / 128)) out.push((n % 128) | 128)
    return this.raw([...out, n])
  }

  text (s) { const b = Buffer.from(s, 'utf8'); return this.varint(b.length).raw(b) }
  u32 (n) { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return this.raw(b) }
  done () { return Buffer.concat(this.parts) }
}

const STORED = 0
const DEFLATED = 8

/** What an entry's bytes are: in the recipe itself, or in the plugin's files of what it fetched. */
const HERE = 1
const FETCHED = 2

/**
 * What the packs are made of lies in pieces of at most so many bytes, each a file of the plugin's. It reads one of them at a time and
 * adds what is in it to every pack, because reading everything at each step was most of what a step took.
 */
const PIECE = 84 * 1024
/** How many of them the plugin has numbers for (`making.calx`). */
const MOST_PIECES = 30

const textOf = json => JSON.stringify(json) + '\n'
const keyOf = f => JSON.stringify(f)

/** `file` of the client with `edits` done, as the plugin does them. */
function edited (jar, { file, edits }) {
  const from = jar.read(file)
  const out = []
  let at = 0
  for (const [start, length, by] of edits) {
    // Edits are found in the text, and count its characters.
    if (start < at) throw new Error(`${file}: edits out of order`)
    out.push(from.subarray(at, start), Buffer.from(by, 'utf8'))
    at = start + length
  }
  out.push(from.subarray(at))
  return Buffer.concat(out)
}

/**
 * Lays out what all packs are made of. `packs` are [{ files: Map of path to what files.js makes }];
 * `where` is what `locate` gives for the files they need.
 */
export function plan (jar, where, packs) {
  const texts = new Map()
  const made = new Map()
  const entries = new Map()
  for (const { files } of packs) {
    for (const [path, f] of files) {
      const id = `${path}\0${keyOf(f)}`
      if (entries.has(id)) continue
      if (f.kind === 0) {
        const s = textOf(f.json)
        if (!texts.has(s)) texts.set(s, s)
      } else if (f.kind !== 1 && !made.has(keyOf(f))) made.set(keyOf(f), f)
      entries.set(id, { path, f })
    }
  }
  // Where the plugin keeps each file: `at` among those that go into a pack as they are, and `from` among those it changes.
  const asIs = new Set([...entries.values()].filter(e => e.f.kind === 1).map(e => e.f.file))
  const toChange = new Set([...made.values()].flatMap(f => [f.file, ...(f.pictures ?? []).map(p => p.file), ...(f.more ?? [])]))
  const raw = new Map()
  const pieces = []
  let at = 0
  let from = 0
  let next = 0
  for (const part of where.parts) {
    const files = where.files.slice(next, next += part.files)
    for (const f of files) {
      raw.set(f.name, { ...f, at: asIs.has(f.name) ? at : null, original: toChange.has(f.name) ? from : null })
      if (asIs.has(f.name)) at += f.packed
      if (toChange.has(f.name)) from += f.packed
    }
    const last = pieces.at(-1)
    if (last && at - last.from <= PIECE) Object.assign(last, { to: at, parts: last.parts + 1 })
    else pieces.push({ from: last?.to ?? 0, to: at, parts: 1, changed: 0 })
  }
  return { jar, where, raw, pieces, texts: [...texts.keys()], made: [...made.values()], entries, packs }
}

/** The files `plan` has the plugin change. `bytes` is what those changed by the engine came to. */
export function finish (p, bytes) {
  const made = new Map()
  const pieces = p.pieces.map(piece => ({ ...piece }))
  let at = pieces.at(-1).to
  for (const [i, f] of p.made.entries()) {
    const b = f.kind === 4 ? edited(p.jar, f) : bytes[i]
    if (f.kind === 4 && !b.equals(bytes[i])) throw new Error(`${f.file} is edited in two ways`)
    made.set(keyOf(f), { at, bytes: b })
    at += b.length
    const last = pieces.at(-1)
    if (last.changed && at - last.from <= PIECE) Object.assign(last, { to: at, changed: last.changed + 1 })
    else pieces.push({ from: last.to, to: at, parts: 0, changed: 1 })
  }
  if (pieces.length > MOST_PIECES) throw new Error(`what the packs are made of is in ${pieces.length} pieces, and the plugin has numbers for ${MOST_PIECES}: raise PIECE`)
  return { ...p, pieces, done: made }
}

function rawTable (p) {
  const out = new Bytes().varint(p.where.parts.length)
  for (const part of p.where.parts) out.varint(part.from).varint(part.to - part.from).varint(part.files).raw(Buffer.from(part.sha256, 'hex'))
  out.varint(p.where.files.length)
  for (const f of p.where.files) {
    if (f.method !== STORED && f.method !== DEFLATED) throw new Error(`${f.name} is packed by method ${f.method}`)
    const { at, original } = p.raw.get(f.name)
    out.varint(f.from).varint(f.packed * 4 + (at === null ? 0 : 1) + (original === null ? 0 : 2))
  }
  return out
}

// The files to change: which one, where it is among those that are kept for it, and what to do.
function madeTable (p) {
  const out = new Bytes().varint(p.made.length)
  for (const f of p.made) {
    const place = (to, { original, packed, size, method }) => to.varint(original).varint(packed).varint(size).raw([method])
    const body = place(new Bytes().raw([f.kind]), p.raw.get(f.file))
    if (f.kind === 2) body.raw([f.color >> 16, (f.color >> 8) & 255, f.color & 255])
    if (f.kind === 4) {
      body.varint(f.edits.length)
      let at = 0
      for (const [start, length, by] of f.edits) { body.varint(start - at).varint(length).text(by); at = start + length }
    }
    if (f.kind === 5) {
      body.varint(f.how).varint(f.pictures.length)
      for (const { key, name, file } of f.pictures) place(body.text(key).text(name), file ? p.raw.get(file) : { original: 0, packed: 0, size: 0, method: STORED })
      body.varint(f.more?.length ?? 0)
      for (const file of f.more ?? []) place(body, p.raw.get(file))
    }
    if (f.kind === 6) {
      body.varint(f.how).varint(f.turn).varint(f.grow).varint(f.without).varint(f.more?.length ?? 0)
      for (const [i, file] of (f.more ?? []).entries()) place(body, p.raw.get(file)).varint(f.turns[i][0]).varint(f.turns[i][1])
    }
    out.varint(body.length).raw(body.done())
  }
  return out
}

/** An entry of a pack as its zip needs it, and its bytes. */
function zipped (p, { path, f }, texts) {
  if (f.kind === 0) return { path, ...texts.get(textOf(f.json)), in: HERE }
  if (f.kind === 1) {
    const r = p.raw.get(f.file)
    return { path, in: FETCHED, method: r.method, at: r.at, packed: r.packed, size: r.size, crc: r.crc, bytes: p.jar.bytes.subarray(r.from, r.from + r.packed) }
  }
  const { at, bytes } = p.done.get(keyOf(f))
  return { path, in: FETCHED, method: STORED, at, packed: bytes.length, size: bytes.length, crc: crc32(bytes), bytes }
}

// The order in every pack: as the bytes lie in the pieces, and then what is in the recipe itself. One place can have several names.
const byPlace = (a, b) => a.in !== b.in ? b.in - a.in : a.at - b.at || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)

/**
 * The recipe, and each pack's SHA-1 and size.
 *
 * Until `finish` has the changed files' bytes only the first tables are there, which is all the
 * engine needs to make them.
 */
export function recipe (p) {
  const first = rawTable(p)
  const second = madeTable(p)
  const texts = new Map()
  const packed = new Bytes()
  for (const s of p.done ? p.texts : []) {
    const plain = Buffer.from(s, 'utf8')
    const small = deflateRawSync(plain, { level: 9 })
    const bytes = small.length < plain.length ? small : plain
    texts.set(s, { at: packed.length, method: bytes === small ? DEFLATED : STORED, packed: bytes.length, size: plain.length, crc: crc32(plain), bytes })
    packed.raw(bytes)
  }
  const entries = p.done ? [...p.entries].map(([id, e]) => ({ id, ...zipped(p, e, texts) })).sort(byPlace) : []
  const number = new Map(entries.map((e, i) => [e.id, i]))
  const index = new Bytes()
  const table = new Bytes()
  for (const e of entries) {
    index.u32(table.length)
    table.raw([e.in === HERE ? e.method | 1 : e.method]).varint(e.at).varint(e.packed).varint(e.size).u32(e.crc).text(e.path)
  }
  // Which piece an entry's bytes are in. What is in the recipe itself counts as one more.
  const pieceOf = e => e.in === HERE ? p.pieces.length : p.pieces.findIndex(piece => e.at >= piece.from && e.at + e.packed <= piece.to)
  const lists = new Bytes().varint(p.done ? p.packs.length : 0)
  const places = new Bytes()
  const packs = []
  for (const { files } of p.done ? p.packs : []) {
    const own = [...files].map(([path, f]) => number.get(`${path}\0${keyOf(f)}`)).sort((a, b) => a - b)
    const from = Array.from({ length: p.pieces.length + 1 }, () => [])
    for (const n of own) from[pieceOf(entries[n])].push(n)
    for (const some of from) {
      places.u32(lists.length)
      lists.varint(some.length)
      some.forEach((n, i) => lists.varint(i ? n - some[i - 1] : n))
    }
    packs.push(measure(own.map(n => entries[n])))
  }
  const head = new Bytes().raw('RFTX').raw([5]).text(p.where.version).text(p.where.url)
  const pieces = new Bytes().varint(p.pieces.length)
  for (const { from, to, parts, changed } of p.pieces) pieces.varint(to - from).varint(parts).varint(changed)
  pieces.raw(places.done())
  const sections = [first, second, index, table, packed, lists, pieces]
  // Where each section starts, counted from the start of the recipe.
  let at = head.length + 4 * sections.length
  for (const s of sections) { head.u32(at); at += s.length }
  for (const s of sections) head.raw(s.done())
  return { bytes: head.done(), packs, entries: entries.length, pieces: p.pieces.map(piece => piece.to - piece.from) }
}

// The zip of a pack, for its size and SHA-1. engine/textures/zip.calx writes the same.
function measure (entries) {
  const hash = createHash('sha1')
  const central = []
  let at = 0
  for (const e of entries) {
    const name = Buffer.from(e.path, 'utf8')
    const common = Buffer.alloc(26)
    common.writeUInt16LE(e.method === STORED ? 10 : 20, 0)
    common.writeUInt16LE(e.method, 4)
    common.writeUInt16LE(0x21, 8)
    common.writeUInt32LE(e.crc, 10)
    common.writeUInt32LE(e.packed, 14)
    common.writeUInt32LE(e.size, 18)
    common.writeUInt16LE(name.length, 22)
    const start = Buffer.from('PK\x03\x04', 'latin1')
    for (const b of [start, common, name, e.bytes]) hash.update(b)
    const rest = Buffer.alloc(14)
    rest.writeUInt32LE(at, 10)
    central.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, rest, name)
    at += 30 + name.length + e.packed
  }
  const list = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.write('PK\x05\x06', 'latin1')
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(list.length, 12)
  end.writeUInt32LE(at, 16)
  hash.update(list).update(end)
  return { sha1: hash.digest('hex'), size: at + list.length + end.length, files: entries.length }
}
