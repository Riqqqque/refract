// Walking over and into blocks the client has another shape for. The server takes no move into a block that
// wasn't touched before, and puts the player back without a word in its log. So a stand-in that is lower,
// narrower or not solid at all makes the player bounce on it, or stops them at nothing.
import { at, HOME, spot } from '../context.js'

const IN_FLOOR = at(2, -1, 0)
const IN_THE_WAY = at(2, 0, 0)
const BEHIND = at(3, 0, 0)
/** Laid in the floor, and walked over. */
const OVER = [
  'soul_soil', 'barrel', 'shulker_box', 'red_shulker_box', 'candle_cake', 'sculk_sensor', 'turtle_egg[eggs=4]', 'sniffer_egg',
  'decorated_pot', 'hopper', 'honey_block', 'mud', 'dirt_path', 'chest', 'soul_sand'
]
/** Put in the way, and walked into. */
const INTO = [
  'lantern', 'end_rod', 'lightning_rod', 'candle', 'amethyst_cluster', 'bamboo', 'campfire', 'oak_wall_hanging_sign[facing=north]', 'sea_pickle[waterlogged=false]',
  'iron_chain', 'pointed_dripstone', 'piglin_head', 'scaffolding', 'conduit[waterlogged=false]', 'stonecutter', 'lectern',
  'ladder[facing=west]', 'oak_shelf[facing=west]', 'lily_pad', 'big_dripleaf', 'pitcher_crop[age=4]'
]

/** Up a ladder four high, with the forward key held against it. */
async function climb (ctx) {
  const { server, client } = ctx
  const [x, z] = [IN_THE_WAY.x, IN_THE_WAY.z]
  const fill = (px, block) => server.order(`fill ${px} ${HOME.y} ${z} ${px} ${HOME.y + 3} ${z} minecraft:${block}`)
  await fill(BEHIND.x, 'stone')
  await fill(x, 'ladder[facing=west]')
  await ctx.until(() => client.block({ x, y: HOME.y + 3, z })?.name === 'ladder', 2000)
  const moved = client.moved
  const start = Date.now()
  let top = 0
  await client.walkTo(HOME.x + 4.5, HOME.z + 0.5, () => { top = Math.max(top, client.position().y - HOME.y); return top >= 3 }, 4000)
  const back = client.moved - moved
  const row = { how: 'up', block: 'ladder', shown: `${Math.round(top * 10) / 10} high in ${Date.now() - start} ms`, back, to: Math.round((client.position().x - HOME.x) * 100) / 100 }
  if (back || top < 3) ctx.problem(`up a ladder: ${row.shown}, and the server put the player back ${back} times`)
  await fill(x, 'air')
  await fill(BEHIND.x, 'air')
  return row
}

export default {
  name: 'stand',
  timeoutMs: 150000,
  async run (ctx) {
    const { server, client } = ctx
    if (ctx.protocol > 775) return { skipped: 'the bot for 26.1 and newer knows no walls, so it walks into every block' }
    const rows = []
    const home = async () => {
      await server.order(`tp ${ctx.username} ${HOME.x + 0.5} ${HOME.y} ${HOME.z + 0.5} -90 0`)
      await ctx.until(() => Math.hypot(client.position().x - HOME.x - 0.5, client.position().z - HOME.z - 0.5) < 0.1, 2000)
      await ctx.idle(100 + (ctx.options.latency ?? 0))
    }
    const walk = async (how, block, pos) => {
      await home()
      if (pos === IN_THE_WAY) await server.setBlock(BEHIND, 'stone')
      const before = client.block(pos)?.state
      await ctx.put(pos, block)
      await ctx.until(() => client.block(pos)?.state !== before, 1000)
      const shown = client.block(pos)?.name
      const start = Date.now()
      const moved = client.moved
      // Until past the block, or no further on for half a second.
      let last = { x: -Infinity, at: start }
      await client.walkTo(HOME.x + 4.5, HOME.z + 0.5, () => {
        const { x } = client.position()
        if (x > last.x + 0.05) last = { x, at: Date.now() }
        return x > HOME.x + 3.4 || Date.now() - last.at > 500
      }, 3000)
      await ctx.idle(ctx.options.latency ?? 0)
      const back = client.moved - moved
      rows.push({ how, block, shown, back, to: Math.round((client.position().x - HOME.x) * 100) / 100 })
      if (back) ctx.problem(`${how} ${block} at ${spot(pos)}, shown as ${shown}: the server put the player back ${back} times`)
      await server.setBlock(pos, pos === IN_FLOOR ? 'grass_block' : 'air')
      if (pos === IN_THE_WAY) await server.setBlock(BEHIND, 'air')
      ctx.touched.delete(spot(pos))
    }
    await home()
    rows.push(await climb(ctx))
    for (const block of OVER) await walk('over', block, IN_FLOOR)
    for (const block of INTO) await walk('into', block, IN_THE_WAY)
    await home()
    await server.ask('kill @e[type=minecraft:item]')
    await ctx.compare()
    return { rows, summary: rows.map(r => `${r.block.replace(/\[.*/, '')} ${r.shown} ${r.back} (${r.to})`).join(', ') }
  }
}
