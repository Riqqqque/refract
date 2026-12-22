// Blows other than a plain hit (`fight`): out of a jump, at a run, and with a mace from above, and those a
// player gets from another. The server works them out from how the attacker moves, so each version's moves
// have to get there as they are. A second player must see who was hit and who died.
import { HOME } from '../context.js'
import { entityData, hit, listen, summon } from '../entities.js'
import { Keys, watcher } from '../player.js'

const TOUGH = 200
/** An iron sword does 6, half as much again out of a jump. */
const CRITICAL = 9
const CHARGED = 800
const round = n => Math.round(n * 100) / 100

/** Where the client has entity `id`. */
export function placeOf (client, id) {
  const e = client.bot ? client.bot.entities[id]?.position : client.world.mobs.get(id)
  return e ? { x: e.x, y: e.y - (client.lift ?? 0), z: e.z } : null
}

/** Whether a packet tells that `id` was hurt: from 1.19.4 on with who did it, before that as a state. */
const hurts = id => p => p.data.entityId === id && (p.name === 'damage_event' || p.name === 'hurt_animation' || (p.name === 'entity_status' && p.data.entityStatus === 2))
const HURT = /^(entity_status|damage_event|hurt_animation)$/

/** Whether a packet tells that `id` has no health left, which is what has a client play the death. 1.8 numbers its types otherwise. */
const dies = (id, protocol) => p => p.data.entityId === id && p.data.metadata?.some(m => m.value === 0 && (protocol === 47 ? [3] : [2, 3, 'float']).includes(m.type))

