// The sneak and sprint keys. The server and other players must see both, a block must go against a
// table or a chest instead of opening it, and the sneak key must let the player off a vehicle. Then
// no key may stay held.
import { HOME, at } from '../context.js'
import { Keys, flags, ride, watcher } from '../player.js'

const KEYS = ['is_sneaking', 'is_sprinting']
const CROUCHING = 5
const VEHICLES = ['minecart', 'oak_boat', 'horse']

export default {
  name: 'sneak',
  timeoutMs: 90000,
  async run (ctx) {
    const { server, client, username: me } = ctx
    const keys = new Keys(client)
    const seen = {}
    const other = await watcher(ctx)
    const expect = async (when, ...want) => {
      const right = got => got.length === want.length && got.every(f => want.includes(f))
      const has = await ctx.until(async () => { const got = await flags(server, KEYS); return right(got) && got }, 1500) ?? await flags(server, KEYS)
      if (!right(has)) ctx.problem(`${when}: the server has ${has.join(' and ') || 'neither'}, not ${want.join(' and ') || 'neither'}`)
      const sneaking = want.includes('is_sneaking')
      const sprinting = want.includes('is_sprinting')
      const looks = s => s.sneaking === sneaking && s.sprinting === sprinting && (s.pose === undefined || (s.pose === CROUCHING) === sneaking)
      if (!await ctx.until(() => looks(other.see()), 1500)) ctx.problem(`${when}: another player sees ${JSON.stringify(other.see())}, not ${want.join(' and ') || 'neither'}`)
      seen[when] = { server: has, other: other.see() }
    }

    try {
      await expect('at first')
      keys.set({ sneak: true })
      await expect('sneaking', 'is_sneaking')
      const from = client.position()
      await client.walkTo(from.x, from.z + 1)
      await expect('walking on', 'is_sneaking')

      // With the key held a block goes on top; without it the block opens and nothing is placed.
      await ctx.give(36, 'dirt', 8)
      const use = async (block, pos, sneaking) => {
        if (!await ctx.put(pos, block)) return
        const top = { ...pos, y: pos.y + 1 }
        ctx.touch(top, 'dirt')
        await client.place(pos, 1)
        const placed = Boolean(await ctx.until(() => server.hasBlock(top, 'dirt'), sneaking ? 1500 : 500))
        if (placed !== sneaking) ctx.problem(`using a ${block} with dirt in hand, ${sneaking ? '' : 'not '}sneaking: the dirt was ${placed ? '' : 'not '}placed`)
        client.closeInventory()
        await ctx.idle(150)
      }
      await use('crafting_table', at(2, 0, 0), true)
      await use('chest', at(-2, 0, 0), true)
      keys.set({ sneak: false })
      await expect('let go')
      await use('crafting_table', at(2, 0, -2), false)

      keys.set({ sprint: true })
      await expect('sprinting', 'is_sprinting')
      keys.set({ sprint: false })
      await expect('no longer sprinting')

      // The key is up again before the client's next step on foot, so it never tells of that.
      for (const kind of VEHICLES) {
        await server.order(`tp ${me} ${HOME.x}.5 ${HOME.y} ${HOME.z}.5 0 0`)
        await server.order(`summon minecraft:${kind} ${HOME.x} ${HOME.y} ${HOME.z - 3} {Tags:["seat"],Tame:1b}`)
        await server.order(`ride ${me} mount @e[tag=seat,limit=1]`)
        const riding = async () => (await server.ask(`data get entity ${me} RootVehicle.Entity.id`)).some(l => l.includes(kind))
        if (!await riding()) { ctx.problem(`the server never put the player on the ${kind}`); continue }
        await ride(ctx, {}, () => false, 300)
        if (!await riding()) ctx.problem(`${kind}: the player is off before the key is pressed`)
        if (!await ride(ctx, { shift: true }, async () => !await riding())) ctx.problem(`${kind}: the sneak key does not let the player off`)
        await ctx.idle(1200)
        await expect(`off the ${kind}`)
        await server.ask('kill @e[tag=seat]')
      }
    } finally {
      await other.quit()
    }
    return seen
  }
}
