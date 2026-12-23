// A player goes far away and comes back, and finds the mobs that stood at both places. The server sends a mob as soon as its chunk
// is due. A game up to 1.13.2 has to have the chunk first: it can lose sight of a mob that comes before it, for good
// (`engine/early.calx`). It also loses one whose chunk comes once more without going away. And another player goes away and
// comes back, of whom the server can say that they are far away and, right after that, here.
import { HOME } from '../context.js'
import { listen, summon } from '../entities.js'
import { watcher } from '../player.js'

const FAR = { x: HOME.x + 400, z: HOME.z + 400 }
/** How long the player is away, in milliseconds. */
const AWAY = [50, 250, 600, 1500]
/** Where the mobs stand from the player's place, each in a chunk of its own. The far ones are sent last. */
const BESIDE = [[0, 2], [0, 18], [-34, 2], [34, 34], [-34, -34], [2, -50]]
const OWN_CHUNK = 404
const chunkOf = (x, z) => `${Math.floor(x / 16)} ${Math.floor(z / 16)}`

/** Follows the chunks and mobs of a client: which it has, and what came in the wrong order. */
export function follow (protocol) {
  const unit = protocol < 107 ? 32 : 1
  const [chunks, mobs] = [new Set(), new Map()]
  const out = { chunks, mobs, spawned: 0, early: [], again: 0 }
  out.see = ({ name, data: p }) => {
    if (/^(login|respawn)$/.test(name)) { chunks.clear(); mobs.clear() } else if (name === 'unload_chunk') chunks.delete(`${p.chunkX} ${p.chunkZ}`)
    else if (name === 'map_chunk' && p.groundUp && p.bitMap === 0 && protocol < 107) chunks.delete(`${p.x} ${p.z}`)
    else if (name === 'map_chunk' && p.groundUp !== false) {
      const at = `${p.x} ${p.z}`
      if (chunks.has(at) && [...mobs.values()].some(m => m.chunk === at)) out.again++
      chunks.add(at)
    } else if (name === 'entity_destroy') for (const id of p.entityIds ?? [p.entityId]) mobs.delete(id)
    else if (/^(spawn_entity|spawn_entity_living|named_entity_spawn)$/.test(name)) {
      const [x, z] = [p.x / unit, p.z / unit]
      const chunk = chunkOf(x, z)
      out.spawned++
      if (!chunks.has(chunk)) out.early.push(`${p.entityId} at ${x.toFixed(1)} ${z.toFixed(1)}`)
      mobs.set(p.entityId, { x, z, chunk })
    }
  }
  return out
}

export default {
  name: 'there-and-back',
  timeoutMs: 90000,
  async run (ctx) {
    const { server } = ctx
    const latency = ctx.options.latency ?? 0
    const heard = listen(ctx.client)
    const rows = []
    const go = ({ x, z }) => server.order(`tp ${ctx.username} ${x + 0.5} ${HOME.y} ${z + 0.5} 0 0`)
    const places = ({ x, z }) => BESIDE.map(([dx, dz]) => ({ x: x + dx + 0.5, z: z + dz + 0.5 }))
    const old = ctx.protocol <= OWN_CHUNK
    // The server keeps both places, so it knows of the mobs there at once.
    const kept = how => Promise.all([HOME, FAR].map(({ x, z }) => server.ask(`forceload ${how} ${x - 50} ${z - 66} ${x + 50} ${z + 50}`)))
    try {
      await kept('add')
      for (const at of places(HOME)) await summon(ctx, heard, 'cow', at)
      heard.packets.length = 0
      const world = follow(ctx.protocol)
      // Whether the client has a mob at each of the three places around `at`.
      const all = at => { for (const p of heard.packets.splice(0)) world.see(p); return places(at).every(p => [...world.mobs.values()].some(m => Math.hypot(m.x - p.x, m.z - p.z) < 0.1)) }
      await go(FAR)
      await ctx.idle(1000 + latency)
      for (const at of places(FAR)) await server.order(`summon minecraft:cow ${at.x} -60 ${at.z} {NoAI:1b,Silent:1b,PersistenceRequired:1b,DeathLootTable:"minecraft:empty"}`)
      if (!await ctx.until(() => all(FAR), 3000 + latency)) ctx.problem('the cows summoned far away never came')
      await go(HOME)
      if (!await ctx.until(() => all(HOME), 4000 + latency)) ctx.problem('the cows at home never came back')
      for (const ms of AWAY) {
        const before = { spawned: world.spawned, early: world.early.length }
        await go(FAR)
        await ctx.idle(ms)
        if (ms >= 1500 && !await ctx.until(() => all(FAR), 3000 + latency)) ctx.problem(`far away for ${ms} ms: a cow there never came`)
        await go(HOME)
        await ctx.until(() => all(HOME), 4000 + latency)
        await ctx.idle(500 + latency)
        if (!all(HOME)) ctx.problem(`away for ${ms} ms: a cow at home never came back`)
        rows.push(`away for ${ms} ms: ${world.early.length - before.early} of ${world.spawned - before.spawned} mobs before their chunk`)
      }
      const eye = await watcher(ctx)
      try {
        const id = eye.client.selfId()
        for (const ms of AWAY) {
          await server.order(`tp RefractEye ${FAR.x} ${HOME.y} ${FAR.z}`)
          await ctx.idle(ms)
          await server.order(`tp RefractEye ${HOME.x + 0.5} ${HOME.y} ${HOME.z + 5.5} 180 0`)
          await ctx.idle(300 + latency)
          if (!await ctx.until(() => ctx.client.hasEntity(id), 3000)) ctx.problem(`another player was away for ${ms} ms and never came back`)
        }
      } finally {
        await eye.quit()
      }
      if (old && world.early.length) ctx.problem(`${world.early.length} of ${world.spawned} mobs came before their chunk: ${world.early.slice(0, 4).join(', ')}`)
      if (old && world.again) ctx.problem(`a chunk with a mob in it came again ${world.again} times`)
    } finally {
      heard.stop()
      await go(HOME)
      await kept('remove')
      await server.ask('tp @e[type=minecraft:cow] 8 -400 8')
    }
    return { summary: rows.join('; ') }
  }
}
