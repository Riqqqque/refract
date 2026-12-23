// The other ways a player is moved: by a distance, several times at once, to where they already
// stand, off a vehicle and right after a respawn. Most of them while walking, so
// moves are on their way, and after each the server must follow the client again.
import { HOME } from '../context.js'

const far = (p, q) => Math.hypot(p.x - q.x, p.z - q.z)

export default {
  name: 'teleport-kinds',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client, username: me } = ctx
    const latency = ctx.options.latency ?? 0
    const rows = []
    const home = () => server.order(`tp ${me} ${HOME.x}.5 ${HOME.y} ${HOME.z}.5 0 0`)
    const place = async () => { const [x, y, z] = await server.data('Pos'); return { x, y, z } }

    const kind = async (name, move, { walk = true, settle = 800 } = {}) => {
      const mark = server.mark()
      let stop = false
      const from = client.position()
      const walking = walk ? client.walkTo(from.x + 12, from.z, () => stop) : null
      try {
        await ctx.idle(400)
        await move()
        await ctx.idle(latency)
      } finally {
        stop = true
        await walking
      }
      await ctx.idle(settle + 2 * latency)
      const refused = server.since(mark, /moved too quickly|moved wrongly/).length
      const apart = far(await place(), client.position())
      // Frozen? Two blocks on foot must arrive at the server.
      const before = await place()
      const at = client.position()
      await client.walkTo(at.x - 2, at.z)
      await ctx.idle(400 + latency)
      const walked = far(await place(), before)
      rows.push({ name, refused, apart: Number(apart.toFixed(3)), walked: Number(walked.toFixed(2)) })
      if (refused) ctx.problem(`${name}: the server refused ${refused} moves`)
      if (apart > 0.2) ctx.problem(`${name}: the client stands ${apart.toFixed(2)} blocks from where the server has it`)
      if (walked < 1) ctx.problem(`${name}: the client walked 2 blocks and the server moved it ${walked.toFixed(2)}`)
    }

    await kind('by a distance', () => server.order(`execute at ${me} run tp ${me} ~-6 ~ ~6`))
    await home()
    await ctx.idle(300 + latency)
    await kind('three at once', () => Promise.all([6, 2, -4].map(z => server.order(`tp ${me} 8.5 ${HOME.y} ${z}.5`))))
    await kind('to the same place', () => server.order(`execute at ${me} run tp ${me} ~ ~ ~`), { walk: false })
    await home()
    await ctx.idle(300 + latency)
    await server.order(`summon minecraft:minecart 8 ${HOME.y} 10 {Tags:["seat"]}`)
    await server.order(`ride ${me} mount @e[tag=seat,limit=1]`)
    await ctx.idle(500 + latency)
    await kind('off a minecart', () => server.order(`tp ${me} 4.5 ${HOME.y} 4.5`), { walk: false })
    await server.ask('kill @e[tag=seat]')
    await server.order('gamerule minecraft:keep_inventory true')
    await kind('right after a respawn', async () => {
      await server.order(`kill ${me}`)
      // The client asks to come back by itself.
      if (!await ctx.until(async () => !client.dead() && (await server.data('Health')) > 0, 8000)) throw new Error('no respawn')
      await server.order(`tp ${me} 4.5 ${HOME.y} 4.5`)
    }, { settle: 1500 })
    return { rows }
  }
}
