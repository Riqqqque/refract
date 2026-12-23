// What a player rides: which entity their game shows it as, whether that game moves it by itself, and
// the packets it sends while it does. For stages about mounts and vehicles.
//
// Up to 1.8 the client only tells of its keys and the server moves everything but a boat, which both
// move. From 1.9 the game of the rider moves what it steers and tells the server where it is, in
// `vehicle_move`, and goes on ignoring the server's own word of it. What a game steers depends on
// what it believes: the type it shows, the saddle and the item in the hand.
import { spawned } from '../semantic-metadata.js'
import { entityFields } from '../semantics.js'
import { loadVersion } from '../versions.js'
import { Keys, listen, total } from './player.js'

const HORSES = new Set(['horse', 'donkey', 'mule', 'skeleton_horse', 'zombie_horse', 'camel', 'camel_husk'])
/** What steers a mount that follows a stick, and how much of its speed it uses (`getRiddenSpeed`). */
const STICKS = { pig: { stick: 'carrot_on_a_stick', factor: 0.225 }, strider: { stick: 'warped_fungus_on_a_stick', factor: 0.35 } }
const SPEEDS = { horse: 0.225, donkey: 0.175, mule: 0.175, camel: 0.09, camel_husk: 0.09, pig: 0.25, strider: 0.175, happy_ghast: 0.05, nautilus: 1, zombie_nautilus: 1 }
const BOAT = /(?:^|_)(?:boat|raft)$/
const bare = name => String(name).replace(/^minecraft:/, '')

const SWIMMERS = new Set(['nautilus', 'zombie_nautilus'])

/** The kind of thing a type is to its rider: `boat`, `horse`, `stick`, `flier`, `swimmer` or null for what nobody steers. */
export const kindOf = type => BOAT.test(type) ? 'boat' : HORSES.has(type) ? 'horse' : STICKS[type] ? 'stick' : type === 'happy_ghast' ? 'flier' : SWIMMERS.has(type) ? 'swimmer' : null

/** How far a mount of `type` goes in a tick at `velocity` with the forward key held or not, and the next one's velocity. */
export function advance (type, velocity, forward, speed) {
  const kind = kindOf(type)
  // `AbstractBoat.floatBoat` in water and then `controlBoat`.
  if (kind === 'boat') { const v = velocity * 0.9 + (forward ? 0.04 : 0); return { moved: v, velocity: v } }
  // `HappyGhast.getRiddenInput` and `travelFlying`, and `AbstractNautilus.travelInWater`, for a rider who looks straight ahead.
  if (kind === 'flier' || kind === 'swimmer') {
    const v = velocity + (forward ? 0.98 * (kind === 'flier' ? 3.9 * speed * speed * 5 / 3 : 0.0325 * speed) : 0)
    return { moved: v, velocity: v * (kind === 'flier' ? 0.91 : 0.9) }
  }
  // `LivingEntity.travelInAir` on a block of ordinary friction, 0.6. A stick has its mount walk on whatever the keys say.
  const push = kind === 'stick' ? speed * STICKS[type].factor : forward ? 0.98 * speed : 0
  const v = velocity + push
  return { moved: v, velocity: v * 0.6 * 0.91 }
}

/** The blocks a mount of `type` at speed `speed` goes in `ticks` ticks forward and `rest` ticks of rolling on. */
export function distance (type, ticks, rest, speed) {
  let [far, velocity] = [0, 0]
  for (let i = 0; i < ticks + rest; i++) {
    const next = advance(type, velocity, i < ticks, speed)
    far += next.moved
    velocity = next.velocity
  }
  return far
}

/** How high a horse jumps with a full jump bar, by its `jump_strength` (`AbstractHorse.executeRidersJump`). */
export function leap (strength = 0.7) {
  let [height, velocity] = [0, strength]
  while (velocity > 0) { height += velocity; velocity = (velocity - 0.08) * 0.98 }
  return height
}

/** Follows every entity the client is told of, from before it appears. `stop()` when done. */
export class Mounts {
  constructor (ctx) {
    this.ctx = ctx
    this.client = ctx.client
    this.version = loadVersion(ctx.protocol, ctx.protocol > 775 ? { prefer: 'supplement' } : {})
    this.known = new Map()
    this.riding = null
    this.corrections = []
    this.stop = listen(this.client, (name, data) => this.read(name, data))
  }

  entry (id) {
    if (!this.known.has(id)) this.known.set(id, { id, type: null, data: new Map(), worn: new Map(), speed: null })
    return this.known.get(id)
  }

  read (name, p) {
    if (/^spawn_entity(?:_living)?$/.test(name)) { this.known.delete(p.entityId); this.entry(p.entityId).type = spawned({ name, data: p }, this.version) }
    if (name === 'entity_metadata' || name === 'spawn_entity_living') for (const m of p.metadata ?? []) this.entry(p.entityId).data.set(m.key, m.value)
    if (name === 'entity_equipment') for (const e of p.equipments ?? [p]) this.entry(p.entityId).worn.set(e.slot, e.item)
    if (name === 'entity_update_attributes' || name === 'update_attributes') {
      for (const a of p.properties) if (/movement_?speed$/i.test(String(a.key ?? a.name))) this.entry(p.entityId).speed = total(a)
    }
    const me = this.client.selfId()
    if (name === 'attach_entity' && p.leash !== true && p.leash !== 1 && p.entityId === me) this.riding = p.vehicleId === -1 ? null : p.vehicleId
    if (name === 'set_passengers') {
      if (p.passengers.includes(me)) this.riding = p.entityId
      else if (this.riding === p.entityId) this.riding = null
    }
    if (name === 'vehicle_move' && this.moving) {
      this.corrections.push({ at: Date.now(), x: p.x, y: p.y, z: p.z })
      Object.assign(this.moving, { x: p.x, y: p.y, z: p.z, velocity: 0 })
      this.move()
    }
  }

