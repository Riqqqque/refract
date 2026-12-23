// Every entity type of the newest version on every older client, measured: each type's spawn, all its
// data and what it wears go through the real steps, and what comes out is read as that client's.
// `bin/entities.js` writes docs/ENTITIES.md from it.

import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { repoRoot } from './paths.js'
import { loadVersion, PROTOCOLS, RELEASES } from './versions.js'
import { packetTable, parsePacket, serializePacket } from './protocol.js'
import { casesFor } from './semantic-cases.js'
import { runInGame, TO_CLIENT } from './semantic-prelude.js'
import { spawnPacket, sweepMetadata } from './semantic-metadata.js'
import { eachClient } from './workers.js'
import { entityFields, entityTypes, oldBox, registry } from './semantics.js'
import { draws, ELSEWHERE, KINDS, KNOWN, MADE, SEEN, SIZES, SLOTS, UNSEEN, WEARS, WORN } from './entity-looks.js'

const minecraftData = createRequire(import.meta.url)('minecraft-data')
export const NEWEST = PROTOCOLS.at(-1)

/** How far a stand-in's box may be from the entity's own, each way, and still fit. */
export const FITS = 1.35

const boxes = new Map()
// Of size 1. minecraft-data has the largest one's up to 1.20.4.
const SLIMES = { magma_cube: [0.52, 0.52], slime: [0.52, 0.52] }
/** The hit box of an entity type in a version as `[width, height]`. A slime's is that of size 1. */
export function box (type, protocol) {
  if (protocol < 477) return oldBox(type, protocol)
  if (type in SLIMES) return SLIMES[type]
  if (!boxes.has(protocol)) {
    const file = path.join(repoRoot(), 'data', 'supplement', 'pc', RELEASES.get(protocol).at(-1), 'entities.json')
    const list = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : minecraftData(loadVersion(protocol).gameVersion).entitiesArray
    boxes.set(protocol, new Map(list.map(e => [e.name.replace(/^minecraft:/, ''), [e.width, e.height]])))
  }
  // minecraft-data's 1.14 has the iron golem with a brace too many.
  const b = boxes.get(protocol)
  return b.get(type) ?? b.get(type + '}') ?? null
}

/** The hit box of what a row of the sweep is shown as: its type's, unless it is there in another size. */
export function shownBox ({ type, as, came }, protocol) {
  const size = SIZES.find(s => s.as === as && (!s.type || s.type === type) && protocol >= (s.from ?? 0) && protocol < s.to && (!s.field || Number(came[s.field]) === s.value))
  return size?.size ?? box(as, protocol)
}

export const fits = (a, b) => [0, 1].every(i => a[i] === b[i] || Math.max(a[i], b[i]) / Math.min(a[i], b[i]) <= FITS)

const group = field => Object.keys(SEEN).find(k => field in SEEN[k]) ?? null

/** Whether an entity shown as `as` is itself all the same, because the game had it as a kind of that type. */
const isKind = (row, protocol) => KINDS.some(k => k.type === row.type && k.as === row.as && protocol >= (k.from ?? 0) && protocol < k.to && (!k.field || Number(row.came[k.field]) === k.value))

// The first protocol that shows each mob and boat as itself, from the engine's own table; the engine names a
// stand-in for the clients before it (engine/stand_ins.calx). 0 for what never has a name.
const namedBefore = new Map([...fs.readFileSync(path.join(repoRoot(), 'engine', 'mappings', 'mobs.calx'), 'utf8').matchAll(/^ {4}\("(\w+)", ".*", (\d+)\),$/gm)].map(m => [m[1], Number(m[2])]))

