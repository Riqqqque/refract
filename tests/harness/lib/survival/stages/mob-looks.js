// How entities look: what their metadata says, read at the place each version's own client reads it.
import { HOME } from '../context.js'
import { listen, summon } from '../entities.js'

/** The first metadata entry of an entity class's own: `Entity` got four more of them over the years. */
const own = protocol => protocol >= 755 ? 8 : protocol >= 477 ? 7 : protocol >= 210 ? 6 : 5

/** The woods a boat could be made of, in the order the client numbers them (`Boat.Type`, and 1.9's `EntityBoat`). */
export const woods = protocol => ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'cherry', 'dark_oak', 'mangrove', 'bamboo']
  .filter(w => protocol >= { cherry: 762, bamboo: 761, mangrove: 759 }[w] || !['cherry', 'bamboo', 'mangrove'].includes(w))

/** Boats of 26.4.1, and the wood a client without them is shown: the one its boat item gets. */
const BOATS = [
  ['oak_boat', 'oak'], ['spruce_boat', 'spruce'], ['birch_boat', 'birch'], ['jungle_boat', 'jungle'], ['acacia_boat', 'acacia'], ['dark_oak_boat', 'dark_oak'],
  ['cherry_boat', 'cherry', 'birch'], ['mangrove_boat', 'mangrove', 'jungle'], ['bamboo_raft', 'bamboo', 'oak'], ['pale_oak_boat', 'pale_oak', 'dark_oak'], ['poplar_boat', 'poplar', 'oak'],
  ['dark_oak_chest_boat', 'dark_oak'], ['mangrove_chest_boat', 'mangrove', 'jungle']
]
const SINCE = { pale_oak: 768, poplar: 777 }

/** Animals 1.21.2 gave a size of their own, by type, data and size of a grown one. 1.20.5 to 1.21.1 hear of it as `scale`. */
const SIZES = [
  ['dolphin', ',Age:-24000', 0.65], ['squid', ',Age:-24000', 0.625], ['glow_squid', ',Age:-24000', 0.625], ['salmon', ',type:"small"', 0.5], ['salmon', ',type:"large"', 1.5], ['salmon', '', 1], ['dolphin', '', 1]
]

/** The first metadata entry of an animal's own, after `AgeableMob`. */
const animal = protocol => protocol >= 755 ? 17 : protocol >= 573 ? 16 : protocol >= 477 ? 15 : protocol >= 210 ? 13 : 12

/**
 * Mobs a client has another in place of, with what makes that one look like the real one: the clients it is so for, from and up to
 * before, the metadata entry, by protocol, and its value. `size` is what the client hears of as `scale`.
 */
const STAND_INS = [
  { type: 'copper_golem', clients: [766, 773], size: 0.363 },
  { type: 'shulker', clients: [47, 107], entry: () => 16, value: 2 },
  { type: 'fox', nbt: ',Sitting:1b', clients: [47, 477], entry: p => p < 107 ? 16 : animal(p), value: 1 },
  { type: 'fox', nbt: '', clients: [47, 477], entry: p => p < 107 ? 16 : animal(p), value: 0 },
  ...[['temperate', 4], ['warm', 1], ['cold', 0]].map(([variant, value]) => ({ type: 'frog', nbt: `,variant:"minecraft:${variant}"`, clients: [47, 759], entry: p => p < 107 ? 18 : animal(p), value }))
]

/** How large the client was last told entity `id` is, of its usual size. */
function sizeOf (heard, id) {
  const told = heard.packets.filter(p => p.name === 'entity_update_attributes' && p.data.entityId === id).flatMap(p => p.data.properties)
  return told.findLast(a => /(^|[.:])scale$/.test(String(a.key)))?.value ?? 1
}

/** What entity `id` is to the client: its type, and its metadata by index where the driver has it. */
function look (client, id) {
  if (!client.bot) return { type: client.world.mobs.get(id)?.kind?.name, data: null }
  const e = client.bot.entities[id]
  return { type: e?.name, data: e?.metadata ?? [] }
}

