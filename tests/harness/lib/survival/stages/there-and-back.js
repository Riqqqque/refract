// A player who goes far away and comes back finds the mobs that stood there. A game up to 1.13.2 keeps a mob in the piece of the
// world it stands in: one that arrives before its chunk waits for it, but a chunk that arrives once more takes the mob out
// of sight, and nobody can click it, until it walks into the next chunk.
import { HOME } from '../context.js'
import { listen, summon } from '../entities.js'

const FAR = 200
/** How long the player is away, in milliseconds. */
const AWAY = [50, 250, 600, 1500, 3000]
const [CX, CZ] = [HOME.x >> 4, (HOME.z + 2) >> 4]

/** What a packet does to the cow's chunk or the cow, or null. `cow` has its number, which is another once the server has put its chunk away. */
function what ({ name, data: p }, cow, unit) {
  const here = (x, z) => x === CX && z === CZ
  if (name === 'map_chunk_bulk') return p.meta.some(m => here(m.x, m.z)) ? 'chunk' : null
  if (name === 'map_chunk' && here(p.x, p.z)) return p.groundUp === false ? 'part' : p.groundUp && p.bitMap === 0 ? 'chunk gone' : 'chunk'
  if (name === 'unload_chunk' && here(p.chunkX, p.chunkZ)) return 'chunk gone'
  if (/^spawn_entity(?:_living)?$/.test(name) && Math.hypot(p.x / unit - HOME.x - 0.5, p.z / unit - HOME.z - 2.5) < 0.1) { cow.id = p.entityId; return 'cow' }
  return name === 'entity_destroy' && (p.entityIds ?? [p.entityId]).includes(cow.id) ? 'cow gone' : null
}

export default {
  name: 'there-and-back',
  timeoutMs: 60000,
  async run (ctx) {
    const { server } = ctx
    const latency = ctx.options.latency ?? 0
    const heard = listen(ctx.client)
    const rows = []
    try {
      const cow = await summon(ctx, heard, 'cow', { x: HOME.x + 0.5, z: HOME.z + 2.5 })
      for (const ms of AWAY) {
        const start = Date.now()
        const known = { id: cow.id }
        const all = () => { known.id = cow.id; return heard.since(start, /chunk|spawn_entity|entity_destroy/).map(p => what(p, known, ctx.protocol < 107 ? 32 : 1)).filter(Boolean) }
        await server.order(`tp ${ctx.username} ${HOME.x + FAR} ${HOME.y} ${HOME.z + FAR}`)
        await ctx.idle(ms)
        await server.order(`tp ${ctx.username} ${HOME.x + 0.5} ${HOME.y} ${HOME.z + 0.5} 0 0`)
        await ctx.until(() => all().includes('cow'), 4000 + latency)
        await ctx.idle(1500 + latency)
        const order = all()
        cow.id = known.id
        rows.push(`${ms} ms: ${order.join(', ')}`)
        if (order.includes('cow gone') && order.lastIndexOf('cow') < order.lastIndexOf('cow gone')) ctx.problem(`away for ${ms} ms: the cow never came back: ${order.join(', ')}`)
        let [there, seen] = [true, true]
        for (const e of order) {
          if (e === 'chunk') { if (there && seen) seen = 'lost'; there = true }
          if (e === 'chunk gone') there = false
          if (e === 'cow') seen = true
          if (e === 'cow gone') seen = false
        }
        if (seen === 'lost') ctx.problem(`away for ${ms} ms: its chunk came once more after the cow: ${order.join(', ')}`)
      }
    } finally { heard.stop(); await server.ask('tp @e[type=minecraft:cow] 8 -400 8') }
    return { summary: rows.join('; ') }
  }
}
