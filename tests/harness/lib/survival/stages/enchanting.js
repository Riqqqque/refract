import minecraftData from 'minecraft-data'
import { at } from '../context.js'
import { act, openBlock } from '../containers.js'
import { clientLibrary } from '../../versions.js'

export default {
  name: 'enchanting',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    await server.order(`experience set ${ctx.username} 40 levels`)
    await ctx.give(36, 'diamond_sword')
    await ctx.give(37, 'lapis_lazuli', 10)
    const pos = at(0, 0, 2)
    // Fifteen shelves, one block of air between them and the table.
    for (const [x1, z1, x2, z2] of [[-2, 0, -2, 4], [2, 0, 2, 4], [-1, 4, 1, 4]]) {
      const [a, b] = [at(x1, 0, z1), at(x2, 0, z2)]
      await server.order(`fill ${a.x} ${a.y} ${a.z} ${b.x} ${b.y + 1} ${b.z} minecraft:bookshelf`)
    }
    const screen = await openBlock(ctx, pos, 'enchanting_table', 'enchantment')
    if (!screen) return
    const click = (slot, button = 0, mode = 0) => client.clickAs(slot, button, mode, screen)
    await act(ctx, 'put in the sword and lapis', screen, [], () => { click(screen.at(36)); click(0); click(screen.at(37)); click(1) }, { exact: false })
    const p = n => screen.props.get(n)
    await ctx.until(() => p(2) > 0, 2000)
    const costs = [p(0), p(1), p(2)]
    if (!(costs[2] >= 10)) ctx.problem(`the three offers cost ${costs.join(', ')} levels`)
    // Up to 1.8 a clue is the enchantment's ID and its level in one number.
    const clues = [0, 1, 2].map(n => protocol < 107 ? { id: p(4 + n) & 255, level: p(4 + n) >> 8 } : { id: p(4 + n), level: p(7 + n) })
    for (const [n, c] of clues.entries()) if (!(c.id >= 0 && c.level >= 1 && c.level <= 5)) ctx.problem(`offer ${n + 1}: the hint is enchantment ${c.id}, level ${c.level}`)
    client.write('enchant_item', { windowId: screen.id, enchantment: 2 })
    const sword = await ctx.until(async () => {
      // The sword is still in the window: read it as it comes back.
      return p(0) === 0 || clientEnchanted(screen.read(0))
    }, 2000)
    if (!sword) ctx.problem('the sword was not enchanted')
    await act(ctx, 'take the sword', screen, [], () => click(0, 0, 1), { exact: false })
    const got = (await server.inventory()).find(s => s?.name === 'diamond_sword')
    const enchantments = got?.components['minecraft:enchantments'] ?? {}
    const names = enchantments.levels ?? enchantments
    if (!Object.keys(names).length) ctx.problem(`the server's sword has no enchantments: ${JSON.stringify(got)}`)
    if (protocol <= 766) {
      // Soul speed came with 1.16, and minecraft-data's lists have it from 1.16.4 on only.
      const version = protocol >= 735 && protocol < 754 ? '1.16.5' : clientLibrary(protocol).version
      const name = minecraftData(version).enchantments[clues[2].id]?.name
      const level = names[`minecraft:${SINCE[name] ?? name}`]
      if (level !== clues[2].level) ctx.problem(`the hint of offer 3 was ${name} ${clues[2].level}, and the sword got ${JSON.stringify(names)}`)
    }
    const left = await server.data('XpLevel')
    if (left !== 37) ctx.problem(`the player has ${left} levels, not 37`)
    client.closeWindow()
    return { costs, clues, names }
  }
}

const SINCE = { sweeping: 'sweeping_edge' }
const clientEnchanted = s => Boolean(s && (JSON.stringify(s.nbtData ?? s.components ?? '').match(/ench/i)))
