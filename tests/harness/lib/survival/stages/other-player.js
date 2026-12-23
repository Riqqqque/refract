// What a player sees of another one in ordinary play: where they are, what they wear and hold, whether they lie, ride or
// can't be seen, after each has been away, died, or was in another world.
import { HOME, at, spot } from '../context.js'
import { endOf } from '../driver-modern.js'
import { entityData, listen, summon } from '../entities.js'
import { clientStack } from '../items.js'
import { action, watcher } from '../player.js'
import { seats } from './riders.js'

const NAME = 'RefractEye'
const FAR = `${HOME.x + 400} ${HOME.y} ${HOME.z + 400}`
const PLACE = `${HOME.x + 0.5} ${HOME.y} ${HOME.z + 4.5}`
const GEAR = { 0: 'iron_sword', 5: 'iron_helmet' }
const INVISIBLE = 0x20
const POSES_FROM = 477

/** Follows the player `uuid` through what a client of `protocol` gets. */
export class Sight {
  constructor (protocol, uuid) {
    Object.assign(this, { protocol, uuid, bodies: new Map(), packets: [] })
  }

  /** The only body they have, or null. */
  get body () { return this.bodies.size === 1 ? [...this.bodies.values()][0] : null }

  see ({ name, data: p }) {
    this.packets.push({ name, data: p })
    const whole = this.protocol < 107 ? 32 : 1
    const part = this.protocol < 107 ? 32 : 4096
    if (name === 'login' || name === 'respawn') {
      // A death in the same world leaves everybody where they are, and the server takes them away by itself.
      if (name === 'login' || this.world !== JSON.stringify(p.dimension ?? p.worldState?.name)) this.bodies.clear()
      this.world = JSON.stringify(p.dimension ?? p.worldState?.name)
      return
    }
    if (name === 'entity_destroy') { for (const id of p.entityIds ?? [p.entityId]) this.bodies.delete(id); return }
    if (/^(named_entity_spawn|spawn_entity)$/.test(name)) {
      if ((p.playerUUID ?? p.objectUUID) === this.uuid) this.bodies.set(p.entityId, { id: p.entityId, x: p.x / whole, y: p.y / whole, z: p.z / whole, gear: {}, data: new Map(), lies: false })
      return
    }
    const body = this.bodies.get(p?.entityId)
    if (!body) return
    if (name === 'rel_entity_move' || name === 'entity_move_look') {
      // Since 26.3 a move is a list of steps, or one alone.
      for (const s of [p.delta ?? p].flat()) { body.x += (s.dX ?? s.dx) / part; body.y += (s.dY ?? s.dy) / part; body.z += (s.dZ ?? s.dz) / part }
    } else if (name === 'entity_teleport' || name === 'sync_entity_position') {
      const end = p.position ? endOf(p.position) : p
      Object.assign(body, { x: end.x / whole, y: end.y / whole, z: end.z / whole })
    } else if (name === 'entity_equipment') for (const e of p.equipments ?? [p]) body.gear[e.slot] = e.item
    else if (name === 'entity_metadata') for (const m of p.metadata) body.data.set(m.key, m.value)
    else if (name === 'bed') body.lies = true
    else if (name === 'animation' && p.animation === 2) body.lies = false
  }

  lies () { return this.protocol < POSES_FROM ? this.body?.lies : this.body?.data.get(6) === 2 }
  invisible () { return Boolean((this.body?.data.get(0) ?? 0) & INVISIBLE) }
  mount () { return seats(this.packets).get(this.body?.id) ?? null }
}

