// What a client's own game takes for granted about a packet once it has read it.
//
// A packet can be read without a fault and still be about something the client was never told of: a boss bar it doesn't have, a place a
// window lacks, a value of another kind than that entity keeps there. The game throws then. From 1.21.2 on that costs the player the
// connection ("Network Protocol Error"), and before that the rest of the packet. No bot notices. The rules are those of the client of 26.1.2 (`ClientPacketListener`,
// `Scoreboard`, `BossHealthOverlay`, `SynchedEntityData`, `AbstractContainerMenu`, `ClientWaypointManager`), and `semantics` has the data
// of each entity by version.
import { readVarInt } from './framing.js'
import { packetTable, parsePacket } from './protocol.js'
import { spawned } from './semantic-metadata.js'
import { entityFields } from './semantics.js'
import { menuOf } from './survival/menu.js'

/** From here on the client is configured before it is in the world, and forgets its boss bars each time. */
const CONFIGURES = 764
/** The first with a second hand, and so with a place for it in the player's own window. */
const TWO_HANDS = 107
/** The first whose windows have a list of numbers. Before it a number nothing stands for did nothing. */
const LISTS = 477
/** How many numbers a window shows, such as how far a furnace is, counted in the games of 1.14 to 26.4.1. Two have more since the version in `MORE`. */
const NUMBERS = { furnace: 4, blast_furnace: 4, smoker: 4, brewing_stand: 2, enchantment: 10, beacon: 3, anvil: 1, stonecutter: 1, loom: 1, lectern: 1, crafter_3x3: 10, jukebox: 1 }
const MORE = { brewing_stand: { since: 777, numbers: 4 }, smithing: { since: 768, numbers: 1 } }
/** 1.9 to 1.9.4 have a dropped item's stack at one of these places and a thrown potion's at the other, whichever the game saw first, and pass over the one an entity lacks. */
const STACK = { from: 107, to: 110, of: ['item', 'potion'], places: [5, 6], field: { name: 'item', serializer: 'item_stack', type: 5 } }
const TEAM_MODES = ['add', 'remove', 'change', 'join', 'leave']

/** The names minecraft-data gives the kinds of an entity's values, in their order, or null where it leaves them numbers. */
function kindsOf (version) {
  const { protocolJson: { types, play } } = version
  const own = name => play.toClient.types[name] ?? types[name]
  const loop = own('entityMetadata')[1].type
  const mapper = (typeof loop === 'string' ? own(loop) : loop)[1].find(f => f.name === 'type')?.type
  return mapper?.[0] === 'mapper' ? Object.values(mapper[1].mappings) : null
}

/** Remembers what a client was told in play, and says what its game would throw on. */
export class Known {
  constructor (version) {
    this.version = version
    this.protocol = version.protocol
    this.kinds = kindsOf(version)
    this.bars = new Set()
    this.start(null)
  }

  /** A new world, with nothing in it but the player. */
  start (own) {
    this.own = own
    this.entities = new Map(own === null ? [] : [[own, 'player']])
    this.teams = new Map()
    this.objectives = new Set()
    this.waypoints = new Set()
    this.window = null
    if (this.protocol >= CONFIGURES) this.bars.clear()
  }

  /** What is wrong with a packet of the play state, as a list of sentences. */
  faults (name, p) {
    if (!p) return []
    const as = spawned({ name, data: p }, this.version)
    if (as) {
      this.entities.set(p.entityId, as)
      return p.metadata ? this.data(p.entityId, p.metadata) : []
    }
    return this[`on_${name}`]?.(p) ?? []
  }

  is (id, what) { return entityFields(this.entities.get(id), this.protocol)?.some(f => f.class === what) }
  /** Something only a living thing takes, for one that isn't. */
  living (id, what) {
    const type = this.entities.get(id)
    return type === undefined || this.is(id, 'LivingEntity') ? [] : [`${what} for entity ${id}, a ${type}, which isn't alive`]
  }

  data (id, list) {
    const type = this.entities.get(id)
    const fields = entityFields(type, this.protocol)
    if (!fields) return []
    const either = this.protocol >= STACK.from && this.protocol <= STACK.to && STACK.of.includes(type) ? STACK.places : []
    return list.flatMap(({ key, type: kind }) => {
      const field = either.includes(key) ? STACK.field : fields.find(f => f.index === key)
      if (!field) return [`value ${key} for entity ${id}, but a ${type} has none after ${fields.at(-1).index}`]
      const number = typeof kind === 'string' ? this.kinds?.indexOf(kind) : kind
      return number === field.type ? [] : [`value ${key} of entity ${id}, a ${type}, is its ${field.name} (${field.serializer}), and came as ${kind}`]
    })
  }

  on_login (p) { this.start(p.entityId); return [] }

  on_respawn () {
    this.entities = new Map([[this.own, 'player']])
    this.window = null
    return []
  }

