// Blocks an older game breaks at one click, such as a lantern shown as a torch, and the server doesn't. The player clicks once
// and stands still. The block is gone when its time is up on the server, no later, and one that takes long is back in sight until
// then, so that nobody walks into what they think is gone. Then three in a row, clicked faster than the server breaks them. Last a
// player who keeps the button down at one that takes long: it breaks once more at the end, not again and again.
import { at } from '../context.js'

const HERE = at(2, 0, 0)
/** The block, the tool, and how many ticks the server needs. A lightning rod by hand takes fifteen seconds, which nobody waits for. */
const CASES = [
  ['lantern', null, 105], ['lantern', 'iron_pickaxe', 18], ['amethyst_cluster', null, 45], ['lightning_rod', null, 300],
  ['candle', null, 3], ['bamboo', null, 30], ['oak_wall_hanging_sign[facing=north]', null, 30]
]
const TICK = 50
/** Three of each, as quickly as a player clicks: the server digs on at one block at a time. */
const ROWS = [['lantern', 'iron_pickaxe', 18], ['turtle_egg', null, 15], ['candle', null, 3]]
const ROW = [at(2, 0, -1), HERE, at(2, 0, 1)]
const NEXT_CLICK = 250
/**
 * With so much haste a golden axe breaks a chest at one click. A copper chest, which older games have a chest for, it isn't meant
 * for. The client may break it at the first click, at one that comes before it has its speed, and at the end.
 */
const HELD = { block: 'copper_chest', tool: 'golden_axe', haste: 26, ticks: 47, hits: 3 }
/** From so many ticks on the engine shows the block again (`LONG` in `engine/dig_speed.calx`). */
const LONG = 30
/** The most ticks this stage waits for. */
const PATIENCE = 120
/** How long the question to the host, the answer and a look at the server may take, in milliseconds. */
const SLACK = 600

export default {
  name: 'one-click',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client } = ctx
    const slack = SLACK + 2 * (ctx.options.latency ?? 0)
    const rows = []
    for (const [block, tool, ticks] of CASES) {
      if (tool) await ctx.give(36, tool)
      await client.select(tool ? 0 : 8)
      await ctx.put(HERE, block)
      await ctx.idle(300)
      const ms = client.digMs(HERE)
      const due = ticks * TICK
      // A game that has the block digs it itself, and the levels of haste that hurry it only come close to the server's speed.
      const latest = due * (ms > 0 ? 1.2 : 1) + slack
      const wait = ticks <= PATIENCE
      const start = Date.now()
      await client.dig(HERE, { ms })
      let [back, gone, clear] = [null, null, null]
      for (let asked = 0; Date.now() - start < (wait ? latest : slack) && !(gone && clear);) {
        const shown = !client.block(HERE)?.air
        if (shown) { back ??= Date.now() - start; clear = null } else clear ??= Date.now() - start
        if (!gone && Date.now() - asked > 100) {
          asked = Date.now()
          if (await server.hasBlock(HERE, 'air')) gone = Date.now() - start
        }
        await ctx.idle(25)
      }
      const what = `${block} by ${tool ?? 'hand'}`
      const evidence = () => ctx.packets(/block_dig|block_change|acknowledge/, start, 14)
      rows.push(`${what} ${ms}/${due} ms: ${back == null ? 'not back' : `back ${back}`}, ${gone == null ? 'not through' : `through ${gone}`}`)
      if (ms === 0 && ticks > LONG && (back ?? Infinity) > slack) ctx.problem(`${what}: takes the server ${due} ms, and the client ${back == null ? 'never shows it again' : `shows it again after ${back} ms`}`, evidence())
      if (wait && gone == null) ctx.problem(`${what}: takes the server ${due} ms, and is still there after ${latest} ms`, evidence())
      else if (wait && clear == null) ctx.problem(`${what}: broken on the server after ${gone} ms, but the client still shows it`, evidence())
      else if (gone != null && gone < due * 0.7 - TICK) ctx.problem(`${what}: takes the server ${due} ms, and is gone after ${gone} ms`, evidence())
      await server.setBlock(HERE, 'air')
      await server.ask('kill @e[type=minecraft:item]')
      await ctx.idle(300)
    }
    for (const [block, tool, ticks] of ROWS) {
      if (tool) await ctx.give(36, tool)
      await client.select(tool ? 0 : 8)
      for (const pos of ROW) await ctx.put(pos, block)
      await ctx.idle(300)
      const start = Date.now()
      const ms = client.digMs(ROW[0])
      for (const pos of ROW) {
        await client.dig(pos, { ms })
        await ctx.idle(NEXT_CLICK)
      }
      const latest = 3 * (Math.max(ticks * TICK, ms) * 1.2 + NEXT_CLICK) + slack
      const back = new Set()
      const left = new Set(ROW)
      while (left.size && Date.now() - start < latest) {
        for (const pos of ROW) {
          if (!client.block(pos)?.air) back.add(pos)
          if (left.has(pos) && await server.hasBlock(pos, 'air')) left.delete(pos)
        }
        await ctx.idle(25)
      }
      const took = Date.now() - start
      const what = `three of ${block} by ${tool ?? 'hand'}`
      rows.push(`${what} ${ms} ms each: through ${left.size ? `with ${3 - left.size}` : took}, back ${back.size}`)
      const evidence = () => ctx.packets(/block_dig|block_change|acknowledge/, start, 30)
      if (left.size) ctx.problem(`${what}: ${left.size} still there after ${took} ms`, evidence())
      else if (back.size && ms === 0) ctx.problem(`${what}: ${back.size} of them came back for a moment`, evidence())
      for (const pos of ROW) await server.setBlock(pos, 'air')
      await server.ask('kill @e[type=minecraft:item]')
      await ctx.idle(300)
    }
    rows.push(await held(ctx, slack))
    await ctx.compare()
    return { rows, summary: rows.join(', ') }
  }
}

