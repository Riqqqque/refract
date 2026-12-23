import { createRequire } from 'node:module'
import { isEmpty } from '../items.js'
import { withLengths } from '../../item-sweep.js'
import { loadVersion } from '../../versions.js'

const t = createRequire(import.meta.url)('prismarine-nbt')

// Stacks with something in them that one version or another doesn't know. A player in creative mode moves
// each to another slot, which the game does by itself: it tells the server what lies in both. The server
// keeps what it is told, so what it has afterwards has to be what it had.
const STACKS = [
  ['stone[item_model="minecraft:apple",max_stack_size=16,custom_name={text:"Rock",color:"#12ab34"}]', 3],
  ['leaf_litter[lore=[{text:"Fell in autumn",color:"#aa5500"}],custom_data={plugin:{kind:7}}]', 5],
  ['diamond_sword[enchantments={sharpness:3,looting:2},custom_model_data={strings:["old"]},damage=9]', 1],
  // Up to 1.20.4 the enchantment is a line on the book, and up to 1.15.2 one on the boots. Neither may stay.
  ['enchanted_book[stored_enchantments={density:3,unbreaking:1}]', 1],
  ['golden_boots[enchantments={soul_speed:2},lore=["Mine"]]', 1],
  ['copper_chestplate[damage=40,can_break={blocks:"stone"}]', 1]
]

/** Puts a client stack in a slot of a creative player's inventory, as the game does by itself. */
export function creativePut ({ client, protocol }, slot, raw) {
  const item = isEmpty(raw)
    ? (protocol >= 766 ? { itemCount: 0 } : protocol >= 404 ? { present: false } : { blockId: -1 })
    : protocol >= 770 ? withLengths(loadVersion(protocol), raw) : raw
  client.write('set_creative_slot', { slot, item })
  client.lay(slot, raw)
}

// The server keeps components and fields in no set order.
const sorted = (_, v) => typeof v === 'bigint' ? String(v) : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v

/** A server stack with all its components, the same for equal stacks. */
export const stackText = stack => stack ? `${stack.count} ${stack.name} ${JSON.stringify(stack.components, sorted)}` : 'nothing'

/** Moves each of `stacks` to another slot, as a creative player. The names of those moved. */
export async function moveInCreative (ctx, stacks) {
  const { server, client } = ctx
  const put = (slot, raw) => creativePut(ctx, slot, raw)
  const text = stackText
  const seen = []
  await server.order(`gamemode creative ${server.username}`)
  try {
    if (!await ctx.until(() => client.gameMode() === 'creative')) ctx.problem('the client never heard that it is in creative mode')
    for (const [i, [item, count]] of stacks.entries()) {
      const [from, to] = [36 + i, 9 + i]
      const name = item.replace(/\[.*/, '')
      if (!await ctx.give(from, item, count)) continue
      const had = (await server.inventory())[from]
      const raw = client.slots()[from]
      // One of the first stack stays where it was, as with a right click.
      const left = i === 0 && count > 1 ? 1 : 0
      put(from, left ? { ...raw, itemCount: left } : null)
      put(to, { ...raw, itemCount: count - left })
      const want = [left ? text({ ...had, count: left }) : 'nothing', text({ ...had, count: count - left })]
      let got
      const done = await ctx.until(async () => {
        const own = await server.inventory()
        got = [text(own[from]), text(own[to])]
        return got[0] === want[0] && got[1] === want[1]
      })
      if (!done) want.forEach((w, n) => { if (got[n] !== w) ctx.problem(`${name}: the server has ${got[n]} ${n ? 'where it went' : 'where it was'}, not ${w}`) })
      seen.push(name)
    }
  } finally {
    await server.order(`gamemode survival ${server.username}`)
    await ctx.until(() => client.gameMode() === 'survival')
  }
  return seen
}

/**
 * Takes a sword out of a saved hotbar, made by a command in a world of the player's own. Up to 1.20.4 the game lets a tag say anything,
 * and the newest server closes the connection over a level above 255, a cost below 0 or a color it doesn't know.
 */
async function takeSaved (ctx) {
  const { server, client, protocol } = ctx
  if (protocol >= 766) return
  await server.order(`gamemode creative ${server.username}`)
  try {
    await ctx.until(() => client.gameMode() === 'creative')
    await ctx.give(36, 'diamond_sword', 1)
    const plain = client.slots()[36]
    const old = protocol < 393
    const tag = {
      [old ? 'ench' : 'Enchantments']: t.list(t.comp([{ id: old ? t.short(16) : t.string('minecraft:sharpness'), lvl: t.short(1000) }])),
      RepairCost: t.int(-1),
      display: t.comp({ Name: t.string(old ? 'Bane' : '{"text":"Bane","color":"reset","bold":"true"}') })
    }
    creativePut(ctx, 37, { ...plain, nbtData: t.comp(tag) })
    let got
    const taken = await ctx.until(async () => {
      got = (await server.inventory())[37]
      return got?.components['minecraft:enchantments']?.['minecraft:sharpness'] === 255
    })
    if (!taken) ctx.problem(`a sword from a saved hotbar: the server has ${stackText(got)}`)
  } finally {
    await server.order(`gamemode survival ${server.username}`)
    await ctx.until(() => client.gameMode() === 'survival')
  }
}

export default {
  name: 'creative',
  timeoutMs: 60000,
  async run (ctx) {
    const seen = await moveInCreative(ctx, STACKS)
    await takeSaved(ctx)
    return { seen }
  }
}
