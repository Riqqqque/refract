// The newer blocks a resource pack gives their own look (docs/BLOCK_LOOKS.md). To the game each is a
// state of another block, so what it does with them has to come out right on the server all the same.
import fs from 'node:fs'
import path from 'node:path'
import { shownOn, stateText } from '../../../../../tools/textures/shown.js'
import { below } from '../../../../../tools/textures/mappings.js'
import { loadVersion } from '../../versions.js'
import { at, spot } from '../context.js'

const NEWEST = 779
// Where the client looks at all of them at once: far enough that it gets them in chunks. It is nine chunks wide and starts where a chunk does, because the
// client has only four chunks to each side and one more straight ahead.
const FIELD = { x: 208, y: -60, z: 208, wide: 72 }
const HERE = at(2, 0, 0)
const TOOLS = [['pickaxe', 'iron_pickaxe'], ['axe', 'iron_axe'], ['shovel', 'iron_shovel'], ['hoe', 'iron_hoe']]
const PATIENCE = 4000
/** Nobody waits for a harder one. A trial spawner and a vault take a hand 75 seconds. */
const HARDEST = 30

/** Doors are all alike here, and so are slabs. */
const family = carrier => /_(door|trapdoor|slab|stairs|sapling|fence_gate|leaves|plate)$/.exec(carrier)?.[1] ?? carrier.replace(/^waxed_/, '')
const name = state => stateText(state).replace(/\[.*$/, '')

const readable = (client, pos) => {
  const block = client.block(pos)
  return block ? `${block.name} (state ${block.state})` : 'nothing'
}

// The first of `pairs` whose block stays when one is put beside it.
async function firstKept (server, pairs) {
  const beside = { ...HERE, z: HERE.z + 1 }
  for (const pair of pairs) {
    await server.order(`setblock ${spot(HERE)} minecraft:${stateText(pair[0])} strict`)
    await server.order(`setblock ${spot(beside)} minecraft:cobblestone`)
    const stays = await server.hasBlock(HERE, stateText(pair[0]))
    for (const pos of [beside, HERE]) await server.setBlock(pos, 'air')
    if (stays) return pair
  }
}

export default {
  name: 'block-looks',
  timeoutMs: 280000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const { looks, real } = shownOn(protocol)
    if (!ctx.options.packs || !looks.length) return 'skipped'
    // 26.4's states in the client's own numbers.
    const own = below(protocol)
    const shows = (pos, id) => client.block(pos)?.state === own[id]

    // Every state, as the server sends a chunk. The real states that lend theirs are there as well. Each stands in glass,
    // so no water runs from one to the next.
    const { x: x0, y, z: z0, wide } = FIELD
    const all = [...looks, ...real].map(([state, shown], i) => ({ state, shown, pos: { x: x0 + 1 + 2 * (i % wide), y, z: z0 + 1 + 2 * Math.floor(i / wide) } }))
    const [far, last] = [x0 + 2 * wide, all.at(-1).pos.z + 1]
    await server.order(`forceload add ${x0} ${z0} ${far} ${last}`)
    await ctx.idle(1500)
    await server.order(`fill ${x0} ${y - 1} ${z0} ${far} ${y} ${last} minecraft:glass strict`)
    for (const { state, pos } of all) server.backend.command(`setblock ${spot(pos)} minecraft:${stateText(state)} strict`)
    await server.order(`tp ${ctx.username} ${x0 + wide}.5 ${y + 1} ${z0 + 2 * Math.floor((last - z0) / 4)}.5`)
    await ctx.until(() => all.every(({ pos }) => client.block(pos) && !client.block(pos).air), 20000)
    let wrong = []
    let changed = 0
    for (const one of all) {
      if (shows(one.pos, one.shown)) continue
      // Some don't stay as they are put: a creaking heart without its logs falls asleep.
      if (await server.hasBlock(one.pos, stateText(one.state))) wrong.push(one)
      else changed++
      if (wrong.length + changed > 200) break
    }
    // A sculk sensor hears the others being put down, and may be quiet again before the server was asked.
    if (wrong.length) {
      await ctx.idle(2000)
      const still = wrong.filter(({ pos, shown }) => !shows(pos, shown))
      changed += wrong.length - still.length
      wrong = still
    }
    for (const { state, shown, pos } of wrong.slice(0, 12)) ctx.problem(`${stateText(state)} in a chunk shows as ${readable(client, pos)}, not ${stateText(shown)}`)
    if (wrong.length > 12) ctx.problem(`and ${wrong.length - 12} more in chunks`)
    await server.order(`fill ${x0} ${y} ${z0} ${far} ${y} ${last} minecraft:air strict`)
    await server.order(`forceload remove ${x0} ${z0} ${far} ${last}`)
    await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
    await ctx.until(() => client.block(at(0, -1, 0))?.name === 'grass_block', 10000)
    await ctx.idle(500)

    // One block for each kind of state they borrow, the one that digs fastest: placed by the player where
    // it can be, and dug for as long as the client thinks it takes.
    const facts = new Map(JSON.parse(fs.readFileSync(path.join(loadVersion(NEWEST, { prefer: 'supplement' }).dataDir, 'blocks.json'))).map(b => [b.name, b]))
    const kinds = new Map()
    for (const [state, shown] of looks) {
      const { hardness } = facts.get(name(state))
      if (!(hardness >= 0 && hardness <= HARDEST) || /waterlogged=true/.test(stateText(state))) continue
      const known = kinds.get(family(name(shown)))
      if (!known || hardness < facts.get(name(known.state)).hardness) kinds.set(family(name(shown)), { state, carrier: name(shown) })
    }
    const rows = []
    let tool
    for (const { state, carrier } of kinds.values()) {
      const block = name(state)
      const { material, harvestTools } = facts.get(block)
      const wanted = TOOLS.find(([kind]) => material?.includes(`mineable/${kind}`))?.[1] ?? (harvestTools ? 'iron_pickaxe' : null)
      await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
      const row = { block, carrier, tool: wanted ?? 'hand' }
      rows.push(row)
      const item = await ctx.server.ask(`item replace entity ${ctx.username} hotbar.1 with minecraft:${block} 3`)
      if (!item.some(l => /Unknown item|Expected/i.test(l))) {
        await client.select(1)
        await client.place({ ...HERE, y: HERE.y - 1 }, 1)
        row.placed = !!await ctx.until(() => server.hasBlock(HERE, block), 1500)
        if (row.placed) {
          await ctx.idle(300)
          row.shown = client.block(HERE)?.name
          if (row.shown !== carrier && !looks.some(([s, shown]) => name(s) === block && name(shown) === row.shown)) ctx.problem(`${block}, placed, shows as ${row.shown}`)
        }
      }
      if (!row.placed) {
        await server.order(`setblock ${spot(HERE)} minecraft:${stateText(state)} strict`)
        await ctx.until(() => !client.block(HERE)?.air)
      }
      if (tool !== wanted) { if (wanted) await ctx.give(36, wanted); tool = wanted }
      await client.select(wanted ? 0 : 8)
      // Digging takes five times as long in the air.
      await ctx.until(() => client.bot?.entity.onGround ?? true, 2000)
      const start = Date.now()
      row.clientMs = client.digMs(HERE)
      await client.dig(HERE, { ms: row.clientMs })
      const gone = await ctx.until(() => server.hasBlock(HERE, 'air'), PATIENCE)
      row.ms = gone ? Date.now() - start : null
      const how = `${block} as ${carrier} (${row.tool}, ${row.clientMs} ms)`
      if (!gone) {
        const { x, y, z } = client.position()
        ctx.problem(`${how}: the server still has it, the client shows ${client.block(HERE)?.name}, and the player is at ${[x, y, z].map(n => n.toFixed(2)).join(' ')}`, ctx.packets(/block_dig|block_change|acknowledge|held_item|position$/, start, 24))
      }
      else if (!await ctx.until(() => client.block(HERE)?.air, 1500)) ctx.problem(`${how}: broken on the server, the client shows ${client.block(HERE)?.name}`)
      for (const dy of [0, 1]) await server.setBlock({ ...HERE, y: HERE.y + dy }, 'air')
      // What it dropped, and the silverfish that was in an infested one: it pushes the bot around.
      await server.ask('kill @e[type=!minecraft:player]')
      // It stands there for a second more, and nothing can be placed where it is.
      if (block.startsWith('infested_')) await ctx.idle(1200)
    }

    // From 1.13 to 1.18.2 the game changes some of them by itself when the player builds beside them. Here
    // the bot spoils its copy the way the game does, and the server's block has to come back.
    const told = []
    if (protocol >= 393 && protocol < 759) {
      // A note block that plays the harp keeps its state whatever is below, so the look of one is never spoiled.
      for (const [kind, spoils] of [['note_block', /instrument=(?!harp)/], ['tripwire', /./]]) {
        const pairs = new Map()
        for (const pair of looks) if (name(pair[1]) === kind && spoils.test(stateText(pair[1])) && !pairs.has(name(pair[0]))) pairs.set(name(pair[0]), pair)
        // Some hang from a block that isn't here, and are gone on the server too once one is put beside them.
        const pair = await firstKept(server, [...pairs.values()])
        if (!pair) continue
        const beside = { ...HERE, z: HERE.z + 1 }
        await server.order(`setblock ${spot(HERE)} minecraft:${stateText(pair[0])} strict`)
        await ctx.until(() => shows(HERE, pair[1]))
        await ctx.give(36, 'cobblestone', 8)
        await client.select(0)
        const before = shows(HERE, pair[1])
        await client.place({ ...beside, y: beside.y - 1 }, 1)
        client.bot._updateBlockState(client.toClient(HERE), 1)
        const back = await ctx.until(() => shows(HERE, pair[1]), 2000)
        told.push({ block: name(pair[0]), kind, before, back: !!back })
        if (!before || !back) ctx.problem(`${stateText(pair[0])} beside a placed block shows as ${readable(client, HERE)} on the client`)
        for (const pos of [beside, HERE]) await server.setBlock(pos, 'air')
      }
    }
    const notPlaced = rows.filter(r => !r.placed).map(r => r.block)
    return {
      states: looks.length, real: real.length, rows, told,
      summary: `${looks.length} states with a look and ${real.length} that lend one in chunks, ${wrong.length} wrong, ${changed} changed by the server; ${rows.length} dug (${rows.map(r => `${r.block} as ${r.carrier} ${r.clientMs}/${r.ms}`).join(', ')}); placed all but ${notPlaced.join(', ') || 'none'}; told again: ${told.map(t => `${t.block} ${t.back}`).join(', ') || 'not needed'}`
    }
  }
}
