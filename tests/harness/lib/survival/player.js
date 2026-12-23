// What a player does with the keys, told as that version's own client tells it, and what the server
// makes of it. For stages about the player's own state.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { takePacks } from './packs.js'

/** Writes a packet on either driver. */
export function send (client, name, fields) {
  if (client.wire) client.wire.write(name, fields)
  else client.send(name, fields)
}

/** `entity_action`, by the name of the action. */
export const action = (client, actionId) => send(client, 'entity_action', { entityId: client.selfId(), actionId, jumpBoost: 0 })

/**
 * Presses and lets go of the sneak and sprint keys on foot. Up to 1.21.1 a client tells of both in
 * `entity_action`; from 1.21.2 `player_input` has the keys held; from 1.21.6 it alone tells of sneaking.
 */
export class Keys {
  constructor (client) {
    this.client = client
    this.held = { sneak: false, sprint: false }
  }

  set (next) {
    const { client, held } = this
    const now = { ...held, ...next }
    if (client.protocol >= 768) this.input({ shift: now.sneak, sprint: now.sprint })
    if (now.sneak !== held.sneak && client.protocol <= 770) action(client, now.sneak ? 'start_sneaking' : 'stop_sneaking')
    if (now.sprint !== held.sprint) action(client, now.sprint ? 'start_sprinting' : 'stop_sprinting')
    this.held = now
  }

  /** `player_input`, for 1.21.2 and newer. */
  input (keys) {
    send(this.client, 'player_input', { inputs: { forward: false, backward: false, left: false, right: false, jump: false, shift: false, sprint: false, ...keys } })
  }
}

/**
 * Does what a client does in a vehicle until `done()`: it turns each tick and doesn't move. Up to 1.21.1
 * it tells of its keys each tick as well, later when they change. `keys` has `forward`, `left`, `jump`
 * and `shift`. Returns whether `done()` came true within `ms`.
 */
export async function ride (ctx, keys, done, ms = 2000) {
  const { client } = ctx
  const old = client.protocol <= 767
  const wire = client.wire
  const write = wire?.write
  const tell = (name, fields) => wire ? write.call(wire, name, fields) : client.send(name, fields)
  // mineflayer walks on in a vehicle, which no client does.
  if (wire) wire.write = function (name, fields) { return /^(?:position|position_look|look|flying)$/.test(name) ? undefined : write.call(this, name, fields) }
  try {
    if (!old) new Keys(client).input(keys)
    const deadline = Date.now() + ms
    while (!await done()) {
      if (Date.now() > deadline) return false
      const onGround = false
      tell('look', { yaw: 0, pitch: 0, onGround, flags: { onGround, hasHorizontalCollision: false } })
      if (old) tell('steer_vehicle', { sideways: keys.left ? 0.98 : 0, forward: keys.forward ? 0.98 : 0, jump: (keys.jump ? 1 : 0) | (keys.shift ? 2 : 0) })
      await ctx.idle(50)
    }
    return true
  } finally {
    // From 1.21.2 on a key is down until the client says that it isn't. Left down, the player's next clicks place blocks.
    if (!old && keys.shift) new Keys(client).input({})
    if (wire) wire.write = write
  }
}

/**
 * Takes the player through `points`, one each tick, as a client that flies, glides or falls tells of it.
 * Nothing else moves the player meanwhile. The points are the server's.
 */
export async function through (ctx, points, onGround = false) {
  const { client } = ctx
  const { bot } = client
  let next = null
  if (bot) bot.physicsEnabled = false
  else {
    client.tick = () => {
      if (next) {
        client.at = { ...client.at, ...next }
        client.send('position_look', { ...client.at, flags: { onGround, hasHorizontalCollision: false } })
        next = null
      }
      client.send('tick_end')
    }
  }
  try {
    for (const p of points) {
      client.alive()
      if (bot) {
        bot.entity.position.set(p.x, p.y + client.lift, p.z)
        bot.entity.velocity.set(0, 0, 0)
        bot.entity.onGround = onGround
      } else next = p
      await ctx.idle(50)
    }
    await ctx.idle(100)
  } finally {
    if (bot) bot.physicsEnabled = true
    else delete client.tick
  }
}

/** The points of a straight line from `from`, `step` a tick for `n` ticks. */
export function line (from, step, n) {
  return Array.from({ length: n }, (_, i) => ({ x: from.x + step.x * (i + 1), y: from.y + step.y * (i + 1), z: from.z + step.z * (i + 1) }))
}

