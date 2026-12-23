// A bucket or a boat the server doesn't let the player use. The game uses it before the server has a say. Up to 1.18.2 it never takes
// back what that did to a block, and on no version what it did to the stack (`engine/pours.calx`). The bot does here what the game does:
// it changes its own block, where it wouldn't take that back, and its own stack.
import { HOME, at, spot } from '../context.js'
import { inArea } from './protected.js'

/** The first protocol (1.19) that takes back what the server didn't do to a block. */
const TAKES_BACK_FROM = 759
/** The first protocol (1.20.5) whose items reach as far as the server says. */
const REACHES_ALIKE_FROM = 766
/** How far the game's own bucket reaches is 5 blocks, and the server's 4.5: this is between the two, from the eyes to the ground. */
const FAR = Math.sqrt(4.75 ** 2 - 1.62 ** 2)

export default {
  name: 'buckets',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    if (protocol >= REACHES_ALIKE_FROM) return { skipped: 'its items reach as far as the server says' }
    const { blocksByName, itemsByName } = client.bot.registry
    const state = name => protocol >= 393 ? blocksByName[name].defaultState : blocksByName[name].id << 4
    const stack = name => client.Item.toNotch(new client.Item(itemsByName[name].id, 1, 0))
    const wait = 600 + (ctx.options.latency ?? 0)
    const rows = []

    // Uses `item` where the player looks at `point`. The game makes `pos` into `becomes`, if anything, and the stack into `left`. Of three it
    // uses one, and puts it in the next slot, which is free.
    const use = async (what, item, point, pos, becomes, left, allowed, count = 1) => {
      await server.ask(`clear ${server.username}`)
      await ctx.give(36, item, count)
      await client.select(0)
      await client.lookAtPoint(point)
      await ctx.idle(200)
      const block = client.block(pos)?.name
      const held = JSON.stringify(client.slots()[36])
      const changes = []
      const stop = client.watchBlock(pos, b => changes.push(b.name))
      const start = Date.now()
      if (becomes && protocol < TAKES_BACK_FROM) client.bot._updateBlockState(client.toClient(pos), state(becomes))
      client.useItem()
      client.lay(count > 1 ? 37 : 36, left && stack(left))
      await ctx.idle(wait)
      const right = () => allowed ? client.block(pos)?.name === becomes : client.block(pos)?.name === block && JSON.stringify(client.slots()[36]) === held && !client.slots()[37]
      await ctx.until(right, 3000)
      const ms = Date.now() - start
      stop()
      const shown = client.block(pos)?.name
      rows.push({ what, block, shown, changes, ms })
      const evidence = () => ctx.packets(/use_item|block_place|block_change|set_slot|acknowledge/, start, 12)
      const did = (await server.inventory())[36]?.name.replace(/^minecraft:/, '') !== item
      if (did !== allowed) ctx.problem(`${what}: the server ${did ? 'let' : "didn't let"} the player use the ${item}`, evidence())
      else if (!right()) ctx.problem(`${what}: the client shows ${shown} at ${spot(pos)}, where ${block} was, and ${JSON.stringify(client.slots().slice(36, 38))} in the hand and beside it`, evidence())
      // Water that goes and comes back is a block nobody should have told.
      else if (allowed && changes.some(name => name !== becomes)) ctx.problem(`${what}: ${changes.join(', ')} at ${spot(pos)} after ${becomes} was poured`, evidence())
    }
    const top = (pos, dy = 1) => ({ x: pos.x + 0.5, y: pos.y + dy, z: pos.z + 0.5 })
    const far = { x: HOME.x + 0.5 + FAR, y: HOME.y, z: HOME.z + 0.5 }

    await use('too far', 'water_bucket', far, at(4, 0, 0), 'water', 'bucket', false)
    await use('a boat too far', 'oak_boat', far, at(4, 0, 0), null, null, false)
    for (const y of [-1, -2]) await ctx.put(at(4, y, 0), 'water')
    await use('bottles too far', 'glass_bottle', { ...far, y: far.y - 0.11, x: far.x - 0.041 }, at(4, -1, 0), null, 'potion', false, 3)
    await use('near', 'water_bucket', top(at(2, -1, 1)), at(2, 0, 1), 'water', 'bucket', true)
    await server.order(`fill ${spot(at(-2, 0, -2))} ${spot(at(7, 0, 5))} air`)
    await inArea(ctx, async () => {
      await use('protected', 'lava_bucket', top(at(2, -1, 0)), at(2, 0, 0), 'lava', 'bucket', false)
      for (const y of [-1, -2]) await ctx.put(at(2, y, -1), 'water')
      await use('protected, two deep', 'bucket', top(at(2, -1, -1), 0.85), at(2, -1, -1), 'air', 'water_bucket', false)
    })
    await server.ask(`clear ${server.username}`)
    for (const [x, z] of [[2, -1], [4, 0]]) {
      await ctx.put(at(x, -2, z), 'dirt')
      await ctx.put(at(x, -1, z), 'grass_block')
    }
    await ctx.compare()
    return { rows, summary: rows.map(r => `${r.what}: ${r.shown}`).join(', ') }
  }
}
