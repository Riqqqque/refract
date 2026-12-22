import { at } from '../context.js'
import { act } from '../containers.js'

// The player's own window: armor, the off hand, every kind of click, and items picked up with a
// window open or a full inventory.
export default {
  name: 'pockets',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const { mine } = client
    const click = (slot, button = 0, mode = 0) => client.clickAs(slot, button, mode, mine)
    const step = (does, fn, exact = true) => act(ctx, does, mine, [], fn, { exact })
    const holds = async (slot, name, count = 1) => {
      const s = (await server.inventory())[slot]
      if ((s?.name ?? null) !== name || (name && s.count !== count)) ctx.problem(`the server has ${s ? `${s.count} ${s.name}` : 'nothing'} in slot ${slot}, not ${name ? `${count} ${name}` : 'nothing'}`)
    }

    for (const [n, item] of ['iron_helmet', 'golden_chestplate', 'chainmail_leggings', 'netherite_boots'].entries()) await ctx.give(36 + n, item)
    await step('shift click armor on', () => { for (let n = 0; n < 4; n++) click(36 + n, 0, 1) }, false)
    for (const [slot, item] of [[5, 'iron_helmet'], [6, 'golden_chestplate'], [7, 'chainmail_leggings'], [8, 'netherite_boots']]) await holds(slot, item)
    await step('take a helmet off', () => { click(5); click(20) })
    await step('put it on by hand', () => { click(20); click(5) })
    await holds(5, 'iron_helmet')
    await step('shift click the boots off', () => { click(8, 0, 1) }, false)
    await ctx.give(36, 'dirt', 7)
    await step('dirt does not fit an armor slot', () => { click(36); click(8); click(36) }, false)
    await holds(36, 'dirt', 7)

    if (protocol >= 107) {
      await ctx.give(40, 'torch', 9)
      await step('a stack into the off hand', () => { click(40); click(45) })
      await holds(45, 'torch', 9)
      // The swap key, F.
      client.swapHands()
      await ctx.idle(400)
      await holds(45, 'dirt', 7)
      await holds(36, 'torch', 9)
      await ctx.compare(200)
      if (protocol >= 755) {
        await step('the swap key over a slot', () => click(36, 40, 2), false)
        await holds(36, 'dirt', 7)
      }
    }

    // A shield goes in the empty off hand. 1.8 has none, and moves it as the sword it shows: to the rest of the inventory and back.
    await server.order(`clear ${ctx.username}`)
    await ctx.give(38, 'shield')
    await step('shift click a shield', () => click(38, 0, 1), false)
    await holds(38, null)
    if (protocol >= 107) await holds(45, 'shield')
    else {
      await holds(45, null)
      await holds(9, 'shield')
      await ctx.give(36, 'dirt', 7)
      await step('shift click the shield back', () => click(9, 0, 1), false)
      await holds(37, 'shield')
      await ctx.give(40, 'shield')
      await step('shift click two shields', () => { click(37, 0, 1); click(40, 0, 1) }, false)
      for (const [slot, item] of [[9, 'shield'], [10, 'shield'], [37, null], [40, null], [45, null]]) await holds(slot, item)
    }

    await server.order(`clear ${ctx.username}`)
    await ctx.give(10, 'stone', 40)
    await ctx.give(12, 'stone', 30)
    await ctx.give(38, 'stone', 5)
    await step('take a stack', () => click(10))
    await step('collect the rest', () => click(20, 0, 0))
    await step('take it again', () => click(20))
    await step('double click', () => click(20, 0, 6), false)
    await step('drag a share', () => client.drag([14, 15, 16], 0, mine))
    if (client.cursor()) await step('drag one each', () => client.drag([21, 22], 1, mine))
    if (client.cursor()) await step('put the rest away', () => click(30))
    await step('shift to the hotbar', () => click(14, 0, 1), false)
    const before = await server.count('stone')
    await step('throw one from a slot', () => click(15, 0, 4))
    await step('throw a stack from a slot', () => click(15, 1, 4))
    await step('take a stack and throw one outside', () => { click(16); click(-999, 1) })
    await step('throw the rest outside', () => click(-999, 0))
    await ctx.idle(300)
    if (await server.count('stone') >= before) ctx.problem('throwing took nothing from the server\'s player')

    // Picked up while a chest is open.
    await server.ask('kill @e[type=minecraft:item]')
    await server.order(`clear ${ctx.username}`)
    const pos = at(0, 0, 2)
    await ctx.put(pos, 'chest[facing=south]')
    await client.use(pos)
    const screen = await ctx.until(() => client.screen?.filled && client.screen, 3000)
    if (!screen) ctx.problem('no chest opened')
    await server.order('summon minecraft:item 8.5 -59.5 8.5 {Item:{id:"minecraft:diamond",count:3},PickupDelay:0s}')
    if (!await ctx.until(async () => await server.count('diamond') === 3, 3000)) ctx.problem('the server never gave the diamonds')
    await act(ctx, 'picked up with a chest open', screen ?? mine, [], () => {}, { exact: false })
    client.closeWindow()
    await ctx.compare(300)

    // A full inventory takes nothing but what stacks.
    for (let slot = 9; slot < 45; slot++) await server.setSlot(slot, slot === 20 ? 'diamond' : 'wooden_sword', slot === 20 ? 60 : 1)
    await ctx.idle(300)
    await server.order('summon minecraft:item 8.5 -59.5 8.5 {Item:{id:"minecraft:diamond",count:9},PickupDelay:0s}')
    await ctx.idle(1200)
    if (await server.count('diamond') !== 64) ctx.problem(`the full inventory holds ${await server.count('diamond')} diamonds, not 64`)
    await ctx.compare(300)
    // Taking a sword with a full inventory and throwing it makes room.
    await step('throw a sword from a full inventory', () => click(9, 1, 4), false)
    await ctx.idle(1000)
  }
}
