// Runs one step on its own and compares what each packet means before and after.
//
// Every case of `casesFor` goes through `xlate`, after the packets that bring a player into the
// world. Each field of the input is then looked for in the output: by its meaning
// (lib/semantic-fields.js) when it has one, by its place and value when it hasn't. A field whose
// values all give the same output is lost, and an output field that never changes is made up:
// the two halves of something that moved to another packet, or that nobody carries over.

import fs from 'node:fs'
import path from 'node:path'
import { packetTable, parsePacket } from './protocol.js'
import { casesFor, leavesOf } from './semantic-cases.js'
import { meaningOf } from './semantic-fields.js'
import { prelude, runBoth, TO_CLIENT, TO_SERVER } from './semantic-prelude.js'
import { blockStates, enumNames, registry, tableNames } from './semantics.js'
import { repoRoot } from './paths.js'

// Types whose every part is explored in one packet of a state and bound, and plain in the others.
const SHARED = [
  ['set_slot', ['slot', 'Slot', 'ItemStackTemplate']],
  ['set_creative_slot', ['slot', 'Slot', 'UntrustedSlot']],
  ['window_click', ['HashedSlot']],
  ['world_particles', ['Particle', 'particleData', 'particle']],
  ['entity_metadata', ['entityMetadata']],
  ['recipe_book_add', ['RecipeDisplay', 'SlotDisplay']]
]
// Packets after which a side is in another state, or gone.
const ENDS = /^(finish_configuration|start_configuration|configuration_acknowledged|success|login_acknowledged|disconnect|kick_disconnect|login_start|encryption_begin|key|transfer|compress|set_compression|setup_compression|apply_options|options_applied)$/

const plainName = n => String(n).replace(/^minecraft:/, '').toLowerCase()

// --- renames, from the reviewed list the mapping tables are made with

const REGISTRY_RULES = { 'worldgen/biome': 'biome', mob_effect: 'effect', particle_type: 'particle', sound_event: 'sound' }
let renames = null
let back = null
function readRenames () {
  if (!renames) {
    renames = new Map()
    back = new Map()
    const text = fs.readFileSync(path.join(repoRoot(), 'tools', 'datagen', 'mappings', 'renames.txt'), 'utf8')
    for (const line of text.split('\n')) {
      const m = /^rename s0*(\d+)_0*(\d+) (\S+) (\S+) (\S+)/.exec(line)
      if (!m) continue
      for (const r of m[3].split(',')) {
        renames.set(`${m[1]} ${r} ${plainName(m[4])}`, plainName(m[5]))
        back.set(`${m[1]} ${r} ${plainName(m[5])}`, plainName(m[4]))
      }
    }
  }
}
const inTable = (table, reg, lo, name) => {
  const rule = REGISTRY_RULES[reg] ?? reg
  return table.get(`${lo} ${rule} ${name}`) ?? (rule === 'item' ? table.get(`${lo} block ${name}`) : undefined) ?? name
}
function renamed (reg, lo, name) {
  readRenames()
  return inTable(renames, reg, lo, name)
}
/** What `lo` calls the thing the next version calls `name`. */
export function before (reg, lo, name) {
  readRenames()
  return inTable(back, reg, lo, name)
}

// --- names of numbers

/**
 * The names a meaning gives to numbers in one version: `{ name(raw), all, has(name), kind }`, or
 * null when it isn't a list of names.
 */
const NAMES = new Map()
export function names (version, meaning) {
  const key = `${version.protocol} ${meaning}`
  if (!NAMES.has(key)) {
    const made = readNames(version, meaning)
    if (made) made.ids = new Map(made.all.map(([i, n]) => [n, i]))
    NAMES.set(key, made)
  }
  return NAMES.get(key)
}

