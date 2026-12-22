// Hitting something and being hit. The server works out the damage from how long the attack has
// charged, so the same sword must do the same to the same animal whatever the client's version.
import { HOME } from '../context.js'
import { entityData, hit, listen, summon } from '../entities.js'
import { pushOf } from '../player.js'

/** An iron sword does 6, once it has charged for 12.5 ticks. */
const SWORD = 6
const CHARGED = 800
const TOUGH = 200
const round = n => Math.round(n * 100) / 100

export default {
  name: 'fight',
  timeoutMs: 40000,
  async run (ctx) {
    const { server, client } = ctx
    const latency = ctx.options.latency ?? 0
    const heard = listen(client)
    try {
      await ctx.give(36, 'iron_sword')
      const [x, z] = [HOME.x + 0.5, HOME.z + 0.5]
      const cow = await summon(ctx, heard, 'cow', { x, z: z + 2 })
      await server.order(`attribute ${cow.selector} minecraft:max_health base set ${TOUGH}`)
      await server.order(`data merge entity ${cow.selector} {Health:${TOUGH}f}`)
      const beside = await summon(ctx, heard, 'chicken', { x: x + 1, z: z + 2 })

      const rows = []
      for (let n = 0; n < 3; n++) {
        await ctx.idle(CHARGED)
        const before = [await cow.health(), await beside.health()]
        const start = Date.now()
        hit(client, cow.id)
        await ctx.until(async () => await cow.health() < before[0], 500 + latency)
        await ctx.idle(100 + latency)
        const told = heard.since(start, /^(entity_status|damage_event)$/).some(p => p.data.entityId === cow.id && (p.name === 'damage_event' || p.data.entityStatus === 2))
        rows.push({ damage: round(before[0] - await cow.health()), swept: round(before[1] - await beside.health()), told })
      }
      const damage = rows.map(r => r.damage)
      if (damage.some(d => d !== SWORD)) ctx.problem(`a charged iron sword did ${damage.join(', ')} damage, not ${SWORD}`)
      // The chicken has 4 health and loses 1 to each sweep.
      if (rows.some(r => r.swept !== 1)) ctx.problem(`a charged hit swept ${rows.map(r => r.swept).join(', ')} off the animal beside, not 1`)
      if (rows.some(r => !r.told)) ctx.problem('the client was never told that the animal was hurt', ctx.packets(/entity_status|damage_event/))

      // Both sides have the same health after a blow.
      const zombie = await summon(ctx, heard, 'zombie', { x, z: z - 3 })
      const start = Date.now()
      await server.order(`damage ${ctx.username} 4 minecraft:mob_attack by ${zombie.selector}`)
      const shown = await ctx.until(() => heard.since(start, /^update_health$/).at(-1)?.data.health, 1000 + latency)
      const health = await entityData(server, ctx.username, 'Health')
      if (shown !== health) ctx.problem(`the client shows ${shown} health after a zombie's blow, the server has ${health}`)
      if (!heard.since(start, /^entity_velocity$/).some(p => p.data.entityId === client.selfId())) ctx.problem('the blow did not push the player')

      // A wind charge bursts on the ground beside the player: a push away from it and up, on top of their own motion.
      await server.ask('kill @e[type=!minecraft:player]')
      await server.order(`tp ${ctx.username} ${x} -60 ${z} 180 0`)
      await ctx.idle(700 + latency)
      // One that hangs in the air flies off the way the player looks who hits it.
      const charge = await summon(ctx, heard, 'wind_charge', { x, y: -58.5, z: z - 2.3, nbt: ',Motion:[0.0d,0.0d,0.0d],acceleration_power:0.0d' })
      await ctx.idle(400 + latency)
      hit(client, charge.id)
      const away = () => entityData(server, charge.selector, 'Pos').then(at => at && at[2] < z - 4)
      if (!await ctx.until(away, 1500 + latency)) ctx.problem('a wind charge was hit, and doesn\'t fly away', ctx.packets(/use_entity/))
      await server.ask('kill @e[type=!minecraft:player]')
      const burst = Date.now()
      await server.order(`summon minecraft:wind_charge ${x + 1} -58 ${z} {Motion:[0.0d,-0.6d,0.0d]}`)
      const push = await ctx.until(() => heard.since(burst, /^(?:add_entity_motion|explosion)$/).map(p => pushOf(p, client.selfId())).find(Boolean), 3000 + latency)
      if (!push) ctx.problem('a wind charge burst at the player, and did not push them', ctx.packets(/entity_velocity|explosion|add_entity_motion|spawn_entity/, burst))
      else if (!(push.x < 0 && push.y > 0)) ctx.problem(`a wind charge on the player's left pushed them by ${JSON.stringify(push)}`)
      return { damage, swept: rows.map(r => r.swept), health, push, summary: push && `a wind charge adds ${[push.x, push.y, push.z].map(round).join(', ')} to the player's motion` }
    } finally {
      heard.stop()
      await server.ask(`effect give ${ctx.username} minecraft:instant_health 1 5 true`)
    }
  }
}
