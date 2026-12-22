// Clicks that leave before the server has answered the one before. An answer that comes late must
// not leave a stack on the cursor. This is a race: the stage reports how often it lost. A third of the tries is
// with a named stack and a third with an item that clients up to 1.21.8 show as another one: the server corrects a click
// whose components or item it can't recognize, though it was right.
import { describe } from '../context.js'
import { clientStack } from '../items.js'

/** 16 of something from slot 20 through two slots, one thrown out with a right click, 15 put in slot 23. */
export const CLICKS = [[20], [21], [21], [22], [22], [-999, 1], [23]]
export const DEFAULTS = { gap: 30, tries: 9 }
const STACKS = ['birch_log', 'birch_log[custom_name="Yule log",lore=["For the fire"]]', 'copper_nugget']

/** One try from an empty inventory. Returns what the client is left with and what the server has. */
export async function clickThrough (ctx, gap, item = 'birch_log') {
  const { server, client } = ctx
  await server.ask(`clear ${ctx.username}`)
  await server.ask('kill @e[type=minecraft:item]')
  await ctx.until(() => client.slots().every(s => !clientStack(ctx.protocol, s)) && !client.cursor(), 1500)
  await ctx.give(20, item, 16)
  const right15 = `15 ${item.replace(/\[.*/, '')}`
  const start = Date.now()
  const turned = []
  const cursor = () => describe(clientStack(ctx.protocol, client.cursor()))
  for (const click of CLICKS) {
    await client.click(...click)
    const held = cursor()
    if (gap) await ctx.idle(gap)
    if (cursor() !== held) turned.push(`after click ${click}: ${held} to ${cursor()}`)
  }
  // The client is right at once by its own prediction. What counts is what it shows after the server
  // has handled the last click, and a busy server can take a while.
  const after = async () => { const s = (await server.inventory())[23]; return s ? `${s.count} ${s.name}` : 'nothing' }
  await ctx.until(async () => await after() === right15, 3000)
  const right = () => !client.cursor() && ctx.shown(23)?.count === 15
  // Right once is not enough while an answer can still be on its way.
  if (await ctx.until(right, 1000)) await ctx.idle(200 + (ctx.options.latency ?? 0))
  if (!right()) await ctx.idle(700)
  const kept = await after()
  const result = {
    item,
    flickers: turned.length,
    ghost: Boolean(client.cursor()),
    cursor: describe(clientStack(ctx.protocol, client.cursor())),
    slot23: describe(ctx.shown(23)),
    server: kept,
    lost: kept !== right15,
    turned: turned.length ? turned : undefined,
    packets: right() && !turned.length ? undefined : ctx.packets(/window_click|set_slot|set_cursor|transaction/, start, 40)
  }
  // Closing the window puts the cursor's stack away on the client too.
  client.closeInventory()
  return result
}

export default {
  name: 'fast-clicks',
  timeoutMs: 120000,
  async run (ctx) {
    const { gap, tries } = { ...DEFAULTS, ...ctx.options.clicks }
    const rows = []
    for (let n = 0; n < tries; n++) for (const item of STACKS) rows.push(await clickThrough(ctx, gap, item))
    await ctx.server.ask(`clear ${ctx.username}`)
    const ghosts = rows.filter(r => r.ghost)
    const summary = `${ghosts.length} of ${rows.length} tries left a ghost stack (${gap} ms between clicks, ${ctx.options.latency ?? 0} ms latency)`
    if (ghosts.length) ctx.problem(`a ghost stack stays on the cursor: ${summary}, such as ${ghosts[0].cursor}`)
    for (const r of rows) {
      if (r.lost) ctx.problem(`the server has ${r.server} in slot 23 after the clicks, not 15 of ${r.item}`)
      else if (!r.ghost && !/^15 /.test(r.slot23)) ctx.problem(`the client shows ${r.slot23} in slot 23 after the clicks, the server has 15`)
    }
    return { summary, gap, tries, latency: ctx.options.latency ?? 0, ghosts: ghosts.length, flickers: rows.map(r => r.flickers), rows }
  }
}
