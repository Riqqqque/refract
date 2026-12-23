// Blocks and items on show. From 1.19.4 on the client has block and item displays. An older one sees a stand,
// invisible and without a size, that wears the block, or a dropped item that rides one.
import { HOME } from '../context.js'
import { listen } from '../entities.js'
import { seats } from './riders.js'

/** How high the middle of what a stand wears is above its feet, and of what a small one wears. */
const WORN = 1.6885
const WORN_SMALL = 0.90075
/** How far below an item display that lies on a block the stand is that its dropped item rides: high enough for the item to be lit from the block it is in. */
const BELOW = 0.1725
const NEAR = 0.05

/** What `packets` put on the head of each entity, by its ID, as the client reads it. */
export function heads (packets, protocol) {
  const on = new Map()
  for (const { name, data } of packets) {
    if (name !== 'entity_equipment') continue
    for (const { slot, item } of data.equipments ?? [data]) if (slot === (protocol === 47 ? 4 : 5)) on.set(data.entityId, item)
  }
  return on
}

export default {
  name: 'displays',
  timeoutMs: 40000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const heard = listen(client)
    const [x, y, z] = [HOME.x + 0.5, -58, HOME.z + 3.5]
    const start = Date.now()
    const all = () => heard.since(start, /./)
    const lines = () => ctx.packets(/spawn_entity|equipment|passengers|attach_entity|teleport|entity_metadata/)
    const stands = () => Object.values(client.bot.entities)
      .filter(e => /^armor_?stand$/i.test(e.name) && Math.hypot(e.position.x - x, e.position.z - z) < 4)
    /** The things the client shows on heads, as `[what, x, y, z]` with the middle of each. */
    const worn = () => {
      const on = heads(all(), protocol)
      return stands().map(e => [ctx.shownRaw(on.get(e.id) ?? null), e.position.x, e.position.y - client.lift + (e.metadata?.[protocol === 47 ? 10 : flags(protocol)] & 1 ? WORN_SMALL : WORN), e.position.z])
        .filter(([what]) => /\w+_block|stone/.test(what))
    }
    const expect = async (what, wanted) => {
      const right = () => {
        const now = worn()
        return now.length === wanted.length && wanted.every(([item, ...at]) => now.some(([shown, ...there]) => shown.includes(item) && at.every((n, i) => Math.abs(n - there[i]) < NEAR)))
      }
      if (!await ctx.until(right, 1500)) ctx.problem(`${what}: the client shows ${JSON.stringify(worn())}, and should show ${JSON.stringify(wanted)}`, lines())
    }
    try {
      await server.order(`summon block_display ${x} ${y} ${z} {Tags:["show"],block_state:"minecraft:diamond_block"}`)
      if (protocol >= 762) {
        const here = () => all().some(p => /^spawn_entity$/.test(p.name) && Math.hypot(p.data.x - x, p.data.z - z) < 0.1)
        if (!await ctx.until(here, 1500)) ctx.problem('the block display never reached the client')
        return { shown: 'itself' }
      }
      const show = '@e[tag=show,limit=1]'
      await expect('a block', [['diamond_block', x + 0.5, y + 0.5, z + 0.5]])
      await server.order(`data merge entity ${show} {transformation:{translation:[0f,1f,0f],scale:[0.5f,0.5f,0.5f],left_rotation:[0f,0f,0f,1f],right_rotation:[0f,0f,0f,1f]}}`)
      await expect('half the size and a block higher', [['diamond_block', x + 0.25, y + 1.25, z + 0.25]])
      await server.order(`tp ${show} ${x - 1} ${y} ${z} 90 0`)
      // It looks west now, and its corner is where it was: the middle is north of it no longer, but to the west.
      await expect('moved and turned', [['diamond_block', x - 1.25, y + 1.25, z + 0.25]])
      await server.order(`kill ${show}`)
      await expect('removed', [])

      await server.order(`summon block_display ${x} ${y} ${z} {Tags:["show"],block_state:"minecraft:gold_block",Passengers:[{id:"block_display",Tags:["part"],block_state:"minecraft:iron_block",transformation:{translation:[0f,1f,0f],scale:[1f,1f,1f],left_rotation:[0f,0f,0f,1f],right_rotation:[0f,0f,0f,1f]}}]}`)
      await expect('one on another', [['gold_block', x + 0.5, y + 0.5, z + 0.5], ['iron_block', x + 0.5, y + 1.5, z + 0.5]])
      await server.order(`tp ${show} ${x} ${y + 1} ${z}`)
      await expect('one on another, moved', [['gold_block', x + 0.5, y + 1.5, z + 0.5], ['iron_block', x + 0.5, y + 2.5, z + 0.5]])
      await server.order('kill @e[type=block_display]')
      await expect('both removed', [])

      const then = Date.now()
      await server.order(`summon item_display ${x} ${y} ${z} {Tags:["show"],item:{id:"minecraft:diamond",count:1}}`)
      const riding = () => {
        const seated = seats(all())
        return stands().find(e => Math.abs(e.position.y - client.lift + BELOW - y) < NEAR && [...seated].some(([rider, mount]) => mount === e.id && /^item(_stack)?$/i.test(client.bot.entities[rider]?.name)))
      }
      const diamond = () => heard.since(then, /^entity_metadata$/).some(p => /diamond/.test(p.data.metadata.map(m => m.value && typeof m.value === 'object' ? ctx.shownRaw(m.value) : '').join()))
      if (!await ctx.until(() => riding() && diamond(), 1500)) ctx.problem('the client has no diamond that hovers where the item display is', lines())
      await server.order(`kill ${show}`)
      if (!await ctx.until(() => !stands().length, 1500)) ctx.problem('the item display is gone, and the client still has its stand')
      return {}
    } finally {
      heard.stop()
      await server.ask('kill @e[type=!minecraft:player]')
    }
  }
}

// Where an armor stand's own flags are: 1.9 put them at 10, 1.10 at 11, 1.14 at 13, 1.15 at 14 and 1.17 at 15.
function flags (protocol) {
  return protocol >= 755 ? 15 : protocol >= 573 ? 14 : protocol >= 477 ? 13 : protocol >= 210 ? 11 : 10
}
