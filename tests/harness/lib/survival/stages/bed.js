// A night in a bed: the client lies down when the server lets it, gets up in the morning and with the
// button, and the player stands where the server has it afterwards.
import { HOME, at, spot } from '../context.js'
import { Mirror, action } from '../player.js'

export default {
  name: 'bed',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const mine = new Mirror(client)
    const rows = []
    const foot = at(0, 0, 2)
    const asleep = async () => (await server.data('sleeping_pos')) !== null
    // Up to 1.13.2 a packet puts the player to bed and an animation gets it up; later both are in the
    // metadata, where the pose is.
    const lies = () => protocol <= 404 ? mine.inBed : mine.data.get(6) === 2
    const lieDown = async when => {
      await client.place(foot, 1)
      if (!await ctx.until(asleep, 3000)) { ctx.problem(`${when}: a click on the bed at night and the server doesn't let the player sleep`); return false }
      if (!await ctx.until(lies, 2000)) ctx.problem(`${when}: the client is not told that the player sleeps`)
      return true
    }
    const getUp = async (when, ms) => {
      if (!await ctx.until(async () => !await asleep(), ms)) { ctx.problem(`${when}: the player still sleeps`); return }
      if (!await ctx.until(() => !lies(), 2000)) ctx.problem(`${when}: the client is not told that the player got up`)
      await ctx.idle(500)
      const mark = server.mark()
      const p = client.position()
      const [x, , z] = await server.data('Pos')
      if (Math.hypot(x - p.x, z - p.z) > 0.2) ctx.problem(`${when}: the client is at ${p.x.toFixed(1)} ${p.z.toFixed(1)} and the server has it at ${x.toFixed(1)} ${z.toFixed(1)}`)
      await client.walkTo(p.x, p.z - 2)
      await ctx.idle(300)
      const moved = Math.abs((await server.data('Pos'))[2] - z)
      const refused = server.since(mark, /moved too quickly|moved wrongly/).length
      rows.push({ when, moved: Number(moved.toFixed(2)), refused })
      if (moved < 1 || refused) ctx.problem(`${when}: the client walked 2 blocks, the server moved it ${moved.toFixed(2)} and refused ${refused} moves`)
      await server.order(`tp ${ctx.username} ${HOME.x}.5 ${HOME.y} ${HOME.z}.5 0 0`)
      await ctx.idle(300)
    }
    try {
      await server.order('time set midnight')
      await server.setBlock(foot, 'red_bed[facing=south,part=foot]')
      await server.setBlock(at(0, 0, 3), 'red_bed[facing=south,part=head]')
      ctx.touch(foot, 'red_bed')
      ctx.touch(at(0, 0, 3), 'red_bed')
      // mineflayer clicks on a block only with something in its hand.
      await ctx.give(36, 'stick')
      if (await lieDown('with the button')) {
        await ctx.idle(500)
        action(client, 'stop_sleeping')
        await getUp('with the button', 2000)
      }
      if (await lieDown('until the morning')) await getUp('until the morning', 9000)
      await ctx.compare()
    } finally {
      mine.stop()
      action(client, 'stop_sleeping')
      await server.ask('time set noon')
      await server.ask(`spawnpoint ${ctx.username} ${spot(HOME)}`)
    }
    return { rows }
  }
}