function readNames (version, meaning) {
  const p = version.protocol
  const cut = meaning.indexOf(':')
  const kind = cut < 0 ? meaning : meaning.slice(0, cut)
  let key = meaning.slice(cut + 1)
  if (kind === 'enum' || kind === 'bits') {
    let list
    try { list = enumNames(key, p) } catch { list = null }
    if (!list) { try { const t = tableNames(key, p); list = t && Object.assign([], t) } catch { list = null } }
    if (!list) return null
    const all = list.map((n, i) => [i, plainName(n)]).filter(e => e)
    return { kind, all, name: raw => list[raw] === undefined ? undefined : plainName(list[raw]) }
  }
  if (kind === 'table') {
    const t = tableNames(key, p)
    return t && { kind, all: Object.entries(t).map(([i, n]) => [Number(i), plainName(n)]), name: raw => t[raw] === undefined ? undefined : plainName(t[raw]) }
  }
  if (kind === 'reg') {
    const plus = key.endsWith('+1') ? 1 : 0
    if (plus) key = key.slice(0, -2)
    const r = registry(key, p)
    // Before 1.13 an item in a slot is its number and a damage value; the number is compared here.
    return r && { kind, registry: key, all: [...r].map(([i, n]) => [i + plus, plainName(n)]), name: raw => plus && raw === 0 ? '(none)' : r.has(raw - plus) ? plainName(r.get(raw - plus)) : undefined }
  }
  if (kind === 'state') {
    const s = p >= 393 && blockStates(p)
    return s && { kind, registry: 'state', all: s.map((n, i) => [i, n]), name: raw => s[raw] }
  }
  return null
}

// Up to `n` IDs that would go wrong if the number were passed on: those whose number means
// something else on the other side first, then those the other side lacks, then a few others.
function pick (from, to, same, n) {
  if (from.all.length <= n) return from.all.map(e => e[0])
  const there = to?.ids
  const moved = []; const missing = []; const rest = []
  for (const [i, name] of from.all) {
    if (name === undefined) continue
    const other = there?.get(same(name))
    if (there && other === undefined) missing.push(i)
    else if (there && other !== i) moved.push(i)
    else rest.push(i)
  }
  const spread = (list, k) => list.length <= k ? list : Array.from({ length: k }, (_, j) => list[Math.floor(j * (list.length - 1) / Math.max(1, k - 1))])
  const out = [...spread(rest, 4), ...spread(moved, Math.floor(n / 2)), ...spread(missing, Math.floor(n / 2) - 4)]
  return out.length ? out : from.all.slice(0, n).map(e => e[0])
}

// --- one direction of one step

