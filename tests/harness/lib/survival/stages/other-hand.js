import { at, spot } from '../context.js'
import { clientStack } from '../items.js'
import { itemName, places, use } from '../../item-kinds.js'

const MAIN = 36
const OFF = 45
const HAD = 5

// What a game does by itself on a block with an item that isn't one, read in 1.12.2 and 1.13.2.
const works = (name, on, protocol) =>
  (name === 'bone_meal' && on === 'grass_block') ||
  (name.endsWith('_shovel') && on === 'grass_block') ||
  (name.endsWith('_axe') && on === 'oak_log' && protocol >= 393) ||
  (name === 'honeycomb' && on === 'copper_block' && protocol >= 755) ||
  // Every click on a sign is taken.
  on.startsWith('oak_sign')

/**
 * One right click with something in both hands: the item, what is clicked (`null`: nothing), what is there
 * afterwards, and whether the other hand gets its turn, as 26.4.1 has it.
 */
const CLICKS = [
  { item: 'raw_copper', on: 'grass_block', other: true },
  { item: 'honeycomb', on: 'copper_block', becomes: 'waxed_copper_block' },
  { item: 'lantern', on: 'grass_block', above: 'lantern' },
  { item: 'candle', on: 'grass_block', above: 'candle' },
  { item: 'stone', on: 'grass_block', above: 'stone' },
  { item: 'copper_axe', on: 'oak_log', becomes: 'stripped_oak_log' },
  { item: 'copper_shovel', on: 'grass_block', becomes: 'dirt_path' },
  { item: 'bone_meal', on: 'grass_block', becomes: 'grass_block' },
  { item: 'glow_ink_sac', on: 'oak_sign[rotation=4]{front_text:{messages:["a","","",""]}}', becomes: 'oak_sign{front_text:{has_glowing_text:1b}}' },
  { item: 'red_dye', on: 'oak_sign[rotation=4]{front_text:{messages:["a","","",""]}}', becomes: 'oak_sign{front_text:{color:"red"}}' },
  { item: 'raw_copper', on: null, other: true },
  { item: 'goat_horn', on: null },
  { item: 'spyglass', on: null }
]

export default {
  name: 'other-hand',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    if (protocol < 107) return { skipped: '1.8 has one hand' }
    const wrong = []
    const clicked = at(2, -1, 0)
    const above = at(2, 0, 0)

    // The click as the player's game plays it: each hand on the block and then in the air, until one did
    // something as far as that game knows.
    const click = (on, pos) => {
      const sent = []
      for (const [hand, slot] of [MAIN, OFF].entries()) {
        const shown = clientStack(protocol, client.slots()[slot])
        const name = shown && itemName(shown.name, protocol)
        if (pos) {
          client.press(hand, pos)
          sent.push(`${name} on the block`)
          if (name && (places(name) || works(name, on, protocol))) {
            if (places(name)) client.takeOne(slot)
            break
          }
        }
        if (!name) continue
        client.press(hand)
        sent.push(`${name} in the air`)
        const does = use(name, protocol)
        if (does === 'throw') client.takeOne(slot)
        if (does) break
      }
      return sent
    }

    for (const { item, on, becomes = on, above: put = 'air', other = false } of CLICKS) {
      const second = on ? 'torch' : 'snowball'
      await server.order(`clear ${ctx.username}`)
      await server.order(`setblock ${spot(above)} minecraft:air`)
      await server.order(`setblock ${spot(clicked)} minecraft:${on ?? 'grass_block'}`)
      await ctx.give(MAIN, item, 1)
      await server.order(`item replace entity ${ctx.username} weapon.offhand with minecraft:${second} ${HAD}`)
      await client.select(0)
      await ctx.idle(300)
      const sent = click(on ?? '', on && clicked)
      client.letGo()
      await ctx.idle(700)

      const what = `${item} ${on ? `on ${on}` : 'in the air'}`
      const left = other ? HAD - 1 : HAD
      const has = await server.count(second)
      const shows = clientStack(protocol, client.slots()[OFF])?.count ?? 0
      if (has !== left) wrong.push(`${what}: the server has ${has} of the other hand's ${second}, not ${left} (sent: ${sent.join(', ')})`)
      if (shows !== has) wrong.push(`${what}: the player is shown ${shows} of the other hand's ${second}, and has ${has}`)
      if (!on) continue
      if (!await server.hasBlock(clicked, becomes)) wrong.push(`${what}: it isn't ${becomes} now`)
      const top = other ? 'torch' : put
      if (item !== 'bone_meal' && !await server.hasBlock(above, top)) wrong.push(`${what}: there is no ${top} above it`)
    }
    await server.order(`clear ${ctx.username}`)
    await server.ask('kill @e[type=!minecraft:player]')
    if (wrong.length) throw new Error(wrong.join('\n'))
    return { clicks: CLICKS.length }
  }
}
