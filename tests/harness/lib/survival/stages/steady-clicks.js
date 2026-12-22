// What a player sees while clicking about in a chest at an ordinary pace, faster than the server's answers come. The
// game shows a click at once. An answer to an earlier click, painted over that, shows a stack where it was a moment ago.
import { at } from '../context.js'
import { closeChecked, containerDiff, holdings, openBlock } from '../containers.js'
import { clientStack, describe } from '../items.js'
import { predictDrag, predictIn } from '../menu.js'

/** Milliseconds between two clicks of somebody who sorts a chest. */
const GAP = 150

const LOGS = [0, 1, 2, 3, 4, 5].map(slot => `{Slot:${slot}b,id:"minecraft:birch_log",count:${10 + slot}}`)
const MIXED = ['stone', 'dirt', 'oak_planks', 'sand', 'gravel', 'cobblestone'].map((id, slot) => `{Slot:${slot}b,id:"minecraft:${id}",count:${20 + slot}}`)
// What older clients have stand-ins for: copper up to 1.21.8, the dandelion up to 1.21.11, sulfur up to 26.1, one of them worn.
const NEW = [['copper_sword', 1], ['copper_axe', 1, ',components:{"minecraft:damage":30}'], ['copper_lantern', 12], ['copper_nugget', 23], ['golden_dandelion', 24], ['potent_sulfur', 25]]
  .map(([id, count, more = ''], slot) => `{Slot:${slot}b,id:"minecraft:${id}",count:${count}${more}}`)
// Bundles with something in them, of which one is worn, one has two stacks, and one an item older clients lack.
const FULL = [
  '{id:"minecraft:stone",count:20}', '{id:"minecraft:birch_log",count:12},{id:"minecraft:apple",count:1}',
  '{id:"minecraft:copper_nugget",count:23}', '{id:"minecraft:iron_sword",count:1,components:{"minecraft:damage":30}}'
].map((held, slot) => `{Slot:${slot}b,id:"minecraft:bundle",count:1,components:{"minecraft:bundle_contents":[${held}]}}`)

// Every kind of click with what lies in the chest and the moves, each a function of what the driver can do.
const KINDS = [
  { what: 'one click', items: MIXED, moves: ({ click }) => [click(0)] },
  { what: 'pick up and put down', items: MIXED, moves: ({ click }) => [click(0), click(9), click(9), click(18)] },
  { what: 'halves and single items', items: MIXED, moves: ({ click }) => [click(0, 1), click(9, 1), click(10, 1), click(11, 1), click(12)] },
  { what: 'drag', items: MIXED, moves: ({ click, drag }) => [click(0), drag([9, 10, 11, 12], 0), click(1), drag([18, 19, 20], 1), click(21)] },
  { what: 'shift click', items: MIXED, moves: ({ shift, mine }) => [shift(0), shift(1), shift(2), shift(mine(44)), shift(3), shift(4)] },
  { what: 'number keys', items: MIXED, moves: ({ key }) => [key(0, 0), key(1, 1), key(2, 2), key(9, 0), key(10, 1), key(3, 1)] },
  { what: 'double click', items: LOGS, moves: ({ click, gather }) => [click(0), gather(0), click(9)] },
  { what: 'sorting', items: MIXED, moves: ({ click }) => [click(0), click(5), click(4), click(3), click(2), click(1), click(0), click(9), click(9), click(18)] },
  { what: 'sorting stand-ins', items: NEW, moves: ({ click, shift, key }) => [click(0), click(5), click(4), click(3), click(1), click(9), shift(2), key(5, 1), click(9), click(18)] },
  { what: 'sorting bundles', items: FULL, moves: ({ click, shift, key }) => [click(0), click(9), click(1), click(10), click(2), click(11), click(3), click(12), click(9), click(18), shift(10), key(11, 1)] }
]

