// What a mob or a cart shows for a moment because the server says so by a number (`entity_status`). Some of these numbers
// changed, and a game that doesn't know one shows nothing.
import { HOME, at, spot } from '../context.js'
import { listen, moodShown, summon } from '../entities.js'

export default {
  name: 'signs',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const heard = listen(client)
    const rail = at(3, 0, 3)
    const under = { ...rail, y: rail.y - 1 }
    const unit = protocol < 107 ? 32 : 1
    try {
      // A minecart with TNT that a rail lights flashes for four seconds before it goes off.
      await server.setBlock(under, 'redstone_block')
      await server.setBlock(rail, 'activator_rail[powered=true]')
      ctx.touch(rail, 'activator_rail')
      const from = Date.now()
      await server.order(`summon minecraft:tnt_minecart ${rail.x + 0.5} ${rail.y} ${rail.z + 0.5} {Tags:["lit"]}`)
      const cart = await ctx.until(() => heard.since(from, /^spawn_entity$/).find(({ data }) => Math.hypot(data.x / unit - rail.x - 0.5, data.z / unit - rail.z - 0.5) < 0.5), 2000)
      if (!cart) throw new Error('the minecart never reached the client')
      const lit = protocol < 776 ? 10 : 70
      const told = () => heard.since(from, /^entity_status$/).filter(({ data }) => data.entityId === cart.data.entityId).map(({ data }) => data.entityStatus)
      if (!await ctx.until(() => told().includes(lit), 2000)) ctx.problem(`a minecart with TNT is lit, and the client is told ${told().join() || 'nothing'} in place of ${lit}`)

      // Who feeds a nautilus sees whether it is theirs now, also where it is a squid.
      const place = { x: HOME.x + 0.5, z: HOME.z + 2.5 }
      await client.select(0)
      await ctx.give(36, 'pufferfish', 5)
      const nautilus = await summon(ctx, heard, 'nautilus', place)
      await ctx.idle(200)
      const fed = Date.now()
      await client.useEntity(nautilus.id)
      if (!await ctx.until(() => moodShown(ctx, heard, nautilus, place, fed, [6, 7]), 2000)) ctx.problem('a nautilus is fed, and the client shows neither hearts nor smoke')
      return { lit: told() }
    } finally {
      await server.ask(`clear ${ctx.username}`)
      await server.ask('kill @e[type=minecraft:nautilus]')
      heard.stop()
      await server.ask('kill @e[tag=lit]')
      await server.ask(`setblock ${spot(rail)} minecraft:air`)
      await server.ask(`setblock ${spot(under)} minecraft:grass_block`)
      await ctx.idle(200)
    }
  }
}
