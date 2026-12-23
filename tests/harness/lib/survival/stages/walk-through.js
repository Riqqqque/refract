// Walking, running and jumping through small blocks an older client has nothing for, such as a lantern shown as a torch. On the
// server the player steps over the low ones and goes around the high ones. It doesn't put them back, and has them where the
// client does once they are through. A client that has the block itself stops at it, or steps on it.
import { at, HOME } from '../context.js'
import { entityData } from '../entities.js'

const [WALK, RUN, JUMP] = ['walks', 'runs', 'jumps']
/**
 * How, and what is in the way: a block and where, from the player's place. Then how often the server may put the player back:
 * once where there is no room on top of the block, which Refract can't know before.
 */
const WAYS = [
  [WALK, 'a lantern', [['lantern', 2, 0, 0]]],
  [WALK, 'four candles', [['candle[candles=4]', 2, 0, 0]]],
  [WALK, 'amethyst', [['amethyst_cluster', 2, 0, 0]]],
  [WALK, 'an end rod', [['end_rod', 2, 0, 0]]],
  [WALK, 'bamboo', [['bamboo', 2, 0, 0], ['bamboo', 2, 1, 0]]],
  [WALK, 'a sign on a wall', [['stone', 2, 0, 1], ['oak_wall_hanging_sign[facing=west]', 2, 0, 0]]],
  [WALK, 'a lantern that hangs', [['stone', 2, 2, 0], ['lantern[hanging=true]', 2, 1, 0]]],
  [WALK, 'amethyst that hangs', [['stone', 2, 2, 0], ['amethyst_cluster[facing=down]', 2, 1, 0]]],
  [WALK, 'a lantern on a slab', [['stone_slab', 2, 0, 0], ['stone_slab', 3, 0, 0], ['lantern', 3, 1, 0]]],
  [WALK, 'three in a row', [['lantern', 2, 0, 0], ['candle[candles=3]', 3, 0, 0], ['lantern', 4, 0, 0]]],
  [WALK, 'two high ones in a row', [['end_rod', 2, 0, 0], ['bamboo', 4, 0, 0], ['bamboo', 4, 1, 0]]],
  [WALK, 'a passage with a lantern', [['stone', 2, 0, -1], ['stone', 2, 1, -1], ['stone', 2, 0, 1], ['stone', 2, 1, 1], ['lantern', 2, 0, 0]]],
  [WALK, 'a lantern under a low ceiling', [['stone', 2, 2, 0], ['lantern', 2, 0, 0]], 1],
  [RUN, 'a lantern', [['lantern', 2, 0, 0]]],
  [RUN, 'bamboo', [['bamboo', 2, 0, 0], ['bamboo', 2, 1, 0]]],
  [RUN, 'a lantern that hangs', [['stone', 2, 2, 0], ['lantern[hanging=true]', 2, 1, 0]]],
  [RUN, 'three in a row', [['lantern', 2, 0, 0], ['end_rod', 3, 0, 0], ['candle[candles=3]', 4, 0, 0]]],
  [JUMP, 'a lantern', [['lantern', 2, 0, 0]]],
  [JUMP, 'an end rod', [['end_rod', 2, 0, 0]]]
]

export default {
  name: 'walk-through',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client } = ctx
    if (ctx.protocol > 775) return { skipped: 'the bot for 26.1 and newer knows no walls, so it walks into every block' }
    const latency = ctx.options.latency ?? 0
    const rows = []
    for (const [how, what, blocks, most = 0] of WAYS) {
      await server.order(`tp ${ctx.username} ${HOME.x + 0.5} ${HOME.y} ${HOME.z + 0.5} -90 0`)
      await ctx.until(() => Math.hypot(client.position().x - HOME.x - 0.5, client.position().z - HOME.z - 0.5) < 0.1, 2000)
      for (const [block, x, y, z] of blocks) await ctx.put(at(x, y, z), block)
      await ctx.idle(100 + latency)
      const moved = client.moved
      let last = { x: -Infinity, at: Date.now() }
      const going = client.walkTo(HOME.x + 6.5, HOME.z + 0.5, () => {
        const { x } = client.position()
        if (x > last.x + 0.05) last = { x, at: Date.now() }
        return Date.now() - last.at > 500
      }, 4000, { run: how === RUN })
      if (how === JUMP) {
        await ctx.until(() => client.position().x > HOME.x + 1.2, 1500)
        await client.jump(() => {})
      }
      await going
      await ctx.idle(200 + latency)
      const back = client.moved - moved
      const [here, there] = [client.position(), await entityData(server, ctx.username, 'Pos')]
      const apart = Math.max(Math.abs(here.x - there[0]), Math.abs(here.y - there[1]), Math.abs(here.z - there[2]))
      rows.push(`${how} ${what} ${Math.round((here.x - HOME.x) * 100) / 100}`)
      if (back > most) ctx.problem(`the player ${how} through ${what}: the server put them back ${back} times`)
      if (apart > 0.05) ctx.problem(`the player ${how} through ${what}: they are at ${[here.x, here.y, here.z].map(v => v.toFixed(2)).join(' ')}, and the server has them at ${there.map(v => v.toFixed(2)).join(' ')}`)
      for (const [, x, y, z] of blocks.toReversed()) await server.setBlock(at(x, y, z), 'air')
    }
    await server.ask('kill @e[type=minecraft:item]')
    await ctx.compare()
    return { summary: rows.join(', ') }
  }
}