const FLAGS = ['is_sneaking', 'is_sprinting', 'is_swimming', 'is_fall_flying', 'is_flying', 'is_on_ground', 'is_on_fire']

/** The names in FLAGS that the server says are true of the player. `execute as` says nothing when a test fails. */
export async function flags (server, names = FLAGS) {
  const on = []
  for (const name of names) {
    const answer = await server.ask(`execute as ${server.username} if predicate {type:"minecraft:entity_properties",entity:"this",predicate:{"minecraft:flags":{${name}:true}}}`)
    if (answer.some(l => /Test passed/.test(l))) on.push(name)
    else if (answer.length) throw new Error(`cannot read ${name}: ${answer.join(' / ')}`)
  }
  return on
}

/**
 * A second client of the same version beside the player. `see()` is what it has of them: the names of
 * the shared flags that are set and, from 1.14 on, the pose by number. `client` is the client itself.
 * It says yes to a pack as the first one did: the world waits for the answer. Close it with `quit()`.
 */
export async function watcher (ctx, name = 'RefractEye') {
  const { client, server } = ctx
  const other = new client.constructor({ port: client.port, protocol: client.protocol, username: name, trace: null, report: { parseErrors: [], handlerErrors: [], announced: null }, log: () => {} })
  const joined = other.connect()
  if (ctx.options.packs) takePacks(other)
  await joined
  const p = client.position()
  await server.order(`tp ${name} ${p.x} ${p.y} ${p.z + 5} 180 0`)
  const id = client.selfId()
  if (!await ctx.until(() => other.hasEntity(id), 5000)) throw new Error('the second client never saw the player')
  return {
    client: other,
    see () {
      const data = other.bot ? other.bot.entities[id]?.metadata : other.world.mobs.get(id)?.metadata
      const bits = (other.bot ? data?.[0] : data?.get('shared_flags')) ?? 0
      const pose = client.protocol < 477 ? undefined : (other.bot ? data?.[6] : data?.get('pose')) ?? 0
      return { sneaking: Boolean(bits & 2), sprinting: Boolean(bits & 8), pose }
    },
    quit: () => other.quit()
  }
}

/** Calls `fn(name, data)` for every packet the client gets, after the client has read it. Returns the undo. */
export function listen (client, fn) {
  const { observe } = client
  client.observe = function (name, data) { observe.call(this, name, data); fn(name, data) }
  return () => { client.observe = observe }
}

/** The entries of one of the client's own registries, such as `effects`. */
export function registry (client, name) {
  if (client.bot) return client.bot.registry[`${name}Array`]
  return JSON.parse(fs.readFileSync(path.join(client.version.dataDir, `${name}.json`), 'utf8'))
}

// Where a player's extra hearts are in the metadata, by the first protocol that has them there, for
// versions whose data doesn't name the entries.
const HEARTS = [[755, 15], [573, 14], [477, 13], [210, 11], [107, 10], [47, 17]]
const WORLDS = { 0: 'minecraft:overworld', '-1': 'minecraft:the_nether', 1: 'minecraft:the_end' }
const bare = name => name.replace(/^minecraft:/, '').replace(/^(?:generic|player|horse|zombie)\./, '').replace(/([A-Z])/g, '_$1').toLowerCase()

/**
 * The push the packet gives the player, entity `me`, on top of their own motion, or null. 26.4 has a packet for it, and
 * every older game takes it from an explosion.
 */
export function pushOf ({ name, data }, me) {
  if (name === 'add_entity_motion' && data.entityId === me) return data.impulse
  if (name !== 'explosion') return null
  const push = 'playerKnockback' in data ? data.playerKnockback : { x: data.playerMotionX, y: data.playerMotionY, z: data.playerMotionZ }
  return push && Math.hypot(push.x, push.y, push.z) > 0 ? push : null
}

/** What an attribute comes to: the base, then the sums, then the two kinds of factor. */
export function total ({ value, modifiers = [] }) {
  const op = m => ({ add_value: 0, add_multiplied_base: 1, add_multiplied_total: 2 })[m.operation] ?? m.operation
  const sum = modifiers.filter(m => op(m) === 0).reduce((n, m) => n + m.amount, value)
  const more = modifiers.filter(m => op(m) === 1).reduce((n, m) => n + sum * m.amount, sum)
  return modifiers.filter(m => op(m) === 2).reduce((n, m) => n * (1 + m.amount), more)
}

/**
 * What the client believes about its own player, from the packets it gets: health, food, experience,
 * attributes, effects, metadata, dimension and inventory. A `respawn` makes a new player, and what the
 * new one keeps is up to the version: read in the clients' `handleRespawn`.
 */
