// Every synched field of every entity type, through one step.
//
// A client throws, and drops the connection, when an entity's data has another type at an index
// than its own class put there, so each entry that comes out has to be one the entity has on the
// client's side. The fields both sides have must also keep their value's meaning.

import { packetTable, parsePacket } from './protocol.js'
import { casesFor, leavesOf } from './semantic-cases.js'
import { runInGame, TO_CLIENT } from './semantic-prelude.js'
import { names, show } from './semantic-sweep.js'
import { entityFields, entityTypes, registry } from './semantics.js'

// What the values of a type mean. The rest compare as they are.
const MEANINGS = {
  pose: 'enum:pose',
  block_state: 'state',
  optional_block_state: 'state',
  direction: 'enum:direction',
  cat_variant: 'reg:cat_variant',
  frog_variant: 'reg:frog_variant',
  sniffer_state: 'enum:sniffer_state',
  armadillo_state: 'enum:armadillo_state',
  humanoid_arm: 'enum:arm',
  dye_color: 'enum:dye_color'
}
const LEAF_MEANINGS = [
  [/item_stack$/, /itemId$/, 'reg:item'],
  [/^particles?$/, /(type|particleId)$/, 'reg:particle_type'],
  [/^villager_data$/, /[tT]ype$/, 'reg:villager_type'],
  [/^villager_data$/, /[pP]rofession$/, 'reg:villager_profession']
]
const FIELD_MEANINGS = {
  'Boat.type': 'enum:boat_type',
  'AbstractMinecart.display_block': 'state'
}

/** What a value of a synched field means, or null for a plain number. */
export function fieldMeaning (field, path) {
  return FIELD_MEANINGS[`${field.class}.${field.name}`] ?? LEAF_MEANINGS.find(([s, p]) => s.test(field.serializer) && p.test(path))?.[2] ??
    (/\.value(<[a-z_]+>)?$/.test(path) ? MEANINGS[field.serializer] : null) ?? null
}

// The object numbers of 1.13, which `spawn_entity` used until 1.14 gave it the registry's.
const OBJECTS = {
  boat: 1, item: 2, area_effect_cloud: 3, minecart: 10, tnt: 50, end_crystal: 51, arrow: 60, snowball: 61, egg: 62, fireball: 63,
  small_fireball: 64, ender_pearl: 65, wither_skull: 66, shulker_bullet: 67, llama_spit: 68, falling_block: 70, item_frame: 71,
  eye_of_ender: 72, potion: 73, experience_bottle: 75, firework_rocket: 76, leash_knot: 77, armor_stand: 78, evoker_fangs: 79,
  fishing_bobber: 90, spectral_arrow: 91, dragon_fireball: 93, trident: 94
}

// The kinds of minecart, which share an object number and tell each other apart by its data.
const MINECARTS = ['minecart', 'chest_minecart', 'furnace_minecart', 'tnt_minecart', 'spawner_minecart', 'hopper_minecart', 'command_block_minecart']

// Fields that a newer version renamed or gave another form: the older one's name.
const OLD_NAMES = { custom_display_block: 'display_block' }

// The mobs' numbers before 1.13 and the names 1.11 and 1.12 gave some of them. 1.8 to 1.10 had the
// same numbers for the mobs they had.
const OLD_MOBS = { snowman: 'snow_golem', villager_golem: 'iron_golem', evocation_illager: 'evoker', illusion_illager: 'illusioner', vindication_illager: 'vindicator' }
const mob = (protocol, id) => {
  const name = registry('entity_type', Math.max(protocol, 315)).get(id)
  return protocol < 393 ? OLD_MOBS[name] ?? name : name
}

// The packet that puts an entity of a type in the world, and the number of the type in it.
export function spawnPacket (version, type, living) {
  const p = version.protocol
  const id = [...registry('entity_type', p)].find(e => e[1] === type)?.[0]
  if (type === 'player' && p < 764) return ['named_entity_spawn', null]
  if (type === 'experience_orb' && p < 770) return ['spawn_entity_experience_orb', null]
  if (type === 'painting' && p < 759) return ['spawn_entity_painting', null]
  if (type === 'lightning_bolt' && p < 735) return ['spawn_entity_weather', null]
  if (living && p < 759) return ['spawn_entity_living', id]
  if (p < 477) return OBJECTS[type] === undefined ? null : ['spawn_entity', OBJECTS[type]]
  return ['spawn_entity', id]
}

