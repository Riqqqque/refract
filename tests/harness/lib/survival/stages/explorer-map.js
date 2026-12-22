// Maps that lead somewhere. The goal has a mark of its own, and the game keeps adding kinds: the trial chambers in
// 1.20.5, five more in 26.3. A client without the mark must get another one at the same place, or the map leads
// nowhere, and must not meet its name in the item, or it leaves the server.
import { listen } from '../player.js'

/** The goals, with the first version whose game has the mark, and the number it has there. */
const GOALS = [
  { goal: 'monument', since: 315, is: 9 }, { goal: 'mansion', since: 315, is: 8 }, { goal: 'red_x', since: 393, is: 26 },
  { goal: 'village_plains', since: 764, is: 28 }, { goal: 'trial_chambers', since: 766, is: 34 },
  { goal: 'mineshaft', since: 777, is: 38 }, { goal: 'abandoned_camp', since: 777, is: 35 }
]
/** What stands in for it: a red cross, and up to 1.12.2 a white one. */
const cross = protocol => protocol < 393 ? 4 : 26

export default {
  name: 'explorer-map',
  timeoutMs: 60000,
  async run (ctx) {
    const { client, server, protocol } = ctx
    let marks = []
    const stop = listen(client, (name, d) => {
      const sent = name === 'map' && (d.icons ?? d.decorations)
      // One byte up to 1.12.2: the kind, then the direction.
      if (sent) marks = sent.map(i => ({ kind: i.type ?? (i.directionAndType & 255) >> 4, x: i.x, z: i.z ?? i.y }))
    })
    try {
      await ctx.give(36, 'map')
      client.useItem()
      const map = await ctx.until(async () => { const s = (await server.inventory())[36]; return s?.name === 'filled_map' && s }, 2000)
      if (!map) return ctx.problem('using an empty map drew none')
      const id = map.components['minecraft:map_id']
      for (const { goal, since, is } of GOALS) {
        // The mark stays on this map, so each goal has a place of its own, 40 blocks out: two units of a map per block.
        const x = 40 - 10 * GOALS.findIndex(g => g.goal === goal)
        marks = []
        const at = Date.now()
        await ctx.give(36, `filled_map[map_id=${id},map_decorations={"${goal}":{type:"minecraft:${goal}",x:${x}.0d,z:-40.0d,rotation:180.0f}}]`)
        const near = m => Math.abs(m.x - 2 * x) <= 2 && Math.abs(m.z + 80) <= 2
        const mark = await ctx.until(() => marks.find(near), 4000)
        const want = protocol >= since ? is : cross(protocol)
        if (mark?.kind !== want) ctx.problem(`the goal of a map to a ${goal} is marked ${mark ? `with ${mark.kind}` : 'nowhere'}, not with ${want}`, ctx.packets(/^map$/, at))
        if (protocol >= 766 && protocol < since && JSON.stringify(client.slots()[36], (_k, v) => typeof v === 'bigint' ? String(v) : v).includes(`minecraft:${goal}`)) ctx.problem(`the item names the mark ${goal}, which the client can't read`)
      }
      await ctx.compare(200)
    } finally {
      stop()
      await server.order(`clear ${ctx.username}`)
    }
  }
}
