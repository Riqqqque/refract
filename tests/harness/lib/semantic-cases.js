// Packets built from a version's schema one decision at a time, and the leaves of a parsed packet.
//
// `lib/synth.js` makes random packets, which exercise layout. Here every packet differs from a
// plain one in a single place: one enum constant, one registry ID, one option left out, one flag.
// So when a step changes the meaning of a field, the case says which value of which field.

import { packetTable, parsePacket, serializePacket } from './protocol.js'

const MAX_DEPTH = 22
const NUMBERS = new Set(['i8', 'u8', 'i16', 'u16', 'i32', 'u32', 'varint', 'varlong', 'i64', 'u64', 'f32', 'f64'])
const WIDE = new Set(['i64', 'u64'])

function subst (def, args) {
  if (typeof def === 'string') return def.startsWith('$') && args && def.slice(1) in args ? args[def.slice(1)] : def
  if (Array.isArray(def)) return def.map(d => subst(d, args))
  if (def && typeof def === 'object') return Object.fromEntries(Object.entries(def).map(([k, v]) => [k, subst(v, args)]))
  return def
}

/** A reference such as `../action/add_player`, looked up from the object a switch sits in. */
function lookup (scope, path) {
  const parts = String(path).split('/')
  let s = scope
  let i = 0
  while (parts[i] === '..') { s = s?.parent; i++ }
  let v = s?.obj
  for (; i < parts.length; i++) v = v == null ? undefined : v[parts[i]]
  return v
}

const join = (path, name) => path ? `${path}.${name}` : name
const isNumeric = v => /^-?\d+$/.test(String(v))
const flagNames = args => Array.isArray(args.flags) ? args.flags : Object.keys(args.flags)
const flagBit = (args, name) => Array.isArray(args.flags) ? args.flags.indexOf(name) : Math.log2(args.flags[name])

/**
 * Walks a type along with a value, calling `leaf({ path, type, value, raw })` for every value
 * that isn't a container. `raw` is the number on the wire where there is one.
 */
export function visit (types, type, value, leaf, path = '', scope = null, depth = 0) {
  if (depth > 60) return
  if (typeof type === 'string') {
    const def = types[type]
    if (type === 'void') return
    if (NUMBERS.has(type)) return leaf({ path, type, value, raw: typeof value === 'bigint' ? value : value })
    if (def === undefined || def === 'native') return leaf({ path, type, value })
    return visit(types, def, value, leaf, path, scope, depth + 1)
  }
  const [name, args] = type
  switch (name) {
    case 'container': {
      const me = { parent: scope, obj: value ?? {} }
      for (const f of args) {
        if (f.anon) visit(types, f.type, value, leaf, path, me, depth + 1)
        else visit(types, f.type, value?.[f.name], leaf, join(path, f.name), me, depth + 1)
      }
      return
    }
    case 'switch': {
      const v = args.compareToValue !== undefined ? args.compareToValue : lookup(scope, args.compareTo)
      const branch = args.fields?.[String(v)] ?? args.default ?? 'void'
      const label = typeof v === 'string' && !isNumeric(v) ? `<${v}>` : ''
      return visit(types, branch, value, leaf, path + label, scope, depth + 1)
    }
    case 'option':
      if (value === undefined || value === null) return leaf({ path, type: 'absent', value: null })
      return visit(types, args, value, leaf, path, scope, depth + 1)
    case 'array':
    case 'topBitSetTerminatedArray':
    case 'entityMetadataLoop':
      for (const v of value ?? []) visit(types, args.type, v, leaf, path + '[]', scope, depth + 1)
      return
    case 'count': return
    case 'mapper': {
      const hit = Object.entries(args.mappings).find(([, n]) => String(n) === String(value))
      return leaf({ path, type: 'mapper', value, raw: hit ? Number(hit[0]) : undefined })
    }
    case 'pstring': return leaf({ path, type: 'string', value })
    case 'buffer': return leaf({ path, type: 'buffer', value: value?.toString('hex') })
    case 'bitfield':
      for (const f of args) leaf({ path: join(path, f.name), type: 'bits', value: value?.[f.name], raw: value?.[f.name] })
      return
    case 'bitflags': {
      let raw = 0
      for (const n of flagNames(args)) if (value?.[n]) raw += 2 ** flagBit(args, n)
      return leaf({ path, type: 'flags', value: raw, raw })
    }
    case 'registryEntryHolder':
      if (value?.[args.baseName] != null) return leaf({ path: join(path, args.baseName), type: 'holder', value: value[args.baseName], raw: value[args.baseName] })
      return visit(types, args.otherwise.type, value?.[args.otherwise.name], leaf, join(path, '~' + args.otherwise.name), scope, depth + 1)
    case 'registryEntryHolderSet':
      if (value?.[args.base.name] != null) return visit(types, args.base.type, value[args.base.name], leaf, join(path, args.base.name), scope, depth + 1)
      for (const v of value?.[args.otherwise.name] ?? []) visit(types, args.otherwise.type, v, leaf, join(path, args.otherwise.name) + '[]', scope, depth + 1)
      return
  }
  const def = types[name]
  if (def === undefined || def === 'native') return leaf({ path, type: name, value })
  return visit(types, subst(def, args || {}), value, leaf, path, scope, depth + 1)
}