/** The type of entity a spawn packet, parsed as `to` has it, puts in the world, or undefined for another packet. */
export function spawned (packet, to) {
  const { name, data } = packet
  if (name === 'named_entity_spawn') return 'player'
  if (name === 'spawn_entity_experience_orb') return 'experience_orb'
  if (name === 'spawn_entity_painting') return 'painting'
  if (name === 'spawn_entity_weather') return 'lightning_bolt'
  if (name === 'spawn_entity_living' || name === 'spawn_entity' && to.protocol >= 477) return mob(to.protocol, Number(data.type))
  if (name === 'spawn_entity' && Number(data.type) === OBJECTS.minecart) return MINECARTS[Number(data.objectData?.intField ?? data.objectData ?? 0)]
  if (name === 'spawn_entity') return Object.keys(OBJECTS).find(k => OBJECTS[k] === Number(data.type)) ?? `object ${data.type}`
  return undefined
}

/**
 * Checks one step, or all steps between two versions. Gives `{ type, as, came, problems, lost }` for
 * every entity type of the newer side: `as` is what the older client sees it as, `came` the data that
 * was set along with the spawn as `{ field: value }`, `problems` texts, and `lost` the fields that did not arrive as
 * `{ field, has, instead }`: whether the client has that field, and the ones that were set instead.
 */
export async function sweepMetadata (xlate, from, to, { only = null, renamed = (_, name) => name } = {}) {
  const [state, direction] = ['play', 'toClient']
  const table = packetTable(from, state, direction)
  const packets = []
  const seen = new Set()
  const rows = []
  entityTypes(from.protocol).forEach((type, n) => {
    if (only && !only.test(type)) return
    const fields = entityFields(type, from.protocol)
    const living = fields.some(f => f.class === 'LivingEntity')
    const how = spawnPacket(from, type, living)
    const row = { type, as: null, spawned: false, all: new Map(), came: {}, problems: new Set(), filled: new Set(), lost: [], checked: 0, unmade: [] }
    rows.push(row)
    if (!how || !table.byName.has(how[0])) { row.unmade.push('no spawn packet'); return }
    const entity = row.entity = 5000 + n
    const about = (path, more) => /^entityId$/i.test(path) ? [entity] : more(path)
    const made = casesFor(from, state, direction, how[0], path => about(path, p => p === 'type' ? [how[1]] : null), { limit: 1 })
    if (!made.cases.length) { row.unmade.push([...made.failures.values()][0]); return }
    packets.push({ row, payload: made.cases[0].payload })
    for (const field of fields) {
      // Inherited fields get all their values once, on the first type that has them.
      const key = `${field.class}.${field.name}`
      const limit = seen.has(key) ? 1 : 80
      seen.add(key)
      const cases = casesFor(from, state, direction, 'entity_metadata', (path, kind) => about(path, p => {
        if (p === 'metadata' && kind === 'array') return [1]
        if (p === 'metadata[].key') return [field.index]
        if (p === 'metadata[].type') return [field.type]
        if (kind === 'array') return null
        const meaning = fieldMeaning(field, p)
        const all = meaning && names(from, meaning)?.all
        if (all?.length > 40) return Array.from({ length: 40 }, (_, i) => all[Math.floor((i + 0.5) * all.length / 40)][0])
        if (all?.length) return all.map(e => e[0])
        if (field.serializer === 'byte' && /value(<byte>)?$/.test(p)) return [1, 2, 4, 8, 16, 32, 64, 0]
        if (kind === 'string' && /component/.test(field.serializer)) return ['{"text":"refract"}']
        return null
      }), { limit })
      if (!cases.cases.length) row.unmade.push(`${key}: ${[...cases.failures.values()][0]}`)
      for (const c of cases.cases) if (c.at !== 'metadata#') packets.push({ row, field, ...c })
    }
  })
  const results = await runInGame(xlate, from.protocol, to.protocol, packets.map(p => ({ way: TO_CLIENT, payload: p.payload })))
  packets.forEach((p, i) => check(p, results[i], { from, to, state, direction, renamed }))
  for (const row of rows) row.problems = [...row.problems]
  return rows
}

