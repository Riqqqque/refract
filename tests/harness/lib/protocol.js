// Parsers and serializers for one version's packets in one state and bound, built the way
// minecraft-protocol builds them (src/transforms/serializer.js), with its own Minecraft types, but
// from a protocol.json we hand it, so supplement versions work too.

import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { ProtoDef } = require('protodef')
const { ProtoDefCompiler } = require('protodef').Compiler
const nbt = require('prismarine-nbt')
const compilerMinecraft = require('minecraft-protocol/src/datatypes/compiler-minecraft')
const interpMinecraft = require('minecraft-protocol/src/datatypes/minecraft')

/** Refract's state names (engine/state.calx) -> minecraft-data's. */
export const STATES = {
  handshake: 'handshaking',
  handshaking: 'handshaking',
  status: 'status',
  login: 'login',
  configuration: 'configuration',
  config: 'configuration',
  play: 'play'
}

/** Refract's bound names -> minecraft-data's direction. */
export const BOUNDS = {
  clientbound: 'toClient',
  toclient: 'toClient',
  serverbound: 'toServer',
  toserver: 'toServer'
}

export function normState (s) {
  const v = STATES[String(s).toLowerCase()]
  if (!v) throw new Error(`unknown state "${s}" (want handshake, status, login, configuration or play)`)
  return v
}

export function normBound (b) {
  const v = BOUNDS[String(b).toLowerCase()]
  if (!v) throw new Error(`unknown bound "${b}" (want clientbound or serverbound)`)
  return v
}

const cache = new Map()
const tables = new WeakMap()

/**
 * The packets of a state and direction: `{ byId, byName, types, paramTypes }`: ID to name, name
 * to ID, the section's type definitions, and each packet name's body type. Empty maps when the version lacks the state.
 * It is made once for each version loaded, as every packet that is read asks for it. Don't change it.
 */
export function packetTable (versionData, state, direction) {
  let made = tables.get(versionData.protocolJson)
  if (!made) tables.set(versionData.protocolJson, made = new Map())
  const name = `${state}:${direction}`
  if (!made.has(name)) made.set(name, tableOf(versionData, state, direction))
  return made.get(name)
}

function tableOf (versionData, state, direction) {
  const section = versionData.protocolJson[state]?.[direction]
  const byId = new Map()
  const byName = new Map()
  const paramTypes = new Map()
  if (!section) return { byId, byName, types: {}, paramTypes }
  const packet = section.types.packet
  // ["container", [{ name: "name", type: ["mapper", { type: "varint", mappings: { "0x00": "x" } }] }, { name: "params", type: ["switch", ...] }]]
  const mappings = packet[1][0].type[1].mappings
  for (const [hex, name] of Object.entries(mappings)) {
    const id = Number(hex)
    byId.set(id, name)
    byName.set(name, id)
  }
  // ["switch", { compareTo: "name", fields: { "<name>": "packet_<name>" or another type } }]
  for (const [name, t] of Object.entries(packet[1][1].type[1].fields || {})) paramTypes.set(name, t)
  return { byId, byName, types: section.types, paramTypes }
}

function key (versionData, state, direction, compiled) {
  return `${versionData.source}:${versionData.dataName}:${state}:${direction}:${compiled ? 'c' : 'i'}`
}

/**
 * A ProtoDef for one state and direction. Compiled by default, as minecraft-protocol's client
 * runs; `compiled: false` gives the interpreter, which some exotic schemas only work with.
 */