async function held (ctx, slack) {
  const { server, client, username } = ctx
  const { block, tool, haste, ticks, hits } = HELD
  await server.order(`effect give ${username} minecraft:haste 60 ${haste} true`)
  await ctx.give(36, tool)
  await client.select(0)
  await ctx.put(HERE, block)
  await ctx.idle(500)
  const due = ticks * TICK
  const alone = client.digMs(HERE)
  const start = Date.now()
  const time = () => Date.now() - start
  let [broken, gone] = [0, null]
  const watching = (async () => {
    while (gone == null && time() < due + slack) {
      if (await server.hasBlock(HERE, 'air')) gone = time()
      else await ctx.idle(100)
    }
  })()
  while (gone == null && time() < due + slack) {
    if (!client.block(HERE)?.air) {
      await client.dig(HERE, { ms: client.digMs(HERE) })
      broken++
    }
    await ctx.idle(TICK)
  }
  await watching
  const evidence = () => ctx.packets(/block_dig|block_change|acknowledge|entity_effect|attributes/, start, 30)
  const what = `${block} with the button held`
  if (gone == null) ctx.problem(`${what}: takes the server ${due} ms, and is still there after ${due + slack} ms`, evidence())
  else if (gone < due * 0.7 - TICK) ctx.problem(`${what}: takes the server ${due} ms, and is gone after ${gone} ms`, evidence())
  if (broken > hits) ctx.problem(`${what}: the client broke it ${broken} times`, evidence())
  // Its own speed is back for the next one.
  await ctx.put(HERE, block)
  await ctx.idle(500)
  if (client.digMs(HERE) !== alone) ctx.problem(`${what}: the next one takes the client ${client.digMs(HERE)} ms, and this one took ${alone}`, evidence())
  await server.setBlock(HERE, 'air')
  await server.order(`effect clear ${username}`)
  await server.ask('kill @e[type=minecraft:item]')
  return `${what} ${alone}/${due} ms: broken ${broken} times, through ${gone}`
}