  /** A synched value of the entity by the name of today's tables, or undefined. */
  value (id, field) {
    const e = this.known.get(id)
    const f = entityFields(e.type, this.ctx.protocol)?.find(f => f.name === field)
    return f && e.data.get(f.index)
  }

  /** Where the client has the entity, in the server's coordinates. */
  position (id) {
    const { client } = this
    const p = client.bot ? client.bot.entities[id]?.position : client.world.mobs.get(id)
    return p ? { x: p.x, y: p.y - (client.lift ?? 0), z: p.z } : null
  }

  saddled (id) {
    const { protocol } = this.ctx
    const { type, worn } = this.known.get(id)
    // 1.21.5 made a saddle a piece of equipment, slot 7. Before it a horse had it in its flags and the others in a field.
    // A happy ghast has a harness on its body, slot 6.
    if (protocol >= 770) { const s = kindOf(type) === 'flier' ? worn.get(6) ?? worn.get('body') : worn.get(7) ?? worn.get('saddle'); return Boolean(s && (s.itemCount ?? s.count ?? 1) > 0) }
    if (kindOf(type) === 'horse') return Boolean((this.value(id, 'flags') ?? this.value(id, 'horse_flags') ?? 0) & 4)
    return Boolean(this.value(id, 'saddle'))
  }

  /** Whether this client's own game moves the entity with the player on it, and why not. */
  steers (id, held) {
    const { type } = this.known.get(id)
    const kind = kindOf(type)
    if (this.ctx.protocol < 107) return { yes: false, why: 'the server moves it' }
    if (!kind) return { yes: false, why: `nobody steers a ${type}` }
    if (kind === 'boat') return { yes: true }
    if (!this.saddled(id)) return { yes: false, why: `its ${type} has no saddle` }
    if (kind === 'stick' && held !== STICKS[type].stick) return { yes: false, why: `its ${type} follows a ${STICKS[type].stick}` }
    return { yes: true }
  }

  tell (name, fields) {
    if (this.write) this.write(name, fields)
    else this.client.send(name, fields)
  }

  move () {
    const { x, y, z } = this.moving
    this.tell('vehicle_move', { x, y, z, yaw: 0, pitch: 0, onGround: true })
  }

  /** Has `send` tell the server where the player is too, which `drive` else keeps mineflayer from. */
  pressed (send) {
    const { wire } = this.client
    const quiet = wire.write
    wire.write = this.write
    try { send() } finally { wire.write = quiet }
  }

  /**
   * Rides for `ticks` ticks with `keys` held and `rest` more with none, looking along +z, as this version's own
   * client does. Returns where its game has the vehicle in the end, or null if it doesn't move it itself. For a mount
   * the server moves, `yaw` looks elsewhere and `jump` lets go of a full jump bar first; `top` is then how high the
   * client saw it go, and `answered` how many milliseconds after the first key it saw it move. `clicks` is called at the
   * start of each tick, when a game reads its buttons, with the tick and where its game has the vehicle.
   */
  async drive (id, keys, { ticks, rest = 0, held = null, yaw = 0, jump = false, clicks = null }) {
    const { client, ctx } = this
    const old = ctx.protocol <= 767
    const { type, speed } = this.known.get(id)
    const mine = this.steers(id, held).yes
    const at = this.position(id)
    // The version's own coordinates, for up to 1.16.5 the plugin lifts the world.
    this.moving = mine ? { x: at.x, y: at.y + (client.lift ?? 0), z: at.z, velocity: 0 } : null
    this.corrections = []
    const { wire } = client
    // mineflayer walks on in a vehicle, which no client does.
    const write = wire?.write
    if (wire) {
      this.write = (name, fields) => write.call(wire, name, fields)
      wire.write = function (name, fields) { return /^(?:position|position_look|look|flying)$/.test(name) ? undefined : write.call(this, name, fields) }
    }
    const start = Date.now()
    this.top = at.y
    this.answered = null
    try {
      if (jump) this.tell('entity_action', { entityId: client.selfId(), actionId: 'start_riding_jump', jumpBoost: 100 })
      for (let tick = 0; tick < ticks + rest; tick++) {
        const now = tick < ticks ? keys : {}
        client.alive()
        if (clicks) clicks(tick, this.moving)
        if (!old && (tick === 0 || tick === ticks)) new Keys(client).input(now)
        this.tell('look', { yaw, pitch: 0, onGround: false, flags: { onGround: false, hasHorizontalCollision: false } })
        if (old) this.tell('steer_vehicle', { sideways: 0, forward: now.forward ? 0.98 : 0, jump: (now.jump ? 1 : 0) | (now.shift ? 2 : 0) })
        if (mine) {
          const next = advance(type, this.moving.velocity, Boolean(now.forward), speed ?? SPEEDS[type])
          this.moving.velocity = next.velocity
          this.moving.z += next.moved
          if (kindOf(type) === 'boat') this.tell('steer_boat', { leftPaddle: Boolean(now.forward), rightPaddle: Boolean(now.forward) })
          this.move()
        }
        await ctx.idle(Math.max(1, start + (tick + 1) * 50 - Date.now()))
        const seen = this.position(id) ?? at
        this.top = Math.max(this.top, seen.y)
        if (this.answered === null && Math.hypot(seen.x - at.x, seen.z - at.z) > 0.01) this.answered = Date.now() - start
      }
      return this.moving && { x: this.moving.x, y: this.moving.y - (client.lift ?? 0), z: this.moving.z }
    } finally {
      if (wire) { wire.write = write; this.write = null }
      this.moving = null
    }
  }
}

export { STICKS, SPEEDS, bare }