  on_entity_destroy (p) { for (const id of p.entityIds ?? [p.entityId]) this.entities.delete(id); return [] }
  on_destroy_entity (p) { return this.on_entity_destroy(p) }
  on_entity_metadata (p) { return this.data(p.entityId, p.metadata) }
  on_entity_update_attributes (p) { return this.living(p.entityId, 'attributes') }
  on_update_attributes (p) { return this.living(p.entityId, 'attributes') }
  on_collect (p) { return this.living(p.collectorEntityId, 'something picked up') }
  on_animation (p) {
    if (p.animation === 0 || p.animation === 3) return this.living(p.entityId, 'a swing')
    const type = this.entities.get(p.entityId)
    return p.animation === 2 && type !== undefined && type !== 'player' ? [`entity ${p.entityId}, a ${type}, gets out of bed, which only a player does`] : []
  }

  on_boss_bar (p) {
    if (p.action === 0) this.bars.add(p.entityUUID)
    else if (p.action === 1) this.bars.delete(p.entityUUID)
    else if (!this.bars.has(p.entityUUID)) return [`a boss bar changes that isn't there (${p.entityUUID}, action ${p.action})`]
    return []
  }

  on_tracked_waypoint (p) {
    const id = p.waypoint.uuid ?? p.waypoint.id
    if (p.operation === 'track') this.waypoints.add(id)
    else if (p.operation === 'untrack') this.waypoints.delete(id)
    else if (!this.waypoints.has(id)) return [`a waypoint moves that isn't there (${id})`]
    return []
  }

  on_scoreboard_objective (p) {
    if (p.action === 1) this.objectives.delete(p.name)
    else if (p.action === 0) {
      if (this.objectives.has(p.name)) return [`the objective ${p.name} is made a second time`]
      this.objectives.add(p.name)
    } else if (!this.objectives.has(p.name)) return [`the objective ${p.name} changes, and isn't there`]
    return []
  }

  on_scoreboard_team (p) { return this.on_teams(p) }
  on_teams (p) {
    const mode = typeof p.mode === 'number' ? TEAM_MODES[p.mode] : p.mode
    const team = this.teams.get(p.team)
    if (mode === 'add') this.join(p.team, team ?? new Set(), p.players)
    else if (!team) return [`the team ${p.team} isn't there (${mode})`]
    else if (mode === 'remove') this.teams.delete(p.team)
    else if (mode === 'join') this.join(p.team, team, p.players)
    else if (mode === 'leave') return p.players.filter(n => !team.delete(n)).map(n => `${n} leaves the team ${p.team} and isn't on it`)
    return []
  }

  join (name, team, players) {
    this.teams.set(name, team)
    for (const n of players) {
      for (const other of this.teams.values()) other.delete(n)
      team.add(n)
    }
  }

  open (name, p) {
    const { kind, size } = menuOf(this.protocol, name, p)
    if (size === null) return [`a window of a kind the game has no name for (${p.inventoryType})`]
    this.window = { id: p.windowId, kind, places: kind === 'lectern' ? 1 : size + (kind === 'crafter_3x3' ? 37 : 36) }
    return []
  }

  on_open_window (p) { return this.open('open_window', p) }
  on_open_horse_window (p) { return this.open('open_horse_window', p) }
  on_close_window () { this.window = null; return [] }

  /** The window with that number, if the client has it open. */
  at (id) {
    if (id === 0) return { kind: 'inventory', places: this.protocol < TWO_HANDS ? 45 : 46 }
    return this.window?.id === id ? this.window : null
  }

  on_window_items (p) {
    const w = this.at(p.windowId)
    return w && p.items.length > w.places ? [`${p.items.length} stacks for a window with ${w.places} places (${w.kind})`] : []
  }

  on_set_slot (p) {
    const w = this.at(p.windowId)
    return w && (p.slot < 0 || p.slot >= w.places) ? [`a stack for place ${p.slot} of a window with ${w.places} (${w.kind})`] : []
  }

  on_craft_progress_bar (p) {
    const w = this.at(p.windowId)
    const more = MORE[w?.kind]
    const most = more && this.protocol >= more.since ? more.numbers : NUMBERS[w?.kind] ?? 0
    return w && this.protocol >= LISTS && !(p.property >= 0 && p.property < most) ? [`number ${p.property} of a window with ${most} (${w.kind})`] : []
  }
}

/** The same for packets nobody has read yet: what to ask of each a client of `version` is sent in play. */
export function heldTo (version) {
  const names = packetTable(version, 'play', 'toClient').byId
  const known = new Known(version)
  return payload => {
    const name = names.get(readVarInt(payload).value)
    if (!known[`on_${name}`] && !/spawn/.test(name)) return []
    const { data } = parsePacket(version, 'play', 'toClient', payload)
    return data ? known.faults(name, data) : []
  }
}