export function protoFor (versionData, state, direction, { compiled = true } = {}) {
  const k = key(versionData, state, direction, compiled)
  if (cache.has(k)) return cache.get(k)
  // protodef changes the definitions it's given as it compiles them; the generator must see them
  // as they are on disk, so the compiler gets a copy.
  const protocol = structuredClone(versionData.protocolJson)
  if (!protocol[state]?.[direction]) {
    throw new Error(`${versionData.gameVersion} (${versionData.protocol}) has no ${state} ${direction} packets`)
  }
  let proto
  if (compiled) {
    const compiler = new ProtoDefCompiler()
    compiler.addTypes(compilerMinecraft)
    compiler.addProtocol(protocol, [state, direction])
    nbt.addTypesToCompiler('big', compiler)
    proto = compiler.compileProtoDefSync()
  } else {
    proto = new ProtoDef(false)
    proto.addTypes(interpMinecraft)
    proto.addProtocol(protocol, [state, direction])
    nbt.addTypesToInterperter('big', proto)
  }
  cache.set(k, proto)
  return proto
}

/**
 * Parses one packet's ID and body. Never throws: returns
 * `{ name, parsed, error, consumed, size, data }`. The input is copied first, since some of
 * minecraft-protocol's readers change the buffer they read.
 */
export function parsePacket (versionData, state, direction, payload, opts = {}) {
  const table = packetTable(versionData, state, direction)
  const buf = Buffer.from(payload)
  let idValue = null
  let idSize = 0
  {
    let v = 0; let shift = 0; let pos = 0
    for (;;) {
      if (pos >= buf.length || shift >= 35) { idValue = null; break }
      const b = buf[pos++]
      v |= (b & 0x7f) << shift
      if ((b & 0x80) === 0) { idValue = v; idSize = pos; break }
      shift += 7
    }
  }
  const name = idValue === null ? null : (table.byId.get(idValue) ?? null)
  const result = { id: idValue, name, parsed: false, error: null, consumed: false, size: buf.length, read: 0, data: undefined }
  if (idValue === null) {
    result.error = 'payload has no packet ID'
    return result
  }
  if (name === null) {
    result.error = `no packet with ID 0x${idValue.toString(16).padStart(2, '0')} in ${state} ${direction}`
    return result
  }
  let proto
  try {
    proto = protoFor(versionData, state, direction, opts)
  } catch (e) {
    result.error = `schema did not compile: ${e.message}`
    return result
  }
  try {
    const r = proto.parsePacketBuffer('packet', buf)
    result.parsed = true
    result.read = r.metadata.size
    result.consumed = r.metadata.size === buf.length
    result.data = r.data.params
    if (!result.consumed) {
      result.error = `${buf.length - r.metadata.size} trailing bytes after ${r.metadata.size - idSize} body bytes read`
    }
  } catch (e) {
    result.error = e.message || String(e)
    if (e.partialReadError) result.error = `partial read: ${result.error}`
  }
  return result
}

/** Serializes `{ name, params }` to the ID and body. Throws on a value the schema rejects. */
export function serializePacket (versionData, state, direction, name, params, opts = {}) {
  return written(protoFor(versionData, state, direction, opts), 'packet', { name, params })
}

/**
 * `value` as `proto` writes a `type`. Not `createPacketBuffer`: it writes into Buffer.allocUnsafe, and minecraft-protocol's
 * registryEntryHolder writer steps over its 0 byte instead of writing it, so the bytes would depend on what was in memory.
 */
export function written (proto, type, value) {
  const buf = Buffer.alloc(proto.sizeOf(value, type))
  proto.write(value, buf, 0, type)
  return buf
}

/**
 * `payloads` for `version` without what Refract asks the client behind a change of a slot, for a sweep that wants one
 * packet for one: a ping for 1.17 (docs/steps/notes/s755_756.md), and up to 1.16.5 a `transaction` that wasn't accepted,
 * on window 0 (engine/steady.calx).
 */
export function withoutPings (version, payloads) {
  const { protocol } = version
  if (protocol > 755) return payloads
  const asked = packetTable(version, 'play', 'toClient').byName.get(protocol === 755 ? 'ping' : 'transaction')
  return payloads.filter(p => p[0] !== asked || (protocol < 755 && (p[1] !== 0 || p.at(-1) !== 0)))
}
