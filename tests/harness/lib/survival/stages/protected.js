// Digging under spawn protection. The server refuses without sending the block, neither when the dig
// starts nor when it ends, so a client that took the block away has nothing to go by. The area
// is there only while the server has an op, and the bot is none (run.js sets its size).
//
// Then a door. A game up to 1.18.2 places both halves by itself and is told only of the lower one, so the bot does the same first.
// And a fence beside another, and dirt dug beside one: from 1.13 on such a game turns the fence that stands by itself, and so does the bot.
// In creative the dirt has to be back within a second.
import { HOME, at, spot } from '../context.js'

const RADIUS = 16
// The area ends between the blocks two and three to the east of the bot.
const SPAWN = { x: HOME.x + 2 - RADIUS, y: HOME.y, z: HOME.z }
const OP = 'RefractOp'
// Calcite loses a message to a region when the tick is short of time, and the step asks again every
// second, so on a busy machine a block can take a few seconds to come back.
const PATIENCE = 6000
/** The first protocol (1.19) that takes back what the server didn't do to a block. */
const TAKES_BACK_FROM = 759
/** The first protocol (1.13) that keeps how a fence is joined to what is beside it. */
const KEEPS_ARMS_FROM = 393

/** Runs `fn` while the area is there. */
export async function inArea ({ server }, fn) {
  try {
    await server.order(`setworldspawn ${spot(SPAWN)}`)
    await server.order(`op ${OP}`)
    await fn()
  } finally {
    await server.order(`deop ${OP}`)
    await server.order('setworldspawn 0 -60 0')
  }
}