// The slots a client is told of when an entity of each type wears something in them.
async function wearing (xlate, from, to) {
  const table = packetTable(to, 'play', 'toClient')
  const items = new Map([...registry('item', from.protocol)].map(([id, n]) => [n, id]))
  const packets = []
  Object.entries(WEARS).forEach(([type, slots], n) => {
    const fields = entityFields(type, from.protocol)
    const entity = 7000 + n
    const [name, id] = spawnPacket(from, type, true)
    const made = casesFor(from, 'play', 'toClient', name, p => /^entityId$/i.test(p) ? [entity] : p === 'type' ? [id] : null, { limit: 1 })
    if (!fields || !made.cases.length) throw new Error(`no spawn for ${type}: ${[...made.failures.values()][0]}`)
    packets.push({ type, payload: made.cases[0].payload })
    for (const slot of slots) {
      const item = { itemCount: 1, itemId: items.get(WORN[slot](type)), addedComponentCount: 0, removedComponentCount: 0, components: [], removeComponents: [] }
      if (item.itemId === undefined) throw new Error(`no item ${WORN[slot](type)}`)
      packets.push({ type, slot, payload: serializePacket(from, 'play', 'toClient', 'entity_equipment', { entityId: entity, equipments: [{ slot: SLOTS[slot], item }] }) })
    }
  })
  const results = await runInGame(xlate, from.protocol, to.protocol, packets.map(p => ({ way: TO_CLIENT, payload: p.payload })))
  const out = {}
  packets.forEach((p, i) => {
    if (!p.slot) return
    const arrived = results[i].out.filter(o => o.way === TO_CLIENT).map(o => parsePacket(to, 'play', 'toClient', o.payload))
    ;(out[p.type] ??= {})[p.slot] = table.byName.has('entity_equipment') && arrived.some(a => a.name === 'entity_equipment' || a.name === 'entity_metadata')
  })
  return out
}

/**
 * The problems of a row that a client could refuse, or that stopped a step: `{ field, text, known }`.
 * Values that only changed on the way are not among them.
 */
export function refusals (row, protocol) {
  return row.problems.filter(p => !/ value\S*: /.test(p)).map(text => {
    const field = text.match(/^(\w[\w$]*\.\w+)=/)?.[1] ?? text.match(/, for (\S+)$/)?.[1] ?? null
    return { field, text, known: KNOWN.findIndex(k => (k.type?.test(row.type) || field && k.about?.test(field)) && protocol >= k.clients[0] && protocol <= k.clients[1]) }
  })
}

/** The table's rows for one client: `[{ type, as, itself, spawned, named, box, real, lost, problems, made }]`,
 * with `lost` as `{ young, kind, shows, does: [{ field, has }], wears: [slot] }`, and `made` from `MADE`. */
export async function clientRows (xlate, protocol) {
  const [from, to] = [loadVersion(NEWEST), loadVersion(protocol)]
  const rows = await sweepMetadata(xlate, from, to)
  const worn = await wearing(xlate, from, to)
  return rows.map(r => {
    const lost = {}
    const unread = new Set(refusals(r, protocol).filter(p => p.known >= 0).map(p => p.field))
    for (const { field, has } of r.lost.filter(l => !l.instead.length && !ELSEWHERE.some(e => e.type === r.type && e.field === l.field && (!e.clients || protocol >= e.clients[0] && protocol <= e.clients[1])) && !(l.has && unread.has(l.field)))) {
      const kind = group(field)
      if (kind) (lost[kind] ??= []).push({ field, has })
      else if (!UNSEEN.some(u => u.test(field))) throw new Error(`${field} is in neither list of lib/entity-looks.js`)
    }
    if (r.as) {
      const gone = (WEARS[r.type] ?? []).filter(slot => !worn[r.type][slot] || !draws(r.as, slot, protocol))
      if (gone.length) lost.wears = gone
    }
    const made = r.spawned && MADE[r.type]?.find(m => m.as === r.as)
    if (made) return { type: r.type, as: r.as, itself: false, spawned: true, named: false, real: box(r.type, NEWEST), box: box(r.type, NEWEST), lost: {}, problems: r.problems, made }
    return { type: r.type, as: r.as, itself: r.spawned && (r.as === r.type || isKind(r, protocol)), spawned: r.spawned, named: r.spawned && protocol < namedBefore.get(r.type), real: box(r.type, NEWEST), box: r.as && shownBox(r, protocol), lost, problems: r.problems }
  })
}

/** All clients older than the newest version, as a Map from protocol to its rows. */
export const entityTable = (xlate, clients = PROTOCOLS.slice(0, -1)) => eachClient(import.meta.url, 'clientRows', xlate, clients)

export { entityTypes }
