// The lines a plugin adds to the player's list, as the client sorts them. It needs the plugin in tests/harness/plugins/shown
// on the server, so it is played when asked for, with `--beside build/plugin/shown.calcite`.
import { listen } from '../entities.js'

/** The words of a text in any version's form. */
const words = text => {
  if (typeof text === 'string') { try { return words(JSON.parse(text)) } catch { return text } }
  if (text?.type === 'compound' || text?.type === 'string') return words(text.value)
  if (text?.value !== undefined && text.text === undefined) return words(text.value)
  return text ? words(text.text ?? '') + (Array.isArray(text.extra) ? text.extra.map(words).join('') : '') : ''
}

export default {
  name: 'lines',
  onRequest: true,
  timeoutMs: 30000,
  async run (ctx) {
    const { client, protocol } = ctx
    const heard = listen(client)
    const type = command => client.bot ? client.bot.chat(`/${command}`) : client.send('chat_command', { command })

    /** What the client has of each line now, in the order its game puts them (`PlayerTabOverlay`; nobody has a team here). */
    const list = () => {
      const rows = new Map()
      for (const { name, data } of heard.packets) {
        if (name === 'player_remove') for (const uuid of data.players) rows.delete(uuid)
        if (name !== 'player_info') continue
        for (const row of data.data) {
          const uuid = row.uuid ?? row.UUID
          if (data.action === 'remove_player' || data.action === 4) { rows.delete(uuid); continue }
          const old = rows.get(uuid)
          const adds = row.player ?? (row.name === undefined ? undefined : row)
          // A game that has the entry already keeps its name.
          if (!old && !adds) continue
          const it = old ?? { name: adds.name, order: 0 }
          if (row.displayName) it.text = words(row.displayName)
          it.order = row.listPriority ?? it.order
          rows.set(uuid, it)
        }
      }
      return [...rows.values()].sort((a, b) => b.order - a.order || (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1))
    }
    const place = text => list().findIndex(row => row.text === text)
    const shows = async (first, second) => {
      if (!await ctx.until(() => place(first) >= 0 && place(second) >= 0, 3000)) throw new Error(`the list has ${JSON.stringify(list())}`)
      // From 1.21.4 on the schema has the bits of the place and of the hat the wrong way round, and what comes is the server's own.
      if (protocol >= 769) return
      const right = () => {
        const [a, b] = [list()[place(first)], list()[place(second)]]
        // Two of one name and place come in any order.
        return place(first) < place(second) && (a.order !== b.order || a.name !== b.name) && (protocol >= 768 || b.name < '!')
      }
      if (!await ctx.until(right, 2000)) ctx.problem(`"${first}" goes above "${second}", and both above the players: ${JSON.stringify(list())}`)
    }
    try {
      await type('see players')
      await shows('Coins: 12', 'Rank: Farmer')
      await type('see below')
      await shows('Rank: Farmer', 'Coins: 12')
      await type('see nothing')
      if (!await ctx.until(() => place('Coins: 12') < 0 && place('Rank: Farmer') < 0, 3000)) ctx.problem('the lines are taken away, and still in the list')
    } finally {
      heard.stop()
    }
  }
}
