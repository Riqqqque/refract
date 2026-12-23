// The game modes and what each lets the player do: the client knows its mode and its abilities, flies
// where the server lets it, goes through walls as a spectator, and is back on the ground in survival.
import { HOME, at, spot } from '../context.js'
import { Mirror, agree, flags, line, send, through } from '../player.js'

const MODES = ['survival', 'creative', 'adventure', 'spectator']

export default {
  name: 'modes',
  timeoutMs: 90000,
  async run (ctx) {
    const { server, client, username: me } = ctx
    const mine = new Mirror(client)
    const rows = []
    const place = async () => { const [x, y, z] = await server.data('Pos'); return { x, y, z } }

    const enter = async mode => {
      await server.order(`gamemode ${mode} ${me}`)
      rows.push(await agree(ctx, mode, async () => {
        const a = await server.data('abilities')
        const bits = (a.invulnerable ? 1 : 0) | (a.flying ? 2 : 0) | (a.mayfly ? 4 : 0) | (a.instabuild ? 8 : 0)
        return {
          mode: [MODES[await server.data('playerGameType')], MODES[mine.mode]],
          'mode in the player list': [mode, MODES[mine.listed]],
          abilities: [bits, mine.abilities?.flags],
          'flying speed': [a.flySpeed, mine.abilities?.fly]
        }
      }))
    }
    const fly = on => send(client, 'abilities', { flags: (mine.abilities.flags & ~2) | (on ? 2 : 0), flyingSpeed: mine.abilities.fly, walkingSpeed: mine.abilities.walk })
    /** Along `steps`, each `[step, ticks]`, and back to a stop: the server must be there too, and never have said no. */
    const go = async (what, steps) => {
      const before = mine.placed
      const mark = server.mark()
      let from = client.position()
      for (const [step, n] of steps) { const path = line(from, step, n); await through(ctx, path); from = path.at(-1) }
      await ctx.idle(300)
      const now = await place()
      const off = Math.hypot(now.x - from.x, now.y - from.y, now.z - from.z)
      const undone = mine.placed - before
      const refused = server.since(mark, /moved too quickly|moved wrongly/).length
      rows.push({ when: what, off: Number(off.toFixed(3)), undone, refused })
      if (off > 0.1 || undone || refused) ctx.problem(`${what}: the server has the player ${off.toFixed(2)} blocks away, put it back ${undone} times and refused ${refused} moves`)
    }

    try {
      await enter('creative')
      fly(true)
      if (!await ctx.until(async () => (await flags(server, ['is_flying'])).length)) ctx.problem('creative: the server does not hear that the player flies')
      await go('flying in creative', [[{ x: 0, y: 0.3, z: 0 }, 12], [{ x: 0, y: 0, z: 0 }, 30], [{ x: 0, y: 0, z: 0.5 }, 10], [{ x: 0, y: -0.3, z: 0 }, 12]])
      fly(false)
      if (!await ctx.until(async () => !(await flags(server, ['is_flying'])).length)) ctx.problem('creative: the server does not hear that the player lands')

      await server.order(`tp ${me} ${HOME.x}.5 ${HOME.y} ${HOME.z}.5 0 0`)
      await ctx.idle(300)
      await server.order(`fill ${spot(at(-1, 0, 2))} ${spot(at(1, 2, 2))} minecraft:stone`)
      await enter('spectator')
      await go('a spectator through a wall', [[{ x: 0, y: 0.05, z: 0 }, 10], [{ x: 0, y: 0, z: 0.4 }, 10], [{ x: 0, y: 0, z: -0.4 }, 10], [{ x: 0, y: -0.05, z: 0 }, 10]])
      await server.order(`fill ${spot(at(-1, 0, 2))} ${spot(at(1, 2, 2))} minecraft:air`)
      await server.order(`tp ${me} ${HOME.x}.5 ${HOME.y} ${HOME.z}.5 0 0`)

      await enter('adventure')
      await enter('survival')
      const p = client.position()
      await client.walkTo(p.x + 2, p.z)
      await ctx.idle(300)
      if ((await place()).x - p.x < 1.4) ctx.problem('survival: the server does not follow the client any more')
    } finally {
      mine.stop()
      await server.ask(`gamemode survival ${me}`)
    }
    return { rows }
  }
}
