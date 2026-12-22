import { at } from '../context.js'

/** Up to 1.15.2 a click goes through fire to the block under it; from 1.16 fire is hit itself. */
export const hitsFire = protocol => protocol >= 735

export default {
  name: 'fire',
  timeoutMs: 30000,
  async run (ctx) {
    const { server, client } = ctx
    const base = at(2, 0, 0)
    const fire = at(2, 1, 0)
    const own = hitsFire(ctx.protocol)
    // On netherrack and on soul sand a fire never burns out.
    for (const [ground, block] of [['netherrack', 'fire'], ['soul_sand', 'soul_fire']]) {
      await ctx.put(base, ground)
      await ctx.put(fire, block)
      if (!await server.hasBlock(fire, block)) throw new Error(`the server put the ${block} out by itself`)
      const start = Date.now()
      if (own) await client.dig(fire, { ms: 0 })
      else await client.punch(base, 1)
      if (!await ctx.until(() => server.hasBlock(fire, 'air'), 1500)) ctx.problem(`the ${block} still burns on the server`, ctx.packets(/block_dig|block_change|acknowledge/, start))
      if (!await server.hasBlock(base, ground)) ctx.problem(`the punch broke the block under the ${block}`)
    }
    return { hit: own ? 'the fire block' : 'the top face of the block under the fire' }
  }
}
