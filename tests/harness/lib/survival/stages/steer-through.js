// Riding and rowing through small blocks an older client has nothing for, as `walk-through` does on foot. From 1.9 on the game
// moves what the player steers. On the server a horse steps over the low ones and goes around those that hang, and a boat goes
// around all of them. The server never puts them back, and has them where the client does once they are through.
import { at } from '../context.js'
import { entityData } from '../entities.js'
import { Mounts, STICKS } from '../mount.js'
import { ride } from '../player.js'

const SADDLE = 'equipment:{saddle:{id:"minecraft:saddle",count:1}}'
/** The first protocol that has the block itself. */
const SINCE = { lantern: 477, bamboo: 477, candle: 755, amethyst_cluster: 755 }
const LOW = [['lantern', 0, 0, 7]]
const HANGS = [['stone', 0, 2, 7], ['lantern[hanging=true]', 0, 1, 7]]
/**
 * What is steered, what is in the way and where, from the place it starts at, two blocks ahead of the player. Then how often the server
 * may put it back: once where there is no room on top of the block, which Refract can't know before.
 */
const WAYS = [
  ['horse', 'a lantern', LOW], ['horse', 'four candles', [['candle[candles=4]', 0, 0, 7]]], ['horse', 'bamboo', [['bamboo', 0, 0, 7], ['bamboo', 0, 1, 7]]],
  ['horse', 'a lantern that hangs', HANGS], ['horse', 'three in a row', [['lantern', 0, 0, 6], ['amethyst_cluster', 1, 0, 7], ['candle', 0, 0, 8]]],
  ['camel', 'a lantern', LOW], ['pig', 'a lantern', LOW], ['pig', 'amethyst that hangs', [['stone', 0, 1, 5], ['amethyst_cluster[facing=down]', 0, 0, 5]], 1],
  ['oak_boat', 'a lantern over the water', [['stone', 0, 1, 7], ['lantern[hanging=true]', 0, 0, 7]]], ['oak_boat', 'amethyst over the water', [['stone', 0, 1, 7], ['amethyst_cluster[facing=down]', 0, 0, 7]]]
]

/**
 * How often something was put back. A server that fell behind reads several moves at once, and answers each of them before the client
 * hears of the first: what comes within two of its ticks is one time.
 */
export function times (corrections) {
  let n = 0
  let first = -Infinity
  for (const { at } of corrections) if (at - first > 100) { n++; first = at }
  return n
}

export default {
  name: 'steer-through',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client } = ctx
    if (ctx.protocol < 107) return { skipped: 'the server moves what a 1.8 player rides' }
    const lacks = blocks => blocks.every(([b]) => !(ctx.protocol >= SINCE[/^\w+/.exec(b)[0]]))
    const ways = WAYS.filter(([, , blocks]) => lacks(blocks))
    if (!ways.length) return { skipped: 'the bot rides through every block, and this game has all of these' }
    const mounts = new Mounts(ctx)
    const p = at(0, 0, 2)
    const rows = []
    try {
      for (const [n, [kind, what, blocks, most = 0]] of ways.entries()) {
        const name = `the ${kind} through ${what}`
        const boat = kind === 'oak_boat'
        const y = boat ? -60.4 : -60
        const selector = `@e[tag=steer_${n},limit=1]`
        const where = async () => { const [x, y, z] = await entityData(server, selector, 'Pos'); return { x, y, z } }
        await server.order(`clear ${ctx.username}`)
        await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
        if (boat) await server.order(`fill ${p.x - 3} -61 ${p.z - 1} ${p.x + 3} -61 ${p.z + 24} minecraft:water`)
        const stick = STICKS[kind]?.stick ?? null
        if (stick) await ctx.give(36, stick)
        await client.select(0)
        for (const [block, x, y, z] of blocks) await ctx.put({ x: p.x + x, y: p.y + y, z: p.z + z }, block)
        await server.order(`summon minecraft:${kind} ${p.x}.5 ${y} ${p.z}.5 {Silent:1b,Tags:["steer_${n}"]${boat ? '' : `,Tame:1b,${SADDLE}`}}`)
        const id = await ctx.until(() => client.entityAt({ x: p.x + 0.5, y, z: p.z + 0.5 }, 2), 3000)
        await ctx.idle(boat ? 1000 : 300)
        await client.useEntity(id)
        if (!await ctx.until(() => mounts.riding === id, 2000)) { ctx.problem(`${name}: a right click doesn't get the player on it`); continue }
        await ctx.idle(200)
        if (!mounts.steers(id, stick).yes) ctx.problem(`${name}: ${mounts.steers(id, stick).why}`)
        const mine = await mounts.drive(id, { forward: true }, { ticks: kind === 'pig' ? 90 : 50, rest: 30, held: stick })
        await ctx.idle(300)
        const to = await where()
        const apart = Math.max(Math.abs(to.x - mine.x), Math.abs(to.y - mine.y), Math.abs(to.z - mine.z))
        rows.push(`${name} ${Math.round((to.z - p.z) * 100) / 100}`)
        if (mine.z < p.z + 9.5) ctx.problem(`${name}: it only got ${(mine.z - p.z).toFixed(2)} blocks far, which proves nothing`)
        const back = times(mounts.corrections)
        if (back > most) ctx.problem(`${name}: the server put it back ${back} times`)
        if (apart > 0.1) ctx.problem(`${name}: it is at ${[mine.x, mine.y, mine.z].map(v => v.toFixed(2)).join(' ')}, and the server has it at ${[to.x, to.y, to.z].map(v => v.toFixed(2)).join(' ')}`)
        await ride(ctx, { shift: true }, () => mounts.riding === null, 2000)
        await ride(ctx, {}, () => true, 100)
        await server.order(`ride ${ctx.username} dismount`)
        await server.ask(`tp ${selector} 8 -400 8`)
        for (const [, x, y, z] of blocks.toReversed()) await server.setBlock({ x: p.x + x, y: p.y + y, z: p.z + z }, 'air')
        if (boat) await server.order(`fill ${p.x - 3} -61 ${p.z - 1} ${p.x + 3} -61 ${p.z + 24} minecraft:grass_block`)
      }
    } finally { mounts.stop() }
    await server.order(`clear ${ctx.username}`)
    await server.ask('kill @e[type=minecraft:item]')
    await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
    await ctx.idle(500)
    return { summary: rows.join(', ') }
  }
}