function check (p, result, { from, to, state, direction, renamed }) {
  const { row, field } = p
  for (const x of result.problems) if (x.kind !== 'unhandled') row.problems.add(`${field ? `${field.class}.${field.name}=${show(p.pick)}: ` : ''}${x.kind}: ${x.message}`)
  const out = result.out.filter(o => o.way === TO_CLIENT).map(o => parsePacket(to, state, direction, o.payload))
  for (const o of out) {
    const as = o.data && spawned(o, to)
    // The first one: a value of its data may have it come again as something else, as a baby happy ghast does.
    if (as && !row.all.has(o.data.entityId)) { row.all.set(o.data.entityId, as); row.spawned = true }
  }
  // A stand-in can be made of more than one entity. The one with the entity's own number stands for it.
  if (row.spawned) row.as = row.all.get(row.entity) ?? [...row.all.values()].at(-1)
  const fieldsOf = as => {
    const fields = as ? entityFields(as, to.protocol) : null
    return fields && { as, length: fields.at(-1).index + 1, find: f => fields.find(f), at: i => fields.find(f => f.index === i) }
  }
  const mine = fieldsOf(row.as)
  // Before 1.15 a mob's spawn has data of its own.
  const entries = out.filter(o => o.name === 'entity_metadata' || !o.consumed || o.data.metadata).flatMap(o => {
    if (!o.consumed) { row.problems.add(`${field?.class}.${field?.name}=${show(p.pick)}: unreadable: ${o.error}`); return [] }
    const leaves = leavesOf(to, state, direction, o.name, o.data)
    const list = []
    const on = fieldsOf(row.all.get(o.data.entityId))
    for (const l of leaves) {
      // The index comes before the type, but after it in 1.8, where the two share a byte.
      const part = { 'metadata[].key': 'index', 'metadata[].type': 'type' }[l.path]
      if (part && (!list.length || list.at(-1)[part] !== undefined)) list.push({ on, leaves: [] })
      if (part) list.at(-1)[part] = l.raw ?? l.value
      else if (list.length) list.at(-1).leaves.push(l)
    }
    return list
  })
  for (const e of entries) {
    if (!e.on) { row.problems.add(`data for an entity the client was never sent (${row.as ?? 'no spawn'})`); continue }
    const { as } = e.on
    const there = e.on.at(e.index)
    if (!there) row.problems.add(`index ${e.index} (type ${e.type}) sent, but ${as} ends at ${e.on.length - 1}, for ${field ? `${field.class}.${field.name}` : 'the spawn'}`)
    else if (there.type !== e.type) row.problems.add(`index ${e.index} of ${as} is ${there.name} (${there.serializer}, ${there.type}), sent type ${e.type}, for ${field ? `${field.class}.${field.name}` : 'the spawn'}`)
    e.field = there
    if (there) row.filled.add(`${as} ${there.class}.${there.name}`)
  }
  if (!field) for (const e of entries) if (e.field) row.came[`${e.field.class}.${e.field.name}`] = e.leaves.at(-1)?.raw ?? e.leaves.at(-1)?.value
  if (!field || !mine) return
  row.checked++
  const name = `${field.class}.${field.name}`
  const wanted = [field.name, OLD_NAMES[field.name]].flatMap(n => [mine.find(f => f.name === n && f.class === field.class), mine.find(f => f.name === n)]).find(Boolean)
  const e = wanted ? entries.find(e => e.field === wanted) : null
  if (!e) {
    const instead = entries.map(e => e.field ? `${e.field.class}.${e.field.name}` : e.index)
    // A value that crossed once is not lost, though another one of the same field may be.
    const lost = row.lost.find(l => l.field === name) ?? row.lost[row.lost.push({ field: name, has: !!wanted, instead: [] }) - 1]
    lost.instead = [...new Set([...lost.instead, ...instead])]
    return
  }
  // Text changes its form between versions; what it says is not this sweep's business.
  if (/component/.test(field.serializer)) return
  const strip = path => path.replace(/<[a-z_]+>/g, '')
  const before = leavesOf(from, state, direction, 'entity_metadata', p.data).filter(l => !/^(entityId|metadata\[\]\.(key|type))$/.test(l.path))
  const after = new Map(e.leaves.map(l => [strip(l.path), l]))
  for (const l of before) {
    const o = after.get(strip(l.path))
    if (!o) continue
    const meaning = fieldMeaning(field, l.path)
    let [a, b] = [show(l.raw ?? l.value), show(o.raw ?? o.value)]
    if (meaning) {
      const [x, y] = [names(from, meaning), names(to, fieldMeaning(wanted, o.path) ?? meaning)]
      const [want, got] = [x?.name?.(Number(l.raw)), y?.name?.(Number(o.raw))]
      if (want !== undefined) {
        if (want === got || renamed(x.registry, want) === got) continue
        const has = y?.ids?.has(want) || y?.ids?.has(renamed(x.registry, want))
        ;[a, b] = [`${want} (${a})`, got === undefined ? `${b}, WHICH THE CLIENT HAS NO VALUE FOR` : `${got} (${b})${has ? '' : ' [the client lacks it]'}`]
      }
    }
    if (a !== b) row.problems.add(`${name} ${strip(l.path).replace('metadata[].', '')}: ${a} -> ${b}`)
  }
}

