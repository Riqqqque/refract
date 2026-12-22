import { at } from '../context.js'
import { entityData } from '../entities.js'
import { Mounts } from '../mount.js'

// A right click on a shelf with a stick in one hand and snowballs in the other, by a player who rides past it. The shelf
// takes the stick. No game up to 1.21.8 knows shelves, so it goes on with the snowballs, and none may be thrown.
//
// From 1.17 to 1.20.6 a game says where the player is right before each use of an item by itself. For a rider that is where
// its own game seats them: until 1.20.1 at another height than today's, and always where the last tick left the mount.
const HAD = 16
const [TICKS, EVERY] = [26, 5]
// How far above the mount the rider is: `getPassengersRidingOffset` and the player's own -0.35 up to 1.20.1, and the points
// where the two are attached, as today, since 1.20.2.
const RIDES = [
  { what: 'horse', nbt: ',Tame:1b,equipment:{saddle:{id:"minecraft:saddle",count:1}}', seat: old => old ? 1.6 * 0.75 - 0.35 : 1.44375 - 0.6 },
  { what: 'oak_boat', nbt: '', water: true, seat: old => old ? -0.1 - 0.35 : 0.5625 / 3 - 0.6 }
]
const round = n => Math.round(n * 1000) / 1000

export default {
  name: 'rider-clicks',
  onRequest: true,
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    if (protocol < 107 || !client.press) return { skipped: 'no second hand, or a bot that has no buttons' }
    const mounts = new Mounts(ctx)
    const p = at(0, 0, 2)
    const seen = {}
    try {
      for (const { what, nbt, water, seat } of RIDES) {
        const selector = `@e[tag=rides_${what},limit=1]`
        await server.order(`clear ${ctx.username}`)
        await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
        if (water) await server.order(`fill ${p.x - 1} -61 ${p.z - 1} ${p.x + 1} -61 ${p.z + 24} minecraft:water`)
        await server.order(`summon minecraft:${what} ${p.x}.5 ${water ? -60.4 : -60} ${p.z}.5 {Silent:1b,Tags:["rides_${what}"]${nbt}}`)
        const id = await ctx.until(() => client.entityAt({ x: p.x + 0.5, y: -60, z: p.z + 0.5 }, 2), 3000)
        if (!id) { ctx.problem(`the ${what} never reached the client`); continue }
        await ctx.idle(water ? 1000 : 300)
        await client.useEntity(id)
        if (!await ctx.until(() => mounts.riding === id, 2000)) { ctx.problem(`a right click doesn't get the player on the ${what}`); continue }
        for (const moving of [false, true]) {
          for (const block of ['air', 'oak_shelf[facing=west]']) await server.order(`fill ${p.x + 2} -60 ${p.z - 1} ${p.x + 2} -60 ${p.z + 24} minecraft:${block}`)
          for (let i = 0; i < 5; i++) await ctx.give(36 + i, 'stick', 1)
          await server.order(`item replace entity ${ctx.username} weapon.offhand with minecraft:snowball ${HAD}`)
          await ctx.idle(300)
          const [rider, mount] = [await entityData(server, ctx.username, 'Pos'), await entityData(server, selector, 'Pos')]
          let done = 0
          let last = 0
          const clicks = (tick, now) => {
            if (tick % EVERY !== EVERY - 1 || done > 4) return
            client.bot.setQuickBarSlot(done++)
            const place = { x: now.x, y: now.y + seat(protocol < 764), z: now.z, yaw: 0, pitch: 0, onGround: false, flags: { onGround: false, hasHorizontalCollision: false } }
            const shelf = { x: p.x + 2, y: -60, z: Math.floor(now.z) + (moving ? 0 : done - 2) }
            last = now.velocity
            mounts.pressed(() => { for (const hand of [0, 1]) { client.press(hand, shelf, 4); client.press(hand, null, 1, { place }) } })
          }
          await mounts.drive(id, { forward: moving }, { ticks: TICKS, clicks })
          await ctx.idle(500)
          const thrown = HAD - await server.count('snowball')
          const put = 5 - await server.count('stick')
          const name = `${what} ${moving ? 'at full speed' : 'at rest'}`
          seen[name] = { put, thrown, speed: round(last), seat: round(seat(protocol < 764)), ...(!moving && { real: round(rider[1] - mount[1]) }), corrections: mounts.corrections.length }
          if (put !== 5) ctx.problem(`${name}: the shelves took ${put} of 5 sticks`)
          if (thrown) ctx.problem(`${name}: ${thrown} snowballs were thrown behind ${put} clicks a shelf took`)
        }
        await server.order(`ride ${ctx.username} dismount`)
        await server.ask(`tp ${selector} 8 -400 8`)
        await server.order(`fill ${p.x + 2} -60 ${p.z - 1} ${p.x + 2} -60 ${p.z + 24} minecraft:air`)
        if (water) await server.order(`fill ${p.x - 1} -61 ${p.z - 1} ${p.x + 1} -61 ${p.z + 24} minecraft:grass_block`)
      }
    } finally {
      mounts.stop()
      await server.order(`clear ${ctx.username}`)
      await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
      await server.ask('kill @e[type=!minecraft:player]')
    }
    return { seen }
  }
}
