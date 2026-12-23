// A player whom a plugin leaves out of another one's list of players. It needs the plugin in tests/harness/plugins/shown
// on the server, so it is played when asked for, with `--beside build/plugin/shown.calcite`.
import { HOME } from '../context.js'
import { listen } from '../entities.js'
import { watcher } from '../player.js'

const NAME = 'RefractEye'
const AWAY = { x: 400, y: -60, z: 400 }

export default {
  name: 'hidden',
  onRequest: true,
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client, protocol, username } = ctx
    const heard = listen(client)
    const type = command => client.bot ? client.bot.chat(`/${command}`) : client.send('chat_command', { command })

    /** What the client was told of `uuid` in its list, in order: whether they are in the list the player sees, or null where they are gone from it. */
    const told = uuid => heard.packets.flatMap(({ at, name, data }) => {
      if (name === 'player_remove') return data.players.includes(uuid) ? [{ at, listed: null }] : []
      if (name !== 'player_info') return []
      const row = data.data.find(r => (r.uuid ?? r.UUID) === uuid)
      if (!row) return []
      if (protocol < 761) return data.action === 'remove_player' || data.action === 4 ? [{ at, listed: null }] : data.action === 'add_player' || data.action === 0 ? [{ at, listed: true }] : []
      return row.listed === undefined ? [] : [{ at, listed: Boolean(row.listed) }]
    })
    const listed = uuid => told(uuid).at(-1)?.listed ?? false
    const spawned = uuid => heard.packets.filter(p => /^(named_entity_spawn|spawn_entity)$/.test(p.name) && (p.data.playerUUID ?? p.data.objectUUID) === uuid)
    const uuidOf = async name => {
      const [a, b, c, d] = (/\[I; (.*?)\]/.exec((await server.ask(`data get entity ${name} UUID`)).join())?.[1] ?? '').split(', ').map(n => (Number(n) >>> 0).toString(16).padStart(8, '0'))
      return `${a}-${b.slice(0, 4)}-${b.slice(4)}-${c.slice(0, 4)}-${c.slice(4)}${d}`
    }

    const eye = await watcher(ctx, NAME)
    try {
      const uuid = await uuidOf(NAME)
      const own = await uuidOf(username)
      if (!await ctx.until(() => listed(uuid) && spawned(uuid).length, 3000)) throw new Error(`${NAME} is not in the list of players`)
      const id = spawned(uuid).at(-1).data.entityId
      await client.lookAtPoint?.({ x: HOME.x + 0.5, y: HOME.y + 1.6, z: HOME.z + 5 })

      await type('see alone')
      if (!await ctx.until(() => !listed(uuid), 6000)) ctx.problem(`${NAME} is hidden from the list, and still in it`)
      if (!client.hasEntity(id)) ctx.problem(`${NAME} is hidden from the list, and gone from the world`)
      // A game before 1.19.3 needs to know the game mode of its own player, and reads it there.
      if (protocol < 761 && told(own).some(t => t.listed === null)) ctx.problem('the player is gone from their own list')

      // Away and back: before 1.19.3 they need an entry again to be seen, and it goes again.
      await server.order(`tp ${NAME} ${AWAY.x} ${AWAY.y} ${AWAY.z}`)
      if (!await ctx.until(() => !client.hasEntity(id), 4000)) ctx.problem(`${NAME} is far away, and the client still has them`)
      if (listed(uuid)) ctx.problem(`${NAME} is far away, and in the list`)
      const before = spawned(uuid).length
      await server.order(`tp ${NAME} ${HOME.x + 0.5} ${HOME.y} ${HOME.z + 5} 180 0`)
      if (!await ctx.until(() => spawned(uuid).length > before, 6000)) throw new Error(`${NAME} came back, and the client was not told`)
      const back = spawned(uuid).at(-1)
      if (protocol < 761) {
        const entry = told(uuid).filter(t => t.listed).at(-1)
        const first = p => heard.packets.findIndex(q => q.name === 'player_info' && q.at === p.at)
        if (!entry || first(entry) > heard.packets.indexOf(back)) ctx.problem(`${NAME} came back without an entry, so the game shows nobody`)
        if (!await ctx.until(() => !listed(uuid), 6000)) ctx.problem(`${NAME} came back, and stays in the list`)
        if (!client.hasEntity(back.data.entityId)) ctx.problem(`${NAME} came back, and is gone from the world`)
      } else if (listed(uuid)) ctx.problem(`${NAME} came back, and is in the list`)

      await type('see nothing')
      if (!await ctx.until(() => listed(uuid), 3000)) ctx.problem(`${NAME} is no longer hidden, and not in the list`)
    } finally {
      await eye.quit()
      heard.stop()
    }
  }
}