const schemas = new Map()
function schema (version, state, direction) {
  const key = `${version.protocol} ${state} ${direction}`
  if (!schemas.has(key)) {
    const table = packetTable(version, state, direction)
    schemas.set(key, { table, types: { ...version.protocolJson.types, ...table.types } })
  }
  return schemas.get(key)
}

/** The leaves of a parsed packet, in order. */
export function leavesOf (version, state, direction, name, data) {
  const { table, types } = schema(version, state, direction)
  const out = []
  visit(types, table.paramTypes.get(name), data, l => out.push(l))
  return out
}

/** Builds one value for a type, taking each decision from `force` or the plain default. */
class Builder {
  constructor (types, force, hints, plain) {
    this.types = types
    this.force = force
    this.hints = hints
    this.plain = plain
    this.points = []
    this.inside = new Map()
    this.frozen = 0
  }

  // `choices` are what this place could be; the first is the plain one.
  choose (path, choices, from = '') {
    if (!this.frozen || /(itemId|blockId)$/.test(path)) this.points.push({ path: path + from, choices })
    const key = path + from
    return this.force.has(key) ? this.force.get(key) : choices[0]
  }

  // Keys of switches among the later fields that look at the field `name`.
  keysFor (fields, name) {
    const keys = new Set()
    const scan = (type, level, depth) => {
      if (depth > 9 || type == null) return
      if (typeof type === 'string') {
        const def = this.types[type]
        if (Array.isArray(def) && def[0] === 'switch') scan(def, level, depth + 1)
        return
      }
      const [n, a] = type
      if (n === 'switch') {
        if (a.compareTo) {
          const parts = String(a.compareTo).split('/')
          const ups = parts.filter(p => p === '..').length
          if (ups === level && parts[ups] === name && parts.length === ups + 1) for (const k of Object.keys(a.fields || {})) keys.add(k)
        }
        for (const t of Object.values(a.fields || {})) scan(t, level, depth + 1)
        if (a.default) scan(a.default, level, depth + 1)
      } else if (n === 'container') {
        for (const f of a) scan(f.type, f.anon ? level : level + 1, depth + 1)
      } else if (n === 'option') scan(a, level, depth + 1)
      else if (n === 'array') scan(a.type, level, depth + 1)
      else if (Array.isArray(this.types[n]) && a && typeof a === 'object') scan(subst(this.types[n], a), level, depth + 1)
    }
    for (const f of fields) scan(f.type, f.anon ? 0 : 1, 0)
    // A field the container reads directly compares with no `..`: level 0.
    for (const f of fields) if (!f.anon) scanDirect(f.type)
    function scanDirect (type) {
      if (!Array.isArray(type)) return
      if (type[0] === 'switch' && type[1].compareTo === name) for (const k of Object.keys(type[1].fields || {})) keys.add(k)
      if (type[0] === 'option') scanDirect(type[1])
      if (type[0] === 'switch') { for (const t of Object.values(type[1].fields || {})) scanDirect(t) }
    }
    return keys
  }