export default {
  name: 'other-player',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const heard = listen(client)
    const eye = await watcher(ctx, NAME)
    const lift = client.lift ?? 0
    const [a, b, c, d] = (await entityData(server, NAME, 'UUID')).map(n => (Number(n) >>> 0).toString(16).padStart(8, '0'))
    const sight = new Sight(protocol, `${a}-${b.slice(0, 4)}-${b.slice(4)}-${c.slice(0, 4)}-${c.slice(4)}${d}`)
    const look = () => { for (const p of heard.packets.splice(0)) sight.see(p); return sight }
    const rows = []

    /** What the client has of them that isn't as the server has it. */
    const wrong = async () => {
      const { bodies, body } = look()
      if (!body) return bodies.size ? `there ${bodies.size} times` : 'not there'
      const [x, y, z] = await entityData(server, NAME, 'Pos')
      const off = Math.hypot(body.x - x, body.y - y - lift, body.z - z)
      if (off > 0.2) return `${off.toFixed(1)} blocks from where the server has them, at ${body.x.toFixed(1)} ${(body.y - lift).toFixed(1)} ${body.z.toFixed(1)} for ${x.toFixed(1)} ${y.toFixed(1)} ${z.toFixed(1)}`
      for (const [slot, item] of Object.entries(GEAR)) {
        const n = protocol < 107 && slot > 0 ? slot - 1 : slot
        const has = clientStack(protocol, body.gear[n])?.name
        if (has !== item) return `without the ${item}: ${has ?? 'nothing'}`
      }
      if (sight.lies()) return 'lying'
      if (sight.invisible()) return 'invisible'
      return null
    }
    const agrees = async when => {
      const start = Date.now()
      let why
      while ((why = await wrong()) && Date.now() - start < 4000) await ctx.idle(100)
      rows.push({ when, ms: Date.now() - start })
      if (why) ctx.problem(`${when}: the other player is ${why}`)
    }
    const gone = async when => { if (!await ctx.until(() => look().bodies.size === 0, 4000)) ctx.problem(`${when}: the client still has the other player`) }
    const sees = async (what, test) => { if (!await ctx.until(() => test(look()), 3000)) ctx.problem(`${what}, and the client does not show it`) }

    try {
      await server.order('gamerule minecraft:keep_inventory true')
      await server.order(`spawnpoint ${NAME} ${spot(at(2, 0, 3))}`)
      await server.order(`tp ${NAME} ${PLACE} 180 0`)
      await server.order(`item replace entity ${NAME} weapon.mainhand with minecraft:iron_sword`)
      await server.order(`item replace entity ${NAME} armor.head with minecraft:iron_helmet`)
      await agrees('dressed')
      await eye.client.walkTo(HOME.x + 3.5, HOME.z + 4.5)
      await agrees('after a walk')

      await server.order(`tp ${NAME} ${FAR}`)
      await gone('far away')
      await ctx.idle(700)
      await server.order(`tp ${NAME} ${PLACE} 180 0`)
      await agrees('back from far away')

      await server.order(`kill ${NAME}`)
      await ctx.idle(1500)
      await agrees('after their death')

      await server.order('execute in minecraft:the_nether run forceload add 0 0')
      await server.askLoaded('execute in minecraft:the_nether run fill 2 99 2 14 99 14 minecraft:stone', 15000)
      await server.askLoaded('execute in minecraft:the_nether run fill 2 100 2 14 102 14 minecraft:air')
      await server.order(`execute in minecraft:the_nether run tp ${NAME} 8.5 100 8.5`)
      await gone('in the Nether')
      await ctx.idle(500)
      await server.order(`execute in minecraft:overworld run tp ${NAME} ${PLACE} 180 0`)
      await agrees('back from the Nether')

      await server.order(`gamemode spectator ${NAME}`)
      await gone('a spectator')
      await server.order(`gamemode survival ${NAME}`)
      await server.order(`tp ${NAME} ${PLACE} 180 0`)
      await agrees('no longer a spectator')

      await server.order(`effect give ${NAME} minecraft:invisibility 30 0 true`)
      await sees('they are invisible', s => s.invisible())
      await server.order(`effect clear ${NAME}`)
      await agrees('no longer invisible')

      const pig = await summon(ctx, heard, 'pig', { x: HOME.x + 3.5, z: HOME.z + 3.5 })
      await server.order(`ride ${NAME} mount ${pig.selector}`)
      await sees('they ride a pig', s => s.mount() === pig.id)
      await server.order(`ride ${NAME} dismount`)
      await sees('they got off the pig', s => s.mount() === null)
      await server.ask(`tp ${pig.selector} 8 -400 8`)
      await server.order(`tp ${NAME} ${PLACE} 180 0`)
      await agrees('off the pig')

      await server.order('time set midnight')
      const foot = at(2, 0, 4)
      await server.setBlock(foot, 'red_bed[facing=south,part=foot]')
      await server.setBlock(at(2, 0, 5), 'red_bed[facing=south,part=head]')
      ctx.touch(foot, 'red_bed')
      ctx.touch(at(2, 0, 5), 'red_bed')
      await eye.client.place(foot, 1)
      if (await ctx.until(async () => await entityData(server, NAME, 'sleeping_pos') !== null, 3000)) {
        await sees('they lie in a bed', s => s.lies())
        action(eye.client, 'stop_sleeping')
        await agrees('up from the bed')
      } else ctx.problem('the server does not let them sleep')
      await server.order('time set noon')

      // Now the one who looks.
      await server.order(`execute in minecraft:the_nether run tp ${ctx.username} 8.5 100 8.5`)
      await ctx.idle(1500)
      if (look().bodies.size) ctx.problem('the player is in the Nether, and the client still has the other one')
      await server.order(`execute in minecraft:overworld run tp ${ctx.username} ${HOME.x + 0.5} ${HOME.y} ${HOME.z + 0.5} 0 0`)
      await agrees('after the player was in the Nether')
      await server.order(`spawnpoint ${ctx.username} ${spot(HOME)}`)
      await server.order(`kill ${ctx.username}`)
      await ctx.idle(1500)
      await agrees('after the death of the player')
    } finally {
      // The server keeps what they have, and the next stage may need their bare fist.
      await server.ask(`clear ${NAME}`)
      await eye.quit()
      heard.stop()
      await server.ask('execute in minecraft:the_nether run forceload remove 0 0')
      await server.ask('time set noon')
      await server.ask('gamerule minecraft:keep_inventory false')
      for (const z of [4, 5]) await server.ask(`setblock ${spot(at(2, 0, z))} minecraft:air`)
    }
    return { rows }
  }
}
