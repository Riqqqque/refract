import { describe } from '../context.js'
import { clientStack, isNative, nameLook } from '../items.js'

// Variants that were one item with metadata before 1.13, and items with a damage bar.
const VARIANTS = ['birch_log', 'birch_planks', 'dark_oak_log', 'birch_leaves', 'birch_sapling', 'granite', 'red_wool',
  'lapis_lazuli', 'charcoal', 'orange_stained_glass', 'poppy', 'blue_orchid', 'golden_apple', 'iron_sword', 'chiseled_stone_bricks']

const NAMED = [
  ['iron_sword[custom_name="Excalibur",lore=["Forged in fire","Second line"]]', 1],
  ['birch_planks[custom_name={text:"Red plank",color:"red",italic:false}]', 5],
  ['iron_pickaxe[damage=100,custom_name="Worn"]', 1],
  ['compass[custom_name={text:"",italic:false,extra:[{text:"Server ",color:"#ff5556",bold:true},{text:"menu",color:"gold"}]},' +
    'lore=[{text:"Click to open",color:"gray",italic:false},{text:"",extra:[{text:"» ",color:"dark_gray"},{text:"12 online",color:"#40ff40"}]},"Slanted"]]', 1]
]

// Items the older clients lack, and the color their names have: that of their rarity, one up if enchanted. `plain` is
// where the client gives the stand-in the same color by itself. With the pack Refract says it, which shows the same.
const RARE = [['mace', 'light_purple'], ['heavy_core', 'light_purple'], ['trident', 'aqua'], ['sniffer_egg', 'yellow'], ['echo_shard', 'yellow'],
  ['copper_ingot', 'plain'], ['copper_sword[enchantments={sharpness:1}]', 'plain'], ['sniffer_egg[enchantments={sharpness:1}]', 'aqua'],
  ['mace[enchantments={density:1}]', 'light_purple']]

export default {
  name: 'names',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client } = ctx
    const items = [...VARIANTS.map(v => [v, 3]).map(([v, n]) => [v, v === 'iron_sword' ? 1 : n]), ...NAMED]
    for (const [i, [item, count]] of items.entries()) await server.setSlot(9 + i, item, count)
    await ctx.idle(1000)
    const slots = await server.inventory()
    const shown = {}
    for (const [i, [item]] of items.entries()) {
      ctx.check(`${item} in slot ${9 + i}`, slots[9 + i], client.slots()[9 + i])
      shown[item] = describe(clientStack(ctx.protocol, client.slots()[9 + i]))
    }
    for (const [i, [item]] of RARE.entries()) await server.setSlot(9 + i, item, 1)
    await ctx.idle(1000)
    const colors = {}
    for (const [i, [item, color]] of RARE.entries()) {
      const name = item.replace(/\[.*/, '')
      if (isNative(ctx.protocol, name)) continue
      const seen = nameLook(ctx.protocol, client.slots()[9 + i])
      colors[item] = seen
      // From 1.20.5 the stack can say its rarity, and the name nothing.
      const same = item.startsWith('copper_sword[') && seen === 'aqua'
      if (seen !== color && !same && (seen !== 'plain' || ctx.protocol < 766)) ctx.problem(`the name of the stand-in for ${item} is ${seen ?? 'not its own'}, not ${color}`)
    }
    // The same item given twice is one stack on both sides.
    for (const expected of [3, 7]) {
      await server.order(`give ${ctx.username} minecraft:spruce_planks ${expected === 3 ? 3 : 4}`)
      const at = (await server.inventory()).findIndex(s => s?.name === 'spruce_planks')
      if (!await ctx.until(() => ctx.shown(at)?.count === expected, 1000)) ctx.problem(`given spruce_planks in slot ${at}: the client shows ${describe(ctx.shown(at))}, not ${expected}`, ctx.packets(/set_slot|set_player_inventory/))
    }
    return { shown, colors }
  }
}