export async function sweep (xlate, from, to, state, direction, { samples = 40, only = null } = {}) {
  const table = packetTable(from, state, direction)
  const target = packetTable(to, state, direction)
  const [lo, hi] = from.protocol < to.protocol ? [from.protocol, to.protocol] : [to.protocol, from.protocol]
  const up = from.protocol < to.protocol
  const rows = []

  // The same name on the other side.
  const same = reg => name => up ? renamed(reg, lo, name) : before(reg, lo, name)

  const hintsFor = packet => (path, type) => {
    const meaning = meaningOf(from.protocol, state, direction, packet, path)
    if (!meaning) {
      if (type === 'string' && /json|text|title|reason|message|name$|prefix|suffix|content/i.test(path) && !/plainMessage|team|scoreName|objectiveName/.test(path)) return ['{"text":"refract"}']
      return null
    }
    if (type === 'array') return null
    const mine = names(from, meaning)
    if (!mine) return null
    if (mine.kind === 'bits') return [...mine.all.map(([i]) => 2 ** i), 0]
    const theirs = names(to, meaning)
    if (type === 'string') return null
    return pick(mine, theirs, same(mine.registry), mine.registry ? samples : 200)
  }

  const cases = []
  for (const name of table.byName.keys()) {
    if (only && !only.test(name)) continue
    const plain = new Set(SHARED.filter(([owner]) => owner !== name && table.byName.has(owner)).flatMap(e => e[1]))
    const made = casesFor(from, state, direction, name, hintsFor(name), { plain, limit: 20000 })
    const row = { packet: name, all: made.cases, cases: made.cases.length, unmade: made.failures, fields: new Map(), dropped: 0, failed: new Map(), sent: new Map(), exists: target.byName.has(name) }
    rows.push(row)
    for (const c of made.cases) cases.push(Object.assign(c, { row, name }))
  }

  const [server, client] = direction === 'toClient' ? [from, to] : [to, from]
  const way = direction === 'toClient' ? TO_CLIENT : TO_SERVER
  const start = state === 'play' ? await prelude(xlate, server.protocol, client.protocol) : { start: state, packets: [] }
  const go = async list => {
    const r = await runBoth(xlate, server.protocol, client.protocol, start.start, [...start.packets, ...list.map(c => ({ way, payload: c.payload }))])
    list.forEach((c, i) => Object.assign(c, r[start.packets.length + i]))
  }
  await go(cases.filter(c => !ENDS.test(c.name)))
  const alone = cases.filter(c => ENDS.test(c.name))
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let c; (c = alone.shift());) await go([c])
  }))
  for (const c of cases) compare(c, { from, to, state, direction, same })
  for (const row of rows) weigh(row, { from, to, state, direction, target })
  rows.never = [...target.byName.keys()].filter(n => !only && !rows.some(r => r.sent.has(n)))
  return rows
}

// Which fields have an effect, and which output fields nothing has an effect on.
function weigh (row, { from, state, direction, target }) {
  const text = c => c.out.map(o => `${o.way}${o.payload.toString('hex')}`).join()
  const plain = row.all[0]
  if (!plain) return
  row.lost = []
  const byPlace = new Map()
  for (const c of row.all.slice(1)) {
    if (!byPlace.has(c.at)) byPlace.set(c.at, [])
    byPlace.get(c.at).push(c)
  }
  // A case is compared with the one it was made from, the same but for the last place.
  for (const [at, list] of byPlace) {
    const alike = list.every(c => c.problems.length ? false : text(c) === text(c.base ?? plain))
    if (alike && list.some(c => (c.base ?? plain).out.length)) row.lost.push(at)
  }
  const mine = new Set(row.fields.keys())
  const seen = new Map()
  for (const c of row.all) {
    for (const o of c.read ?? []) {
      for (const l of o.leaves) {
        if (l.type === 'absent') continue
        const k = `${o.name} ${l.path}`
        if (!seen.has(k)) seen.set(k, new Set())
        seen.get(k).add(show(l.raw ?? l.value))
      }
    }
  }
  row.madeUp = [...seen].filter(([k, v]) => v.size === 1 && !(k.startsWith(row.packet + ' ') && mine.has(k.slice(row.packet.length + 1)))).map(([k, v]) => `${k}=${[...v][0]}`)
  void from; void state; void direction; void target
}