export default {
  name: 'blows',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client } = ctx
    const latency = ctx.options.latency ?? 0
    const me = client.selfId()
    const mine = listen(client)
    const eye = await watcher(ctx)
    const theirs = listen(eye.client)
    const [x, z] = [HOME.x + 0.5, HOME.z + 0.5]
    const seen = {}
    const target = async (what, dz = 2, nbt = '') => {
      await server.ask('kill @e[type=!minecraft:player]')
      const cow = await summon(ctx, mine, 'cow', { x, z: z + dz, nbt: `,Health:${TOUGH}f,attributes:[{id:"minecraft:max_health",base:${TOUGH}},{id:"minecraft:movement_speed",base:0}]${nbt}` })
      await ctx.idle(CHARGED)
      return cow
    }
    const lost = async cow => {
      await ctx.until(async () => await cow.health() < TOUGH, 700 + latency)
      return round(TOUGH - await cow.health())
    }
    /** How far a blow threw the cow, by the server, once the client has it there too. */
    const thrown = async (what, cow, from) => {
      await ctx.idle(900 + latency)
      const [px, , pz] = await entityData(server, cow.selector, 'Pos')
      const at = placeOf(client, cow.id)
      if (!at || Math.hypot(at.x - px, at.z - pz) > 0.1) ctx.problem(`${what}: the animal is at ${round(px)} ${round(pz)}, and the client has it at ${at ? `${round(at.x)} ${round(at.z)}` : 'no place'}`)
      return round(Math.hypot(px - x, pz - from))
    }
    try {
      await server.order(`tp ${ctx.username} ${x} ${HOME.y} ${z} 0 20`)
      await server.order(`tp RefractEye ${x - 4} ${HOME.y} ${z + 2} -90 0`)
      await ctx.give(36, 'iron_sword')
      await client.select(0)

      const falling = await target('a jump')
      const jumped = Date.now()
      let struck = false
      await client.jump(height => { if (!struck && height < 0.8) { struck = true; hit(client, falling.id) } })
      seen.critical = await lost(falling)
      if (seen.critical !== CRITICAL) ctx.problem(`an iron sword out of a jump did ${seen.critical} damage, not ${CRITICAL}`, ctx.packets(/position|use_entity|attack|flying/, jumped, 12))
      // The stars around a critical hit. 26.3 has fewer animations.
      if (!theirs.since(jumped, /^animation$/).some(p => p.data.entityId === falling.id && p.data.animation === (ctx.protocol >= 777 ? 1 : 4))) ctx.problem('another player doesn\'t see that the hit out of a jump was a critical one')
      if (!theirs.since(jumped, HURT).some(p => hurts(falling.id)(p))) ctx.problem('another player doesn\'t see that the animal was hurt')

      const still = await target('a hit', 2, ',NoAI:0b')
      hit(client, still.id)
      seen.thrown = await thrown('a hit', still, z + 2)
      const ran = await target('a hit at a run', 2, ',NoAI:0b')
      const keys = new Keys(client)
      keys.set({ sprint: true })
      await ctx.idle(100)
      hit(client, ran.id)
      seen.ran = await thrown('a hit at a run', ran, z + 2)
      keys.set({ sprint: false })
      if (!(seen.ran > seen.thrown + 0.5)) ctx.problem(`a hit at a run throws the animal ${seen.ran} blocks, and one from a stand ${seen.thrown}`)

      // A mace does more the further its owner has fallen, who isn't hurt by the fall.
      await ctx.give(36, 'mace')
      const below = await target('a mace')
      await server.order(`tp ${ctx.username} ${x} ${HOME.y + 7} ${z} 0 60`)
      // A bot of ours falls from where it knows itself to be, and hears of the new place later than the server says it.
      if (client.at) await ctx.until(() => client.at.y > HOME.y + 6, 2000)
      struck = false
      await client.fall(height => { if (!struck && height < 2) { struck = true; hit(client, below.id) } })
      seen.mace = await lost(below)
      if (!(seen.mace > 20)) ctx.problem(`a mace after a fall of 5 blocks did ${seen.mace} damage`)
      const health = await entityData(server, ctx.username, 'Health')
      if (health !== 20) ctx.problem(`the player has ${health} health after a blow with a mace from above`)

      // Another player's fist.
      await server.ask('kill @e[type=!minecraft:player]')
      await server.order(`tp ${ctx.username} ${x} ${HOME.y} ${z} 0 0`)
      await server.order(`tp RefractEye ${x} ${HOME.y} ${z + 2} 180 0`)
      await ctx.idle(CHARGED)
      const fist = Date.now()
      hit(eye.client, me)
      if (!await ctx.until(() => mine.since(fist, /^update_health$/).at(-1)?.data.health === 19, 1500)) ctx.problem('another player\'s fist takes no health for the client', ctx.packets(/update_health/))
      if (!mine.since(fist, HURT).some(hurts(me))) ctx.problem('the client isn\'t told that it was hurt', mine.since(fist, HURT).map(p => JSON.stringify(p)))
      if (!mine.since(fist, /^entity_velocity$/).some(p => p.data.entityId === me)) ctx.problem('another player\'s fist doesn\'t push the client')
      if (!theirs.since(fist, HURT).some(hurts(me))) ctx.problem('the one who hit doesn\'t see that the player was hurt')

      // And a death.
      const died = Date.now()
      await server.order(`kill ${ctx.username}`)
      if (!await ctx.until(() => theirs.since(died, /^entity_metadata$/).some(dies(me, ctx.protocol)), 1500)) ctx.problem('another player doesn\'t see the player die')
      if (!await ctx.until(async () => (await entityData(server, ctx.username, 'Health')) === 20, 6000)) ctx.problem('the player isn\'t back after a death')
      await server.order(`tp ${ctx.username} ${x} ${HOME.y} ${z} 0 0`)
      if (!await ctx.until(() => eye.client.hasEntity(me), 3000)) ctx.problem('another player doesn\'t see the player after a death')
      return seen
    } finally {
      mine.stop()
      theirs.stop()
      await eye.quit()
      await server.ask('kill @e[type=!minecraft:player]')
      await server.ask(`effect give ${ctx.username} minecraft:instant_health 1 5 true`)
      await server.ask(`clear ${ctx.username}`)
    }
  }
}