/** The wood a boat has for the client, or null if that version's boats have none. */
export function woodOf (protocol, { type, data }) {
  if (protocol >= 768) return type?.replace(/(_chest)?_(boat|raft)$/, '') ?? 'none'
  if (protocol < 107) return null
  // Hurt time, direction and damage come first. The oak boat's 0 is the default, so it may be left out.
  const value = data?.[own(protocol) + 3] ?? 0
  return woods(protocol)[value] ?? `wood ${value}`
}

/** Which way every boat of the stage points. */
const BOW = 40

/** Where a boat points that `packet` puts in the world, in degrees like a player's yaw. 1.8 has the yaw of its stern, counted from east. */
export function bow (protocol, { yaw }) {
  return (((yaw * 360 / 256) + (protocol < 107 ? 90 : 0)) % 360 + 360) % 360
}

export default {
  name: 'mob-looks',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client } = ctx
    const heard = listen(client)
    const at = { x: HOME.x + 0.5, z: HOME.z + 3.5 }
    try {
      for (const [type, wood, standIn] of BOATS) {
        const has = SINCE[wood] ? ctx.protocol >= SINCE[wood] : woods(ctx.protocol).includes(wood)
        const right = has ? wood : standIn
        const { id, selector } = await summon(ctx, heard, type, { ...at, nbt: `,Rotation:[${BOW}f,0f]` })
        const points = bow(ctx.protocol, heard.packets.findLast(p => /^spawn_entity/.test(p.name) && p.data.entityId === id).data)
        if (Math.abs(points - BOW) > 2) ctx.problem(`${type}: it points to ${points}, and should point to ${BOW}`)
        const seen = () => woodOf(ctx.protocol, look(client, id))
        const ok = () => seen() === null || seen() === right
        // The type may be told after the spawn, and a wood that is right by default could still change.
        await ctx.idle(60)
        if (!await ctx.until(ok, 1000)) ctx.problem(`${type}: the client shows ${seen()}, and should show ${right}`)
        await server.ask(`kill ${selector}`)
      }
      if (ctx.protocol === 766 || ctx.protocol === 767) {
        for (const [type, nbt, size] of SIZES) {
          const { id, selector } = await summon(ctx, heard, type, { ...at, nbt })
          const right = by => ctx.until(() => Math.abs(sizeOf(heard, id) - by) < 1e-6, 1000)
          await ctx.idle(60)
          if (!await right(size)) ctx.problem(`${type}${nbt}: the client has it ${sizeOf(heard, id)} times as large, and should have it ${size}`)
          if (nbt.includes('Age')) {
            await server.ask(`data merge entity ${selector} {Age:0}`)
            if (!await right(1)) ctx.problem(`${type}: grown up, the client has it ${sizeOf(heard, id)} times as large`)
          }
          await server.ask(`kill ${selector}`)
        }
      }
      for (const { type, nbt = '', clients: [from, to], size, entry, value } of STAND_INS) {
        if (ctx.protocol < from || ctx.protocol >= to || !client.bot) continue
        const { id, selector } = await summon(ctx, heard, type, { ...at, nbt })
        // What is right by default may be left out, and wrong a moment later.
        await ctx.idle(60)
        const seen = () => size ? sizeOf(heard, id) : Number(look(client, id).data?.[entry(ctx.protocol)] ?? 0)
        if (!await ctx.until(() => Math.abs(seen() - (size ?? value)) < 1e-6, 1000)) ctx.problem(`${type}${nbt}: the client's ${look(client, id).type} has ${seen()}, and should have ${size ?? value}`)
        await server.ask(`kill ${selector}`)
      }
      // The next stage would take a dying one for its own.
      await ctx.until(() => !client.bot || !Object.values(client.bot.entities).some(e => e !== client.bot.entity && e.name && e.type !== 'player'), 2000)
    } finally {
      heard.stop()
      await server.ask('kill @e[type=!minecraft:player]')
    }
  }
}