export class Mirror {
  constructor (client) {
    this.client = client
    this.attributes = new Map()
    this.effects = new Map()
    this.data = new Map()
    this.respawns = 0
    /** How often the server put the player somewhere. */
    this.placed = 0
    const id = createHash('md5').update(`OfflinePlayer:${client.username}`).digest('hex')
    this.uuid = id.slice(0, 12) + '3' + id.slice(13, 16) + ((parseInt(id[16], 16) & 3) | 8).toString(16) + id.slice(17)
    this.stop = listen(client, (name, p) => this.read(name, p))
  }

  /** The totals of the attributes, by the names of today without a namespace. */
  attribute (name) { return this.attributes.get(name) }
  air () { return this.data.get(1) ?? 300 }

  extraHearts () {
    this.hearts ??= registry(this.client, 'entities').find(e => e.name === 'player')?.metadataKeys?.indexOf('player_absorption') ??
      HEARTS.find(([from]) => this.client.protocol >= from)[1]
    return this.data.get(this.hearts)
  }

  read (name, p) {
    const { client } = this
    switch (name) {
      case 'update_health': Object.assign(this, { health: p.health, food: p.food, saturation: p.foodSaturation }); return
      case 'experience': Object.assign(this, { bar: p.experienceBar, level: p.level, points: p.totalExperience }); return
      case 'login': this.world = client.protocol >= 766 ? p.worldState.name : client.protocol >= 735 ? p.worldName : WORLDS[p.dimension]; return
      case 'window_items': if (p.windowId === 0) this.hasItems = true; return
      case 'abilities': this.abilities = { flags: p.flags & 15, fly: p.flyingSpeed, walk: p.walkingSpeed }; return
      case 'position': this.placed++; return
      case 'game_state_change':
        if (p.reason === 'win_game' || p.reason === 4) this.won = true
        if (p.reason === 'change_game_mode' || p.reason === 3) this.mode = p.gameMode
        return
      case 'player_info':
        // The mode in the player list is the one that makes the player's own client a spectator.
        for (const e of p.data) if (e.gamemode !== undefined && String(e.uuid ?? e.UUID).replaceAll('-', '') === this.uuid) this.listed = e.gamemode
        return
      case 'held_item_slot': this.slot = p.slot ?? p.slotId; return
      case 'respawn': {
        this.world = client.protocol >= 766 ? p.worldState.name : client.protocol >= 735 ? p.worldName : WORLDS[p.dimension]
        this.respawns++
        this.effects.clear()
        // Up to 1.15.2 there is no word of what to keep, and the attributes always start over.
        if (client.protocol <= 578 || !(p.copyMetadata === true || p.copyMetadata & 1)) this.attributes.clear()
        Object.assign(this, { food: 20, saturation: 5, bar: 0, level: 0, points: 0, slot: 0, hasItems: false, abilities: null })
        return
      }
    }
    if (p?.entityId !== client.selfId()) return
    // The name is `key` or `name`, by version.
    if (name === 'entity_update_attributes' || name === 'update_attributes') for (const a of p.properties) this.attributes.set(bare(String(a.key ?? a.name)), total(a))
    if (name === 'bed') this.inBed = true
    if (name === 'animation' && p.animation === 2) this.inBed = false
    if (name === 'entity_effect') this.effects.set(p.effectId, p.amplifier)
    if (name === 'remove_entity_effect') this.effects.delete(p.effectId)
    if (name === 'entity_metadata') for (const m of p.metadata) this.data.set(m.key, m.value)
  }
}

const alike = ([s, c]) => typeof s === 'number' && typeof c === 'number' ? Math.abs(s - c) < 0.011 : s === c

/**
 * Asks `values()` for pairs of what the server and the client have until all agree, and records those
 * that never do. Returns the last pairs, readable.
 */
export async function agree (ctx, when, values, ms = 1500) {
  let last
  await ctx.until(async () => Object.values(last = await values()).every(alike), ms)
  for (const [what, pair] of Object.entries(last)) if (!alike(pair)) ctx.problem(`${when}: ${what} is ${pair[0]} on the server and ${pair[1]} on the client`)
  return { when, ...Object.fromEntries(Object.entries(last).map(([k, [s, c]]) => [k, `${s} / ${c}`])) }
}

/** The value of one of the player's attributes on the server. */
export async function attribute (server, name) {
  return Number(/is ([-\d.]+)/.exec((await server.ask(`attribute ${server.username} minecraft:${name} get`)).join(' '))?.[1])
}
