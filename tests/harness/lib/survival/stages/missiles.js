// What a player throws, shoots and casts: it flies for the client and for a second player, does on the server
// what it should, and is gone from the hand.
import { HOME } from '../context.js'
import { entityData, listen, summon, typeOf } from '../entities.js'
import { watcher } from '../player.js'
import { placeOf } from './blows.js'
import { hold, uses } from './holding.js'

const TOUGH = 200
const round = n => Math.round(n * 100) / 100
const SPAWN = /^spawn_entity/

/** The type a client gives entity `id`, without case and underscores. */

export default {
  name: 'missiles',
  timeoutMs: 90000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const latency = ctx.options.latency ?? 0
    const me = client.selfId()
    const mine = listen(client)
    const eye = await watcher(ctx)
    const theirs = listen(eye.client)
    const [x, z] = [HOME.x + 0.5, HOME.z + 0.5]
    const seen = {}
    const look = async pitch => { await server.order(`tp ${ctx.username} ${x} ${HOME.y} ${z} 0 ${pitch}`); await ctx.idle(150 + latency) }
    const clear = async () => { await server.ask('kill @e[type=!minecraft:player]'); await server.order(`clear ${ctx.username}`); await ctx.idle(100) }
    /** Uses what is in the hand, once, and returns what it made fly for both players. */
    const throws = async what => {
      const start = Date.now()
      client.useItem()
      if (!await ctx.until(() => mine.since(start, SPAWN).length, 1200 + latency)) ctx.problem(`${what}: nothing flies`, ctx.packets(/use_item|block_place/, start))
      seen[what] = typeOf(client, mine.since(start, SPAWN).at(-1)?.data.entityId)
      if (!await ctx.until(() => theirs.since(start, SPAWN).length, 300)) ctx.problem(`${what}: another player sees nothing fly`)
      return start
    }
    const left = async (what, slot, count) => {
      if (!await ctx.until(() => (ctx.shown(slot)?.count ?? 0) === count, 1000 + latency)) ctx.problem(`${what}: the client has ${ctx.shown(slot)?.count ?? 0} left in the hand, not ${count}`)
    }
    try {
      await server.order(`tp RefractEye ${x - 3} ${HOME.y} ${z} -90 0`)
      await client.select(0)

      // A bow: seen drawn, and as strong as it was drawn.
      await clear()
      await ctx.give(36, 'bow')
      await ctx.give(37, 'arrow', 3)
      await look(5)
      const cow = await summon(ctx, mine, 'cow', { x, z: z + 7, nbt: `,Health:${TOUGH}f,attributes:[{id:"minecraft:max_health",base:${TOUGH}}]` })
      let start = Date.now()
      const drawn = await hold(ctx, 1300 + latency, { during: () => uses(eye, me, protocol) })
      if (!drawn) ctx.problem('another player doesn\'t see the bow drawn')
      await ctx.until(async () => await cow.health() < TOUGH, 1500 + latency)
      seen.bow = round(TOUGH - await cow.health())
      if (seen.bow < 6) ctx.problem(`an arrow from a drawn bow did ${seen.bow} damage`, ctx.packets(/use_item|block_place|block_dig/, start))
      if (!mine.since(start, SPAWN).length || !theirs.since(start, SPAWN).length) ctx.problem('the arrow flew, and not both players saw it')
      await left('bow', 37, 2)
      // One into the ground, and picked up again.
      await server.ask('kill @e[type=!minecraft:player]')
      await look(50)
      await hold(ctx, 400)
      await left('bow', 37, 1)
      await client.walkTo(x, z + 2.5, () => client.collects.length > 0, 4000)
      await left('an arrow picked up', 37, 2)

      for (const [item, pitch] of [['snowball', 0], ['egg', 0], ['ender_pearl', 45], ['experience_bottle', 70], ['wind_charge', 85],
        ['splash_potion[potion_contents={potion:"minecraft:swiftness"}]', 85], ['lingering_potion[potion_contents={potion:"minecraft:swiftness"}]', 85]]) {
        const what = item.replace(/\[.*/, '')
        await clear()
        await server.ask(`effect clear ${ctx.username}`)
        await ctx.give(36, item, what.endsWith('potion') ? 1 : 3)
        await look(pitch)
        const from = await throws(what)
        await left(what, 36, what.endsWith('potion') ? 0 : 2)
        const told = (re, test = () => true) => ctx.until(() => mine.since(from, re).some(test), 2500 + latency)
        if (what === 'ender_pearl' && !await told(/^position$/)) ctx.problem('the pearl lands, and the player stays where they are')
        if (what === 'experience_bottle' && !await told(/^experience$/, p => p.data.totalExperience > 0)) ctx.problem('the bottle breaks, and the player gets no experience')
        if (what === 'wind_charge' && !await told(/^(explosion|explode|entity_velocity)$/)) ctx.problem('the wind charge bursts, and the player isn\'t thrown')
        if (what.endsWith('potion') && !await told(/^entity_effect$/, p => p.data.entityId === me)) ctx.problem(`${what}: it breaks at the player's feet, and nothing works on them`)
      }
      await server.ask(`effect clear ${ctx.username}`)

      // A rod: the line hangs on the player, takes hold of an animal and pulls it.
      await clear()
      await ctx.give(36, 'fishing_rod')
      await look(12)
      const fish = await summon(ctx, mine, 'cow', { x, z: z + 5, nbt: ',NoAI:0b,attributes:[{id:"minecraft:movement_speed",base:0}]' })
      start = await throws('fishing_rod')
      const float = mine.since(start, SPAWN).at(-1)?.data
      if (float && (float.objectData ?? float.data) !== me) ctx.problem(`the line hangs on entity ${float.objectData ?? float.data}, and the player is ${me}`)
      const hooked = await ctx.until(() => mine.since(start, /^entity_metadata$/).some(p => p.data.entityId === float?.entityId && p.data.metadata.some(m => m.value === fish.id + 1)), 2500 + latency)
      if (!hooked && protocol >= 107) ctx.problem('the hook takes hold of the animal, and the client isn\'t told', mine.since(start, /^entity_metadata$/).map(p => JSON.stringify(p.data).slice(0, 200)))
      if (protocol < 107) await ctx.idle(700)
      client.useItem()
      await ctx.idle(1000 + latency)
      const [, , pz] = await entityData(server, fish.selector, 'Pos')
      seen.pulled = round(z + 5 - pz)
      if (!(seen.pulled > 0.3)) ctx.problem(`the rod pulled the animal ${seen.pulled} blocks`)
      const there = placeOf(client, fish.id)
      if (!there || Math.abs(there.z - pz) > 0.1) ctx.problem(`the animal on the line is at ${round(pz)}, and for the client at ${there ? round(there.z) : 'no place'}`)
      if (float && !await ctx.until(() => !client.hasEntity(float.entityId), 1000)) ctx.problem('the line is in, and the client still has the float')
      return seen
    } finally {
      mine.stop()
      theirs.stop()
      await eye.quit()
      await server.ask('kill @e[type=!minecraft:player]')
      await server.ask(`effect clear ${ctx.username}`)
      await server.ask(`clear ${ctx.username}`)
      await server.order(`tp ${ctx.username} ${x} ${HOME.y} ${z} 0 0`)
    }
  }
}
