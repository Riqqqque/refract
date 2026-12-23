// The middle click in creative. Up to 1.21.3 the game picks by itself, from the block it shows, and tells the server what is in the
// hotbar now. So a newer block gave what stands in for it, until the engine asked what the player looks at (`engine/picks.calx`).
import { at } from '../context.js'
import { isEmpty } from '../items.js'
import { creativePut } from './creative.js'

const HERE = at(2, 0, 0)
const ABOVE = at(2, 3, 0)
/** Newer blocks, how high to look at each, and the item if it has another name. All have an item of their own name on the client. */
const CASES = [
  ['poplar_planks', 0.5], ['sulfur_bricks', 0.5], ['copper_chest', 0.4], ['poplar_slab[type=top]', 0.75], ['poplar_stairs', 0.25],
  ['poplar_wood[axis=x]', 0.5], ['cinnabar_wall', 0.5], ['poplar_fence', 0.5]
]
/** The first protocol (1.21.4) that asks the server for the block. */
const ASKS_FROM = 769

export default {
  name: 'pick-block',
  timeoutMs: 90000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    if (protocol >= ASKS_FROM) return { skipped: 'this game asks the server' }
    const seen = []
    const name = async slot => (await server.inventory())[slot]?.name.replace(/^minecraft:/, '') ?? 'nothing'
    const becomes = async (slot, wanted) => {
      let got
      await ctx.until(async () => (got = await name(slot)) === wanted, 1500)
      return got
    }
    const look = async (pos, dy) => { await client.lookAt(pos, dy); await ctx.idle(200) }
    const clear = async () => {
      await server.ask(`clear ${server.username}`)
      await ctx.until(() => client.slots().slice(36, 45).every(isEmpty))
    }
    await server.order(`gamemode creative ${server.username}`)
    try {
      if (!await ctx.until(() => client.gameMode() === 'creative')) ctx.problem('the client never heard that it is in creative mode')
      for (const [i, [block, dy]] of CASES.entries()) {
        const item = block.replace(/\[.*/, '')
        await clear()
        await client.select(0)
        // `put` is content with any block there, so the one before has to be gone first.
        await server.setBlock(HERE, 'air')
        await ctx.until(() => client.block(HERE)?.air)
        await ctx.put(HERE, block)
        const taken = client.pick(HERE)
        if (!taken) { ctx.problem(`${item} goes as ${client.block(HERE)?.name}, which has no item`); continue }
        // Up in the air nothing is picked: that is what the client's item is to the server.
        await look(ABOVE, 0.5)
        creativePut(ctx, 36, taken)
        await ctx.idle(300)
        const other = await name(36)
        if (other === item) ctx.problem(`looking at nothing gives ${item}`)
        await look(HERE, dy)
        creativePut(ctx, 36, taken)
        await ctx.idle(50)
        await client.lookAt(HERE, dy + 0.02)
        const got = await becomes(36, item)
        if (got !== item) ctx.problem(`a middle click on ${item} gives ${got}`, ctx.packets(/creative|set_slot|set_player_inventory/))
        await ctx.give(37, item)
        // With the pack 1.9 to 1.13.2 show the stand-in in the chosen slot, so that it can be put down.
        await client.select(8)
        const both = () => [36, 37].map(n => JSON.stringify(client.slots()[n]))
        await ctx.until(() => both()[0] === both()[1], 1500)
        const [mine, given] = both()
        if (mine !== given) ctx.problem(`the client has ${mine} for the ${item} it picked, and gets ${given} for one`)
        seen.push(`${other} is ${got}`)
        if (i > 1) continue
        // It is in the hotbar already: the first click took an empty slot for nothing.
        await client.select(4)
        creativePut(ctx, 40, taken)
        await ctx.idle(50)
        await client.lookAt(HERE, dy)
        const again = await becomes(40, 'nothing')
        const held = await server.data('SelectedItemSlot')
        if (again !== 'nothing' || held !== 0 || client.held() !== 0 || !isEmpty(client.slots()[40])) {
          ctx.problem(`a second middle click on ${item} leaves ${again} in the fifth slot, with slot ${held} in the hand and ${client.held()} on the client, not 0`)
        }
        // Taken from the creative window, which closes before the player turns.
        await clear()
        await client.select(0)
        await look(HERE, dy)
        creativePut(ctx, 36, taken)
        await ctx.idle(300)
        client.write('close_window', { windowId: 0 })
        const kept = await becomes(36, other)
        if (kept !== other) ctx.problem(`${other} from the creative window became ${kept}`)
      }
    } finally {
      await clear()
      await server.setBlock(HERE, 'air')
      await server.order(`gamemode survival ${server.username}`)
      await ctx.until(() => client.gameMode() === 'survival')
    }
    await ctx.compare()
    return { seen }
  }
}