  build (type, path, scope, depth, keys = null) {
    if (depth > MAX_DEPTH) throw new Error(`too deep at ${path}`)
    if (typeof type === 'string') {
      if (type === 'void') return undefined
      const hint = Array.isArray(this.types[type]) ? null : this.hints(path, type)
      if (hint) return this.choose(path, hint)
      if (NUMBERS.has(type)) {
        let choices = [1, 2, 0]
        if (keys?.size) choices = [...keys].filter(isNumeric).map(Number)
        else if (type === 'f32' || type === 'f64') choices = [0.5, -0.25, 1]
        const v = this.choose(path, choices)
        return WIDE.has(type) ? BigInt(v) : v
      }
      switch (type) {
        case 'bool': return this.choose(path, [true, false])
        case 'string': return this.choose(path, (keys?.size ? [...keys] : this.hints(path, type)) ?? ['minecraft:stone'])
        case 'UUID': return '00112233-4455-6677-8899-aabbccddeeff'
        case 'restBuffer': return Buffer.alloc(0)
        case 'nbt': return { type: 'compound', name: '', value: {} }
        case 'anonymousNbt': return { type: 'compound', value: {} }
        case 'optionalNbt': case 'anonOptionalNbt': return undefined
        case 'lpVec3': return { x: 0.5, y: -0.5, z: 1 }
      }
      const def = this.types[type]
      if (def === undefined || def === 'native') throw new Error(`no builder for ${type}`)
      // A shared type is explored in one packet, and a recursive one on its first level.
      const nested = this.inside.get(type) ?? 0
      const freeze = this.plain.has(type) || nested > 0
      this.inside.set(type, nested + 1)
      if (freeze) this.frozen++
      try {
        return this.build(def, path, scope, depth + 1, keys)
      } finally {
        this.inside.set(type, nested)
        if (freeze) this.frozen--
      }
    }
    const [name, args] = type
    switch (name) {
      case 'container': {
        const obj = {}
        const me = { parent: scope, obj }
        for (const f of args) {
          if (f.anon) {
            const inner = this.build(f.type, path, me, depth + 1)
            if (inner && typeof inner === 'object' && !Array.isArray(inner)) Object.assign(obj, inner)
          } else {
            const v = this.build(f.type, join(path, f.name), me, depth + 1, this.keysFor(args, f.name))
            if (v !== undefined || !(f.name in obj)) obj[f.name] = v
          }
        }
        return obj
      }
      case 'switch': {
        const v = args.compareToValue !== undefined ? args.compareToValue : lookup(scope, args.compareTo)
        const branch = args.fields?.[String(v)] ?? args.default ?? 'void'
        const label = typeof v === 'string' && !isNumeric(v) ? `<${v}>` : ''
        return this.build(branch, path + label, scope, depth + 1)
      }
      case 'option': {
        const deep = depth > MAX_DEPTH - 8
        return this.choose(path, deep ? [false] : [true, false], '?') ? this.build(args, path, scope, depth + 1) : undefined
      }
      case 'array': {
        const fixed = typeof args.count === 'number' ? args.count : null
        const deep = depth > MAX_DEPTH - 8
        const n = fixed ?? this.choose(path, this.hints(path, 'array') ?? (deep ? [0] : [1, 0, 2]), '#')
        const out = []
        for (let i = 0; i < n; i++) out.push(this.build(args.type, path + '[]', scope, depth + 1))
        if (typeof args.count === 'string') {
          const target = scope && String(args.count).split('/').length === 1 ? scope.obj : null
          if (target) target[args.count] = n
        }
        return out
      }
      case 'topBitSetTerminatedArray':
        return [this.build(args.type, path + '[]', scope, depth + 1)]
      case 'entityMetadataLoop':
        return Array.from({ length: this.choose(path, [1, 0], '#') }, () => this.build(args.type, path + '[]', scope, depth + 1))
      case 'count': return undefined
      case 'mapper': {
        const hint = this.hints(path, 'mapper')
        const all = Object.values(args.mappings)
        const byRaw = raw => args.mappings[raw] ?? args.mappings['0x' + raw.toString(16).padStart(2, '0')]
        return this.choose(path, hint ? hint.map(byRaw).filter(v => v !== undefined) : all)
      }
      case 'pstring': return this.choose(path, this.hints(path, 'string') ?? (keys?.size ? [...keys] : ['minecraft:stone']))
      case 'buffer': return this.hints(path, 'buffer')?.[0] ?? Buffer.alloc(typeof args.count === 'number' ? args.count : 0)
      case 'bitfield': {
        const o = {}
        for (const f of args) o[f.name] = this.choose(join(path, f.name), this.hints(join(path, f.name), 'bits') ?? (f.size === 1 ? [0, 1] : [1, 0, 2 ** Math.min(f.size - (f.signed ? 1 : 0), 7) - 1]))
        return o
      }
      case 'bitflags': {
        const names = flagNames(args)
        const pick = this.choose(path, ['none', 'all', ...names])
        const o = {}
        for (const n of names) o[n] = pick === 'all' || pick === n
        return o
      }
      case 'registryEntryHolder':
        if (this.choose(path, ['id', 'inline'], '@') === 'id') {
          return { [args.baseName]: this.choose(join(path, args.baseName), this.hints(join(path, args.baseName), 'holder') ?? [1, 0, 2]) }
        }
        return { [args.otherwise.name]: this.build(args.otherwise.type, join(path, '~' + args.otherwise.name), scope, depth + 1) }
      case 'registryEntryHolderSet':
        if (this.choose(path, ['ids', 'tag'], '@') === 'tag') return { [args.base.name]: this.build(args.base.type, join(path, args.base.name), scope, depth + 1) }
        return { [args.otherwise.name]: [this.build(args.otherwise.type, join(path, args.otherwise.name) + '[]', scope, depth + 1)] }
      case 'optionalNbtType': return this.build(args.tagType, path, scope, depth + 1)
    }
    const def = this.types[name]
    if (def === undefined || def === 'native') throw new Error(`no builder for ${name}`)
    return this.build(subst(def, args || {}), path, scope, depth + 1, keys)
  }
}

