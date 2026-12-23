// The stacks a player cares about, with everything they carry: enchanted, named and worn tools, filled
// shulker boxes and bundles, potions, books, trimmed armor, and items the client only has a stand-in
// for. Each is moved, split, merged, dragged and thrown out, and the server's stacks have to be the same
// ones afterwards, down to the last component.
import { act, containerDiff, openScreen, shownMenu } from '../containers.js'
import { at, spot } from '../context.js'
import { clientStack } from '../items.js'

const tool = (item, id, count = 1, components = '') => `{slot:${id},item:{id:"minecraft:${item}",count:${count}${components && `,components:{${components}}`}}}`
/** `[what, item, count]`: a command's form of the item, and how many a player has of it. */
export const STACKS = [
  ['plain stone', 'stone', 20],
  ['an enchanted, named and worn sword', 'diamond_sword[enchantments={sharpness:5,unbreaking:3},custom_name="Bane",lore=["Old","Sharp"],damage=12,repair_cost=3]', 1],
  ['a filled shulker box', `purple_shulker_box[container=[${tool('stone', 0, 64)},${tool('diamond_pickaxe', 5, 1, '"minecraft:enchantments":{"minecraft:efficiency":5},"minecraft:damage":3')},${tool('netherite_ingot', 26, 7)}],custom_name="Tools"]`, 1],
  ['a filled bundle', 'bundle[bundle_contents=[{id:"minecraft:dirt",count:16},{id:"minecraft:ender_pearl",count:3}]]', 1],
  ['a potion', 'potion[potion_contents={potion:"minecraft:long_swiftness"}]', 1],
  ['tipped arrows', 'tipped_arrow[potion_contents={potion:"minecraft:poison"}]', 20],
  ['a written book', 'written_book[written_book_content={title:"Diary",author:"Someone",pages:["The first page","The second page"]}]', 8],
  ['an enchanted book', 'enchanted_book[stored_enchantments={mending:1,looting:3}]', 1],
  ['a book of the newest enchantments', 'enchanted_book[stored_enchantments={lunge:2,wind_burst:1,channeling:1},lore=["Rare"]]', 1],
  ['boots with a curse', 'golden_boots[enchantments={soul_speed:2,binding_curse:1}]', 1],
  ['a trimmed chestplate', 'iron_chestplate[trim={pattern:"minecraft:coast",material:"minecraft:gold"},enchantments={protection:4}]', 1],
  ['rockets with stars', 'firework_rocket[fireworks={flight_duration:2b,explosions:[{shape:"star",colors:[I;16711680],has_trail:true}]}]', 12],
  ['a loaded crossbow', 'crossbow[charged_projectiles=[{id:"minecraft:arrow",count:1}],enchantments={multishot:1}]', 1],
  ['a netherite pickaxe', 'netherite_pickaxe[enchantments={fortune:3},damage=100,custom_name="Digger"]', 1],
  ['a mace', 'mace[enchantments={density:5},damage=4]', 1],
  ['named wind charges', 'wind_charge[custom_name="Puff"]', 16],
  ['a goat horn', 'goat_horn[instrument="minecraft:ponder_goat_horn"]', 1],
  // A client since 1.20.5 leaves when it doesn't know the mark by name.
  ['a map to a mineshaft', 'filled_map[map_decorations={"+":{type:"minecraft:mineshaft",x:40.0d,z:-40.0d,rotation:180.0f}}]', 1]
]

const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1).map(([k, x]) => [k, sorted(x)])) : v
/** A server stack with all its components, as a key. */
export const whole = s => `${s.name} ${JSON.stringify(sorted(s.components), (_k, v) => typeof v === 'bigint' ? String(v) : v)}`

async function owned (ctx, pos) {
  const total = {}
  for (const s of [...await ctx.server.inventory(), ...(await ctx.server.items(pos)).values(), ...await ctx.server.drops()]) if (s) total[whole(s)] = (total[whole(s)] ?? 0) + s.count
  return total
}

function same (ctx, what, before, after) {
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[k] !== after[k]) ctx.problem(`${what}: the server had ${before[k] ?? 0} of ${k}, and has ${after[k] ?? 0}`)
  }
}

