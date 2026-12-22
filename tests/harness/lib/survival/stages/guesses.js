// A client of 1.16.5 or older shows the result of a click at once and never says what it was. Here it shows
// three wrong stacks before each kind of click, which nothing it sends has told. The answer has to put every
// slot and the cursor right if the click is on one of them, since the client says what it had there. After the
// others it has to be right once the player closes the window. The server may not gain or lose an item.
import { inventoryDiff } from '../compare.js'
import { describe } from '../context.js'

const drag = (type, ...slots) => [[-999, type, 5], ...slots.map(s => [s, type + 1, 5]), [-999, type + 2, 5]]

/**
 * Slot, button and mode of each click. The logs are in slots 20 and 40, a helmet in slot 24, and the client
 * wrongly shows wool in slot 33 and at the cursor.
 */
export const KINDS = {
  'left click on a wrong stack': [[33, 0, 0]],
  'left click': [[20, 0, 0], [21, 0, 0]],
  'right click': [[20, 1, 0], [21, 1, 0], [22, 0, 0]],
  'shift click': [[20, 0, 1]],
  'shift click on armor': [[24, 0, 1]],
  'number key': [[20, 3, 2]],
  'middle click': [[20, 2, 3]],
  'drop key': [[20, 0, 4]],
  'drop key with control': [[20, 1, 4]],
  'click outside': [[20, 0, 0], [-999, 0, 0]],
  'right click outside': [[20, 0, 0], [-999, 1, 0], [21, 0, 0]],
  'left drag': [[20, 0, 0], ...drag(0, 27, 28, 29), [30, 0, 0]],
  'right drag': [[20, 0, 0], ...drag(4, 27, 28, 29), [30, 0, 0]],
  'double click': [[20, 0, 0], [20, 0, 6], [31, 0, 0]],
  'a slot that refuses the stack': [[20, 0, 0], [5, 0, 0], [20, 0, 0]],
  'an empty result slot': [[0, 0, 0]],
  'offhand slot': [[20, 0, 0], [45, 0, 0]],
  'offhand key': [[20, 40, 2]]
}
const SINCE = { 'offhand slot': 107, 'offhand key': 735 }
const LOGS = 21
/** The slot with a stack only the client shows. */
const WRONG = 33

export default {
  name: 'guesses',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    if (protocol > 754) return { skipped: 'from 1.17 on the client reports what its click did' }
    const { bot, Item } = client
    const rows = {}
    for (const [kind, clicks] of Object.entries(KINDS)) {
      if (protocol < (SINCE[kind] ?? 0)) continue
      client.closeInventory()
      await server.ask(`clear ${ctx.username}`)
      await server.ask('kill @e[type=minecraft:item]')
      await ctx.until(() => client.slots().every(s => !s), 1500)
      await ctx.give(20, 'birch_log', 16)
      await ctx.give(40, 'birch_log', LOGS - 16)
      await ctx.give(24, 'iron_helmet')
      await ctx.give(41, 'red_wool', 3)
      const start = Date.now()
      for (const [n, [slot, button, mode]] of clicks.entries()) {
        if (n === clicks.length - 1) {
          // One stack that is not there, one that is missing, and one on the cursor.
          const wool = Item.fromNotch(client.slots()[41])
          bot.inventory.updateSlot(WRONG, wool)
          bot.inventory.updateSlot(41, null)
          client.window().selectedItem = wool
        }
        const item = Item.toNotch(slot === WRONG ? Item.fromNotch(client.slots()[slot]) : null)
        client.wire.write('window_click', { windowId: 0, slot, mouseButton: button, action: ++client.clicks, mode, item })
        await ctx.idle(ctx.options.clicks?.gap ?? 30)
      }
      const read = async () => {
        const slots = await server.inventory()
        const wrong = inventoryDiff(protocol, slots, client.slots()).map(d => `slot ${d.slot}: ${d.problem}`)
        if (client.cursor()) wrong.push('a stack stays on the cursor')
        return { slots, wrong }
      }
      const right = () => ctx.until(async () => !(await read()).wrong.length, 1500)
      const answered = await right()
      if (!answered) {
        if (clicks.at(-1)[0] === WRONG) ctx.problem(`${kind}: the answer didn't put the client right`)
        client.closeInventory()
        await right()
      }
      const { slots, wrong } = await read()
      const drops = await server.drops()
      const logs = [...slots, ...drops].reduce((n, s) => n + (s?.name === 'birch_log' ? s.count : 0), 0)
      for (const w of wrong) ctx.problem(`${kind}: ${w}`, ctx.packets(/set_slot|window_items/, start))
      if (logs !== LOGS) ctx.problem(`${kind}: the server has ${logs} logs afterwards, not ${LOGS}`)
      rows[kind] = `right ${answered ? 'with the answer' : 'once closed'}: ${slots.map((s, n) => s && `${n}: ${describe(s)}`).filter(Boolean).join(', ')}${drops.length ? `, dropped ${drops.map(describe).join(', ')}` : ''}`
    }
    await server.ask(`clear ${ctx.username}`)
    await server.ask('kill @e[type=minecraft:item]')
    return { rows }
  }
}