export default {
  name: 'protected',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client } = ctx
    const wait = 1000 + (ctx.options.latency ?? 0)
    const rows = []
    const dig = async (what, blocks, allowed, settle) => {
      for (const [pos, block] of blocks) await ctx.put(pos, block)
      const before = blocks.map(([pos]) => client.block(pos)?.name)
      const start = Date.now()
      for (const [pos] of blocks) await client.dig(pos, { ms: client.digMs(pos) })
      await ctx.idle(settle)
      const missing = () => !allowed && blocks.some(([pos], n) => client.block(pos)?.name !== before[n])
      while (missing() && Date.now() - start < settle + PATIENCE) await ctx.idle(100)
      const ms = Date.now() - start
      for (const [n, [pos, block]] of blocks.entries()) {
        const shown = client.block(pos)?.name
        const own = client.toClient?.(pos) ?? pos
        const again = client.packets.filter(p => p.at >= start && p.name === 'block_change' && spot(p.data.location) === spot(own) && p.data.type !== 0).length
        rows.push({ what, block, before: before[n], shown, again, ms })
        const evidence = () => ctx.packets(/block_dig|block_change|acknowledge/, start, 12)
        if (await server.hasBlock(pos, block) === allowed) ctx.problem(`${what}: the server ${allowed ? 'refused' : 'allowed'} the dig of ${block} at ${spot(pos)}`, evidence())
        else if (!allowed && shown !== before[n]) ctx.problem(`${what}: the server refused the dig of ${block}, but the client shows ${shown}`, evidence())
        else if (allowed && !client.block(pos)?.air) ctx.problem(`${what}: the client still shows ${shown} where it dug ${block}`, evidence())
        // A block that comes back for a moment is a block the step should not have asked for.
        else if (allowed && again) ctx.problem(`${what}: ${block} came back ${again} times while it was dug`, evidence())
      }
    }
    await inArea(ctx, async () => {
      await ctx.give(36, 'diamond_shovel')
      await client.select(8)
      // Not where a stage before may have dug: the server takes a finish at the last place it
      // allowed a start, whatever has happened since.
      await dig('by hand', [[at(2, 0, 3), 'dirt']], false, wait)
      // One click breaks a flower, so there is no finish to wait for: it may take two seconds.
      await dig('a flower', [[at(2, 0, 1), 'dandelion']], false, 2500 + wait)
      await dig('three flowers', [[at(2, 0, -1), 'dandelion'], [at(1, 0, 2), 'dandelion'], [at(1, 0, -2), 'dandelion']], false, 2500 + wait)
      await dig('outside the area', [[at(3, 0, 0), 'dirt'], [at(3, 0, 1), 'dandelion']], true, 2500 + wait)
      await client.select(0)
      await dig('fast', [[at(0, 0, -2), 'dirt'], [at(2, 0, -2), 'dirt'], [at(2, 0, 2), 'dirt'], [at(0, 0, 2), 'dirt']], false, wait)
      await dig('fast, outside the area', [[at(3, 0, -2), 'dirt'], [at(3, 0, -1), 'dirt'], [at(3, 0, 1), 'dirt'], [at(3, 0, 2), 'dirt']], true, wait)
      if (ctx.protocol < TAKES_BACK_FROM) {
        const { blocksByName } = client.bot.registry
        const door = blocksByName.oak_door ?? blocksByName.wooden_door
        const lower = at(2, 0, 1)
        const upper = at(2, 1, 1)
        await server.setBlock(lower, 'air')
        await ctx.give(36, 'cherry_door', 2)
        await client.select(0)
        await ctx.idle(200)
        const start = Date.now()
        for (const pos of [lower, upper]) client.bot._updateBlockState(client.toClient(pos), ctx.protocol >= 393 ? door.defaultState : door.id << 4)
        const guessed = !client.block(upper)?.air
        await client.place(at(2, -1, 1), 1)
        const gone = await ctx.until(() => client.block(lower)?.air && client.block(upper)?.air, PATIENCE)
        rows.push({ what: 'a door', block: 'cherry_door', before: 'air', shown: client.block(upper)?.name, again: 0, ms: Date.now() - start })
        if (!guessed) ctx.problem('a door: the bot never had the upper half')
        else if (!gone) ctx.problem(`a door: the server refused it, but the client shows ${client.block(lower)?.name} and ${client.block(upper)?.name} above it`, ctx.packets(/block_place|block_change|acknowledge/, start, 12))
      }
      if (ctx.protocol >= KEEPS_ARMS_FROM && ctx.protocol < TAKES_BACK_FROM) {
        const { minStateId, maxStateId } = client.bot.registry.blocksByName.oak_fence
        const beside = at(2, 0, 1)
        const post = at(2, 0, 2)
        const refused = async (what, block, act, patience = PATIENCE) => {
          await server.setBlock(beside, block)
          await ctx.put(post, 'oak_fence')
          await ctx.idle(300)
          const { state } = client.block(post)
          const start = Date.now()
          client.bot._updateBlockState(client.toClient(post), state === minStateId ? maxStateId : minStateId)
          const guessed = client.block(post).state !== state
          await act()
          const back = await ctx.until(() => client.block(post)?.state === state && Boolean(client.block(beside)?.air) === (block === 'air'), patience)
          rows.push({ what, block: 'oak_fence', before: state, shown: client.block(post)?.state, again: 0, ms: Date.now() - start })
          if (!guessed) ctx.problem(`${what}: the bot never turned the fence`)
          else if (!back) ctx.problem(`${what}: the server refused it, but the client shows ${client.block(beside)?.name} there and the fence beside it in state ${client.block(post)?.state}, not ${state}`, ctx.packets(/block_place|block_dig|block_change|acknowledge/, start, 12))
        }
        await ctx.give(36, 'oak_fence', 2)
        await client.select(0)
        await refused('a fence beside a fence', 'air', () => client.place(at(2, -1, 1), 1))
        await client.select(8)
        await refused('dirt beside a fence', 'dirt', () => client.dig(beside, { ms: client.digMs(beside) }))
        // In creative the first hit breaks a block, so nobody has to wait whether the server is only slower.
        await server.order(`gamemode creative ${ctx.username}`)
        await refused('dirt beside a fence, in creative', 'dirt', () => client.dig(beside, { ms: 0 }), wait)
        await server.order(`gamemode survival ${ctx.username}`)
        await server.setBlock(beside, 'air')
      }
      await ctx.compare()
    })
    return { rows, summary: rows.map(r => `${r.what}: ${r.block} ${r.shown}${r.again ? ` (sent ${r.again} times)` : ''}`).join(', ') }
  }
}
