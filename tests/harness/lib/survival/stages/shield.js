// A shield in either hand. It stops a blow from the front while the button is down, and no longer, others see it
// raised, and an axe knocks it aside. 1.8 has neither shields nor a second hand: there the player blocks with the
// sword the shield is shown as, or with their own while a shield is in the other hand.
import { HOME } from '../context.js'
import { entityData, hit, listen, summon } from '../entities.js'
import { send, watcher } from '../player.js'
import { hold, uses } from './holding.js'

// What a zombie's blow of 4 takes on Easy, which the suite plays.
const [BLOW, TAKES] = [4, 3]

export default {
  name: 'shield',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const latency = ctx.options.latency ?? 0
    const me = client.selfId()
    const mine = listen(client)
    const eye = await watcher(ctx)
    const [x, z] = [HOME.x + 0.5, HOME.z + 0.5]
    const seen = {}
    const health = () => entityData(server, ctx.username, 'Health')
    const heal = () => server.ask(`effect give ${ctx.username} minecraft:instant_health 1 5 true`)
    const usesIt = () => uses(eye, me, protocol)
    try {
      /** Back where the player stood: a blow that hurts throws them back. */
      const home = () => server.order(`tp ${ctx.username} ${x} ${HOME.y} ${z} 0 0`)
      await home()
      await server.order(`tp RefractEye ${x} ${HOME.y} ${z + 2.5} 180 0`)
      await client.select(0)
      const zombie = await summon(ctx, mine, 'zombie', { x: x + 1.4, z: z + 2 })
      const blow = () => server.order(`damage ${ctx.username} ${BLOW} minecraft:mob_attack by ${zombie.selector}`)
      /** What a blow takes from the player: the server's word for it. */
      const takes = async () => {
        const before = await health()
        await blow()
        await ctx.idle(150 + latency)
        return before - await health()
      }
      /** One use of the other hand, as a client sends it that has nothing to do with the main one. */
      const other = () => protocol < 107 ? client.useItem() : send(client, 'use_item', { hand: client.bot ? 1 : 'off_hand', sequence: 0, rotation: { x: 0, y: 0 } })

      for (const [where, slot, item, press] of [['the main hand', 36, 'shield'], ['the other hand', 45, 'iron_sword', other]]) {
        await server.order(`clear ${ctx.username}`)
        if (slot === 45) await server.order(`item replace entity ${ctx.username} weapon.offhand with minecraft:shield`)
        await ctx.give(36, item)
        await ctx.idle(300)
        const start = Date.now()
        const [stopped, shown] = await hold(ctx, 700 + latency, { ...press && { press }, during: async () => [await takes(), usesIt()] })
        seen[where] = { stopped: TAKES - stopped }
        if (stopped !== 0) ctx.problem(`a raised shield in ${where} let ${stopped} of ${TAKES} damage through`, ctx.packets(/use_item|block_place|block_dig/, start))
        if (!shown) ctx.problem(`nobody sees the shield in ${where} raised`)
        // What a shield sounds like when it is hit. 1.8 has no such sound.
        if (protocol >= 107 && !mine.since(start, /sound/).length) ctx.problem(`a blow on the shield in ${where} makes no sound`)
        await ctx.idle(600)
        const after = await takes()
        if (after !== TAKES) ctx.problem(`with the button let go the shield in ${where} still stopped ${TAKES - after} of ${TAKES} damage`)
        await heal()
        await home()
        await ctx.idle(600)
      }

      // An axe puts a shield out of use for five seconds, which the client has to know.
      await server.order(`clear ${ctx.username}`)
      await ctx.give(36, 'shield')
      await server.order('item replace entity RefractEye weapon.mainhand with minecraft:iron_axe')
      await ctx.idle(1300)
      const start = Date.now()
      await hold(ctx, 700 + latency, { during: async () => { hit(eye.client, me); await ctx.idle(250 + latency) } })
      seen.axe = Boolean(mine.since(start, /^(set_)?cooldown$/).length)
      if (protocol >= 107 && !seen.axe) ctx.problem('an axe knocks the shield aside, and the client doesn\'t hear that it can\'t use it')
      await hold(ctx, 400, { during: async () => { seen.again = await takes() } })
      if (seen.again !== TAKES) ctx.problem(`a shield that an axe knocked aside stopped ${TAKES - seen.again} of ${TAKES} damage`)
      return seen
    } finally {
      mine.stop()
      await eye.quit()
      await server.ask('kill @e[type=!minecraft:player]')
      await heal()
      await server.ask(`clear ${ctx.username}`)
    }
  }
}
