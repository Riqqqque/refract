// A cushion, which 26.3 brought. A right click sits the player down on it, the sneak key gets them up again, and a hit
// takes it along. An older client has a seat it can't see and something of ours to look at, which it aims at.
import { HOME } from '../context.js'
import { hit } from '../entities.js'
import { Mounts } from '../mount.js'
import { ride } from '../player.js'

/** What the player aims at, by the protocol: the cushion, an area of its size, or a falling carpet. */
const kind = protocol => protocol >= 777 ? 'cushion' : protocol >= 762 ? 'interaction' : 'falling carpet'

export default {
  name: 'cushion',
  timeoutMs: 40000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const mounts = new Mounts(ctx)
    const [x, y, z] = [HOME.x + 0.5, HOME.y, HOME.z + 2.5]
    const cushion = '@e[type=cushion,limit=1]'
    const lines = () => ctx.packets(/spawn_entity|passengers|attach_entity|entity_destroy|use_entity|attack|interact/)
    const there = async command => (await server.ask(command)).some(l => /Test passed/i.test(l))
    const sits = () => there(`execute as ${cushion} on passengers if entity @s[name=${ctx.username}]`)
    /** The ID of what the player aims at. 1.8 has three names for a falling block. */
    const target = () => protocol >= 762
      ? client.entityAt({ x, y, z }, 1, kind(protocol))
      : Object.values(client.bot.entities).find(e => /^falling_?(block|sand|objects)$/i.test(e.name) && Math.hypot(e.position.x - x, e.position.z - z) < 1)?.id ?? null
    try {
      await server.order(`tp ${ctx.username} ${HOME.x + 0.5} ${y} ${HOME.z + 0.5} 0 40`)
      await server.order(`clear ${ctx.username}`)
      await server.order(`summon cushion ${x} ${y} ${z} {color:"red"}`)
      const seen = await ctx.until(() => target(), 2000)
      if (seen == null) { ctx.problem('the client has nothing to aim at', lines()); return }

      await client.useEntity(seen)
      if (!await ctx.until(sits, 2000)) ctx.problem('a right click doesn\'t sit the player down', lines())
      if (!await ctx.until(() => mounts.riding != null, 1000)) ctx.problem('the client doesn\'t know that it sits', lines())
      if (!await ride(ctx, { shift: true }, async () => !await sits())) ctx.problem('the sneak key doesn\'t get the player up', lines())
      if (!await ctx.until(() => mounts.riding == null, 1000)) ctx.problem('the client doesn\'t know that it got up', lines())

      await client.select(0)
      hit(client, seen)
      if (!await ctx.until(async () => !await there(`execute if entity ${cushion}`), 2000)) { ctx.problem('a hit doesn\'t break it', lines()); return }
      if (!await ctx.until(() => target() == null, 1500)) ctx.problem('the cushion is gone, and the client still sees it', lines())
      return { summary: `sat down on a cushion (${kind(protocol)}), got up and broke it` }
    } finally {
      mounts.stop()
      await server.ask('kill @e[type=!minecraft:player]')
      await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
    }
  }
}