export default {
  name: 'stacks',
  timeoutMs: 300000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const pos = at(0, 0, 2)
    const seen = {}
    await ctx.put(pos, 'chest[facing=south]')
    for (const [what, item, count] of STACKS) {
      await server.order(`clear ${ctx.username}`)
      await server.order(`data merge block ${spot(pos)} {Items:[]}`)
      if (!await ctx.give(36, item, count)) continue
      ctx.check(what, (await server.inventory())[36], client.slots()[36])
      const before = await owned(ctx, pos)
      const screen = await openScreen(ctx, what, () => client.use(pos), { kind: shownMenu(protocol, 'generic_9x3') })
      if (!screen) continue
      const mine = n => screen.at(n)
      const parts = [{ pos, slots: 27 }]
      const row = seen[what] = { shown: ctx.shownRaw(client.slots()[36]), clicks: 0, corrected: 0 }
      const step = async (does, fn, options) => {
        const from = Date.now()
        await act(ctx, `${what}, ${does}`, screen, parts, fn, options)
        row.clicks++
        if (client.packets.some(p => p.at >= from && p.way === 'S>C' && /^(?:set_slot|window_items|set_cursor_item|set_player_inventory)$/.test(p.name))) row.corrected++
      }
      const click = (slot, button = 0, mode = 0) => client.clickAs(slot, button, mode, screen)

      await step('take it', () => click(mine(36)))
      await step('put it in the chest', () => click(0))
      await step('number key', () => click(0, 2, 2))
      await step('shift in', () => click(mine(38), 0, 1))
      await step('shift out', () => click(0, 0, 1))
      const key = (await server.inventory()).findIndex(s => s) - 36
      await step('number key back', () => click(1, key, 2))
      if (protocol >= 735) {
        await step('to the off hand', () => click(1, 40, 2), { exact: false })
        await step('and back', () => click(2, 40, 2), { exact: false })
      } else await step('take it and put it down', () => { click(1); click(2) })
      if (count > 1) {
        await step('take half', () => click(2, 1))
        await step('put one', () => click(4, 1))
        await step('put the rest', () => click(5))
        await step('take the other half', () => click(2))
        await step('drag a share', () => client.drag([7, 8, mine(30)], 0, screen))
        if (client.cursor()) await step('put what is left', () => click(9))
        await step('take a share', () => click(7))
        await step('collect with a double click', () => click(7, 0, 6), { exact: false })
        await step('put them together', () => click(10))
        const rest = (await server.items(pos)).size + (await server.inventory()).filter(Boolean).length
        if (rest !== 1) ctx.problem(`${what}: a double click left them in ${rest} slots, not one`)
      } else {
        await step('drag it to a slot', () => { click(2); client.drag([10], 0, screen) })
        await step('double click', () => { click(10); click(10, 0, 6); click(10) }, { exact: false })
      }
      for (const d of await containerDiff(ctx, screen, parts)) ctx.problem(`${what}, before closing: ${d}`)
      client.closeWindow()
      await ctx.idle(300)
      same(ctx, `${what}, after the clicks`, before, await owned(ctx, pos))

      // Thrown out of the own window and picked up again.
      await server.order(`data merge block ${spot(pos)} {Items:[]}`)
      const held = await ctx.give(36, item, count)
      await client.clickAs(36, 1, 4, client.mine)
      const lies = await ctx.until(async () => (await server.drops()).length, 2000)
      if (!lies) { ctx.problem(`${what}: it was not thrown out`); continue }
      const drop = await ctx.until(() => client.items()[0]?.stack, 1500)
      if (!drop) ctx.problem(`${what}: the client doesn't see it on the ground`)
      else if (clientStack(protocol, drop)?.name !== held?.name) ctx.problem(`${what}: lies there as ${ctx.shownRaw(drop)}`)
      await server.order('execute as @e[type=minecraft:item] run data merge entity @s {PickupDelay:0s}')
      await server.order(`tp @e[type=minecraft:item] ${ctx.username}`)
      if (!await ctx.until(async () => !(await server.drops()).length, 3000)) ctx.problem(`${what}: it was not picked up`)
      await ctx.idle(200)
      same(ctx, `${what}, thrown out and picked up`, before, await owned(ctx, pos))
    }
    await ctx.compare(500)
    return { seen }
  }
}