/**
 * Every packet of `name` that differs from the plain one in one place, as
 * `{ at, pick, payload, data, base }`, `base` being the case it is a variation of, and the places no packet could be made for. `hints(path, type)` gives
 * the values to try at a leaf, plain one first, or null for the default. The named types in `plain`
 * get their plain value only, with every item ID tried.
 */
export function casesFor (version, state, direction, name, hints, { limit = 6000, plain = new Set() } = {}) {
  const { table, types } = schema(version, state, direction)
  const body = table.paramTypes.get(name)
  const cases = []
  const failures = new Map()
  const seen = new Set()
  const queue = [{ force: new Map(), at: '', pick: '', base: null }]
  while (queue.length && cases.length < limit) {
    const { force, at, pick, base } = queue.shift()
    const b = new Builder(types, force, hints, plain)
    let payload = null
    let made = null
    try {
      const params = b.build(body, '', null, 0)
      payload = serializePacket(version, state, direction, name, params ?? {})
      const back = parsePacket(version, state, direction, payload)
      if (!back.consumed) throw new Error(`parse back: ${back.error}`)
      made = { at, pick, payload, data: back.data, base }
      cases.push(made)
    } catch (e) {
      failures.set(`${at}=${String(pick)}`, e.message)
    }
    for (const { path, choices } of b.points) {
      if (seen.has(path)) continue
      seen.add(path)
      for (const c of choices.slice(1)) queue.push({ force: new Map(force).set(path, c), at: path, pick: c, base: made })
    }
  }
  return { cases, failures, cut: queue.length }
}
