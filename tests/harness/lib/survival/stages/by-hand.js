// What a player does to things and animals with a click at a place on them: dresses an armor stand and undresses it, hangs
// something in an item frame and turns it, ties a cow to a fence and gives it a name.
import { HOME, at, spot } from '../context.js'
import { entityData, hit, listen, summon } from '../entities.js'

export default {
  name: 'by-hand',
  timeoutMs: 90000,
  async run (ctx) {
    const { server, client, protocol, username } = ctx
    const heard = listen(client)
    const place = { x: HOME.x + 0.5, z: HOME.z + 2.5 }
    const wall = at(2, 0, 3)
    const fence = at(-2, 0, 2)

    /**
     * One right click as that version's own client makes it: where on the thing, and then plainly, unless the thing took the first.
     * From 26.1 on it is one packet. `took` says whether that game's own thing takes it.
     */
    const right = (id, on, took = false) => {
      if (!client.wire) return client.send('use_entity', { target: id, hand: 'main_hand', location: on, sneaking: false })
      client.wire.write('use_entity', { target: id, mouse: 2, ...on, hand: 0, sneaking: false })
      if (!took) client.wire.write('use_entity', { target: id, mouse: 0, hand: 0, sneaking: false })
    }
    /** Waits until the server has at `path` of `selector` what `is` wants, and tells what it has if it never does. */
    const comes = async (what, selector, path, is) => {
      let has
      if (!await ctx.until(async () => is(has = await entityData(server, selector, path)), 2000)) ctx.problem(`${what}: the server has ${JSON.stringify(has)}`, ctx.packets(/use_entity|equipment|attach_entity|set_slot|attack/))
    }
    const seen = async (what, name, right) => {
      if (!await ctx.until(() => heard.since(from, name).some(({ data }) => right(data)), 2000)) ctx.problem(`${what}: the client isn't told`, ctx.packets(/equipment|attach_entity|entity_metadata|spawn_entity|entity_destroy/))
    }
    /** What the client is told `id` wears: every piece there is something in. */
    const wears = id => data => data.entityId === id && (data.equipments ?? [data]).some(e => { const it = e.item; return Boolean(it) && (it.present ?? it.itemId ?? it.blockId ?? it.itemCount) !== false && it.blockId !== -1 && it.itemCount !== 0 })
    const gone = id => ctx.until(() => !client.hasEntity(id), 2000)
    let from = Date.now()

    try {
      await client.select(0)
      const stand = await summon(ctx, heard, 'armor_stand', { ...place, nbt: ',ShowArms:1b' })
      for (const [item, slot, y] of [['iron_helmet', 'head', 1.7], ['iron_chestplate', 'chest', 1.2], ['iron_sword', 'mainhand', 1]]) {
        await ctx.give(36, item)
        from = Date.now()
        right(stand.id, { x: 0, y, z: -0.25 }, true)
        await comes(`${item} on an armor stand`, stand.selector, `equipment.${slot}.id`, id => id === `minecraft:${item}`)
        await seen(`${item} on an armor stand`, /^entity_equipment$/, wears(stand.id))
        await ctx.compare()
      }
      // With an empty hand the place counts: the helmet, and not what is below it.
      right(stand.id, { x: 0, y: 1.7, z: -0.25 }, true)
      await comes('a click on the head of an armor stand', stand.selector, 'equipment', it => it && !it.head && it.chest && it.mainhand)
      if (!await ctx.until(async () => await server.count('iron_helmet') === 1, 2000)) ctx.problem('the helmet off an armor stand never came to the player')
      await ctx.compare()
      hit(client, stand.id)
      await ctx.idle(100)
      hit(client, stand.id)
      if (!await gone(stand.id)) ctx.problem('an armor stand hit twice still stands')
      await server.order(`clear ${username}`)

      // A frame on a wall, to the north side of it.
      await ctx.put(wall, 'stone')
      const before = Date.now()
      await server.order(`summon minecraft:item_frame ${wall.x} ${wall.y} ${wall.z - 1} {Facing:2b,Tags:["frame"]}`)
      const frame = '@e[tag=frame,limit=1]'
      const spawned = await ctx.until(() => heard.since(before, /^spawn_entity$/)[0], 2000)
      if (!spawned) throw new Error('the item frame never reached the client')
      const id = spawned.data.entityId
      const middle = { x: 0, y: 0, z: -0.03 }
      await ctx.give(36, 'compass')
      from = Date.now()
      right(id, middle)
      await comes('a compass in an item frame', frame, 'Item.id', it => it === 'minecraft:compass')
      await seen('a compass in an item frame', /^entity_metadata$/, data => data.entityId === id)
      if (!await ctx.until(async () => await server.count('compass') === 0, 2000)) ctx.problem('the compass is in the frame and with the player')
      await ctx.compare()
      right(id, middle)
      await comes('a second click on the frame', frame, 'ItemRotation', n => n === 1)
      hit(client, id)
      await comes('a hit on a full frame', frame, 'Item', it => !it)
      if (!client.hasEntity(id)) ctx.problem('one hit took the whole frame')
      hit(client, id)
      if (!await gone(id)) ctx.problem('an empty frame that is hit still hangs there')
      await server.order(`clear ${username}`)

      const cow = await summon(ctx, heard, 'cow', place)
      await ctx.give(36, 'lead')
      from = Date.now()
      right(cow.id, { x: 0, y: 0.7, z: -0.4 })
      await comes('a lead on a cow', cow.selector, 'leash', it => Boolean(it))
      await seen('a lead on a cow', /^attach_entity$/, data => data.entityId === cow.id && data.vehicleId === client.selfId())
      await ctx.compare()
      await ctx.put(fence, 'oak_fence')
      from = Date.now()
      await client.use(fence, 2)
      let knot
      await seen('a cow tied to a fence', /^attach_entity$/, data => { knot = data.vehicleId; return data.entityId === cow.id && knot !== client.selfId() && knot > 0 && client.hasEntity(knot) })
      // Undone with a click on the knot, and the lead lies there.
      from = Date.now()
      if (knot > 0) right(knot, { x: 0, y: 0.1, z: -0.1 })
      await seen('a click on the knot', /^attach_entity$/, data => data.entityId === cow.id && data.vehicleId !== knot)

      await ctx.give(36, 'name_tag[custom_name="Bert"]')
      right(cow.id, { x: 0, y: 0.7, z: -0.4 })
      await comes('a name tag on a cow', cow.selector, 'CustomName', name => JSON.stringify(name ?? '').includes('Bert'))
      await ctx.compare()
    } finally {
      heard.stop()
      await server.ask('kill @e[type=!minecraft:player]')
      await server.ask(`clear ${username}`)
      for (const p of [wall, fence]) await server.ask(`setblock ${spot(p)} minecraft:air`)
    }
  }
}