/** The window as it would be if every click did at once what the game shows, and nothing came from a server. */
class Ideal {
  constructor (screen, cursor) {
    Object.assign(this, { protocol: screen.protocol, kind: screen.kind, size: screen.size, total: screen.total, slots: screen.view(), cursor })
  }

  at (n) { return this.size + n - 9 }
  read (n) { return this.slots[n] ?? null }
  take (next) {
    for (const [n, stack] of Object.entries(next.slots)) this.slots[n] = stack
    this.cursor = next.cursor
  }
}

/** Notes every moment `picture()` is not what `want()` says. */
function watch (picture, want) {
  const wrong = []
  let since = null
  const look = () => {
    if (picture() === want()) since = null
    else {
      if (since === null) wrong.push({ from: Date.now(), ms: 0 })
      since = Date.now()
      wrong.at(-1).ms = since - wrong.at(-1).from
    }
  }
  const timer = setInterval(look, 4)
  return { look, stop () { clearInterval(timer); return wrong.map(w => w.ms + 4) } }
}

export default {
  name: 'steady-clicks',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client } = ctx
    const latency = ctx.options.latency ?? 0
    const pos = at(0, 0, 2)
    const show = raw => describe(clientStack(ctx.protocol, raw))
    const rows = []
    for (const { what, items, moves } of KINDS) {
      await server.order(`clear ${ctx.username}`)
      await server.setBlock(pos, 'air')
      const screen = await openBlock(ctx, pos, `chest[facing=south]{Items:[${items}]}`, 'generic_9x3')
      if (!screen) continue
      await ctx.idle(300 + 2 * latency)
      const before = await holdings(ctx, [pos])
      const ideal = new Ideal(screen, client.cursor())
      const picture = () => [...screen.view(), client.cursor()].map(show)
      const want = () => [...ideal.slots, ideal.cursor].map(show)
      const seen = watch(() => picture().join(), () => want().join())
      const lost = []
      const click = (slot, button, mode) => async () => {
        ideal.take(predictIn(ideal, ideal.cursor, slot, button, mode))
        await client.clickAs(slot, button, mode, screen)
      }
      const doing = moves({
        mine: n => screen.at(n),
        click: (slot, button = 0) => click(slot, button, 0),
        shift: slot => click(slot, 0, 1),
        key: (slot, n) => click(slot, n, 2),
        gather: slot => click(slot, 0, 6),
        drag: (slots, button) => async () => {
          // With nothing on the cursor a game starts no drag.
          if (!client.cursor()) return lost.push(`the drag over ${slots}`)
          ideal.take(predictDrag(ideal, ideal.cursor, slots, button))
          await client.drag(slots, button, screen)
        }
      })
      for (const move of doing) {
        seen.look()
        await move()
        await ctx.idle(GAP)
      }
      await ctx.idle(300 + 2 * latency)
      const wrong = seen.stop()
      for (const l of lost) ctx.problem(`${what}: ${l} never began, as the cursor looked empty`)
      if (!lost.length) picture().forEach((s, n, all) => { if (s !== want()[n]) ctx.problem(`${what}: ${n === all.length - 1 ? 'the cursor' : `window slot ${n}`} has ${s} in the end, not ${want()[n]}`) })
      for (const d of await containerDiff(ctx, screen, [{ pos, slots: 27 }])) ctx.problem(`${what}: ${d}`)
      await closeChecked(ctx, what, before, [pos])
      rows.push({ what, moves: doing.length, lost: lost.length, times: wrong.length, longest: Math.max(0, ...wrong), all: wrong.reduce((a, b) => a + b, 0) })
    }
    const summary = `${latency} ms there and back, ${GAP} ms between moves. An older picture was seen at: ` +
      (rows.filter(r => r.times).map(r => `${r.what} ${r.times} times in ${r.moves} moves, ${r.longest} ms at most, ${r.all} ms in all`).join('; ') || 'none')
    return { summary, rows }
  }
}