function compare (c, { from, to, state, direction, same }) {
  const row = c.row
  for (const p of c.problems) {
    if (p.kind === 'unhandled') { row.unhandled = true; continue }
    const m = `${p.kind}: ${p.message}`.replace(/\d+/g, 'N')
    if (!row.failed.has(m)) row.failed.set(m, `${c.at}=${show(c.pick)}: ${p.message}`)
  }
  const forward = direction === 'toClient' ? TO_CLIENT : TO_SERVER
  const out = c.out.filter(o => o.way === forward).map(o => parsePacket(to, state, direction, o.payload))
  for (const o of c.out) if (o.way !== forward) row.answers = (row.answers ?? 0) + 1
  c.read = []
  for (const o of out) {
    row.sent.set(o.name, (row.sent.get(o.name) ?? 0) + 1)
    if (!o.consumed) row.failed.set(`unreadable ${o.name}: ${o.error}`.replace(/\d+/g, 'N'), `${c.at}=${show(c.pick)}: ${o.error}`)
  }
  if (!out.length) {
    if (!c.problems.some(p => p.kind !== 'unhandled')) {
      row.dropped++
      row.dropsAt ??= new Map()
      const at = c.at || '(plain)'
      if (!row.dropsAt.has(at)) row.dropsAt.set(at, [])
      row.dropsAt.get(at).push(c.pick)
    }
    return
  }
  const there = new Map()
  for (const o of out) {
    if (!o.parsed) continue
    const leaves = leavesOf(to, state, direction, o.name, o.data)
    c.read.push({ name: o.name, leaves })
    for (const l of leaves) {
      const meaning = meaningOf(to.protocol, state, direction, o.name, l.path)
      const keys = [`${o.name === c.name ? '' : o.name + ' '}${l.path}`]
      if (meaning && /^(enum|bits|table|reg|state)/.test(meaning)) keys.push(meaning.replace('+1', ''))
      for (const k of keys) {
        if (!there.has(k)) there.set(k, [])
        there.get(k).push({ ...l, meaning })
      }
    }
  }
  const used = new Map()
  for (const l of leavesOf(from, state, direction, c.name, c.data)) {
    if (l.type === 'absent') continue
    const meaning = meaningOf(from.protocol, state, direction, c.name, l.path)
    let field = row.fields.get(l.path)
    if (!field) row.fields.set(l.path, field = { meaning, same: 0, gone: 0, changed: new Map() })
    let list = there.get(l.path)
    let key = l.path
    if (!list && meaning) { key = meaning.replace('+1', ''); list = there.get(key) }
    const i = used.get(key) ?? 0
    used.set(key, i + 1)
    const o = list?.[Math.min(i, list.length - 1)]
    if (!o) { field.gone++; continue }
    const mine = meaning && names(from, meaning)
    if (mine && typeof l.raw !== 'undefined') {
      const theirs = o.meaning && names(to, o.meaning)
      const [a, b] = [Number(l.raw), Number(o.raw ?? o.value)]
      if (mine.kind === 'bits') {
        const set = (n, v) => n.all.filter(([k]) => Math.floor(v / 2 ** k) % 2 === 1).map(e => e[1])
        const want = set(mine, a); const got = theirs ? set(theirs, b) : [String(b)]
        const known = theirs ? want.filter(n => theirs.ids.has(n)) : want
        note(field, known.join() === got.join() ? 'same' : 'wrong', want.join('+') || 'none', got.join('+') || 'none')
        continue
      }
      const want = mine.name(a)
      const got = theirs?.name(b)
      const there = theirs && want !== undefined && theirs.ids.has(same(mine.registry)(want))
      if (want === undefined) note(field, 'odd', a, got ?? b)
      else if (got === undefined) note(field, 'invalid', `${want} (${a})`, b)
      else if (got === want || got === same(mine.registry)(want)) field.same++
      else note(field, there ? 'wrong' : 'standin', `${want} (${a})`, `${got} (${b})`)
      continue
    }
    const [a, b] = [show(l.raw ?? l.value), show(o.raw ?? o.value)]
    if (a === b) field.same++
    else note(field, 'changed', a, b)
  }
}

function note (field, kind, a, b) {
  if (kind === 'same') { field.same++; return }
  const k = `${kind}: ${a} -> ${b}`
  field.changed.set(k, (field.changed.get(k) ?? 0) + 1)
}

export function show (v) {
  if (v === null || v === undefined) return 'none'
  if (typeof v === 'bigint') return String(v)
  if (typeof v === 'number') return String(Math.fround(v) === v ? v : Math.round(v * 1e6) / 1e6)
  if (typeof v === 'string') return v.length > 40 ? v.slice(0, 37) + '...' : v
  return JSON.stringify(v, (k, x) => typeof x === 'bigint' ? String(x) : x).slice(0, 60)
}
