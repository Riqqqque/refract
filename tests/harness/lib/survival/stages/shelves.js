// Blocks that take items without a window: a chiselled bookshelf, a decorated pot and a shelf. A click
// puts in or takes out, and the spot on the face says where. An older client shows a block there that does
// nothing when clicked. It then goes on as its own game does and uses the held item as well, in the
// same tick, and after that the off hand's.
import { at, describe } from '../context.js'
import { listen } from '../entities.js'
import { serverStack } from '../server.js'
import { seats } from './riders.js'

const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1).map(([k, x]) => [k, sorted(x)])) : v
/** A server stack without its count, as a key. A written book somebody has opened is `resolved`. */
const whole = s => `${s.name} ${JSON.stringify(sorted(s.components), (k, v) => k === 'resolved' ? undefined : typeof v === 'bigint' ? String(v) : v)}`

/** A point on a north face in one of `rows` rows of three, seen from the left, as the server counts them. */
export const spotOn = (n, rows) => ({ x: 1 - (n % 3 + 0.5) / 3, y: 1 - (Math.floor(n / 3) + 0.5) / rows, z: 0 })
const NORTH = 2

const BOOKS = [
  ['book', 3], ['writable_book[writable_book_content={pages:["A draft"]}]', 1], ['enchanted_book[stored_enchantments={mending:1}]', 1],
  ['written_book[written_book_content={title:"Diary",author:"Someone",pages:["The first page"]}]', 2], ['book[custom_name="Log"]', 1], ['enchanted_book[stored_enchantments={looting:3}]', 1]
]
/** What goes in a pot. `block`: the client places it as far as it knows, so it doesn't use it too. */
const POT = [['cobblestone', 5, { block: true }], ['ender_pearl', 16], ['snowball', 16], ['experience_bottle', 5], ['bread', 5], ['diamond', 5]]
const SHELF = [['diamond_sword[enchantments={sharpness:5},custom_name="Bane",damage=12]', 1], ['ender_pearl', 16], ['stone', 32, { block: true }], ['snowball', 8], ['egg', 16], ['splash_potion[potion_contents={potion:"minecraft:healing"}]', 1]]

export default {
  name: 'shelves',
  timeoutMs: 240000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const heard = listen(client)
    const began = Date.now()
    const seen = {}
    let pos, inside

    const owned = async () => {
      const total = {}
      for (const s of [...await server.inventory(), ...await inside(), ...await server.drops()]) if (s) total[whole(s)] = (total[whole(s)] ?? 0) + s.count
      return total
    }
    const same = (what, before, after) => {
      for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (before[k] !== after[k]) ctx.problem(`${what}: there were ${before[k] ?? 0} of ${k}, and are ${after[k] ?? 0}`)
      }
    }
    const start = async (block, since) => {
      await server.order(`clear ${ctx.username}`)
      await server.ask('kill @e[type=minecraft:item]')
      const shown = await ctx.put(pos, block)
      seen[block.replace(/\[.*/, '')] = shown?.name
      return protocol >= since
    }
    /** A right click as the client's own game does it. */
    const click = async (what, knows, face, point, block = false) => {
      const before = await owned()
      const held = client.slots()[36 + client.held()]
      await client.use(pos, face, point)
      if (!knows && held && !block) {
        client.useItem()
        // It eats for as long as the button is down.
        if (/bread$/.test(ctx.shownRaw(held))) { await ctx.idle(80); client.letGo() }
      }
      await ctx.idle(300)
      same(what, before, await owned())
      await ctx.compare(300)
    }
    /**
     * A game that has no shelves is shown what lies on one: an item on display for each thing, in its place. The things the client sees
     * there, by place.
     */
    const shows = protocol < 773
    const lying = () => {
      if (protocol < 762) return new Map(hovering().map((_id, n) => [n, 'something']))
      const [on, item, moved] = [new Map(), protocol < 764 ? 22 : 23, protocol < 764 ? 10 : 11]
      for (const { name, data } of heard.since(began, /^(?:spawn_entity|entity_metadata|entity_destroy)$/)) {
        if (name === 'spawn_entity' && Math.hypot(data.x - pos.x - 0.5, data.y - pos.y, data.z - pos.z - 0.5) < 0.01) on.set(data.entityId, {})
        for (const id of name === 'entity_destroy' ? data.entityIds : []) on.delete(id)
        const known = name === 'entity_metadata' && on.get(data.entityId)
        for (const { key, value } of known ? data.metadata : []) {
          if (key === item) known.item = ctx.shownRaw(value)
          if (key === moved) known.at = [value.x, value.y, value.z]
        }
      }
      // It faces north, with the first place on the right of who looks at it from behind.
      return new Map([...on.values()].map(({ item, at }) => [at && Math.abs(at[2] - 0.25) < 0.07 ? 1 - at[0] / 0.3125 : `out of place at ${at}`, item]))
    }
    // Before 1.19.4 it is a dropped item that rides a stand.
    const hovering = () => [...seats(heard.since(began, /./))].filter(([rider, mount]) => {
      const [thing, stand] = [client.bot.entities[rider], client.bot.entities[mount]]
      return thing && stand && /^item(_stack)?$/i.test(thing.name) && Math.hypot(stand.position.x - pos.x - 0.5, stand.position.z - pos.z - 0.5) < 0.6
    }).map(([id]) => id)
    const shown = async what => {
      if (!shows) return
      const wanted = await server.items(pos)
      const right = () => { const now = lying(); return now.size === wanted.size && (protocol < 762 || [...wanted].every(([n, s]) => now.get(n)?.includes(s.name))) }
      if (!await ctx.until(right, 2000)) ctx.problem(`${what}: the client is shown ${JSON.stringify([...lying()])} on the shelf, not ${JSON.stringify([...wanted].map(([n, s]) => [n, s.name]))}`, ctx.packets(/spawn_entity|entity_metadata|entity_destroy|tile_entity_data/))
    }
    const boxed = async () => [...(await server.items(pos)).values()]

    pos = at(0, 0, 2)
    ctx.touch(at(0, 0, 1), 'air')
    inside = boxed
    let knows = await start('chiseled_bookshelf[facing=north]', 763)
    for (const [n, [item, count]] of BOOKS.entries()) await ctx.give(36 + n, item, count)
    for (const n of BOOKS.keys()) {
      await client.select(n)
      const want = whole((await server.inventory())[36 + n])
      await click(`book ${n + 1} into the bookshelf`, knows, NORTH, spotOn(n, 2))
      const got = (await server.items(pos)).get(n)
      if (!got || whole(got) !== want) ctx.problem(`book ${n + 1}: spot ${n} of the bookshelf holds ${describe(got)}, not ${want}`)
    }
    await client.select(8)
    for (const n of [4, 0, 5, 2, 1, 3]) {
      await click(`book ${n + 1} out of the bookshelf`, knows, NORTH, spotOn(n, 2))
      if ((await server.items(pos)).get(n)) ctx.problem(`book ${n + 1} is still in the bookshelf`)
    }

    inside = async () => { const s = serverStack(await server.blockData(pos, 'item')); return s ? [s] : [] }
    for (const [item, count, { block = false } = {}] of POT) {
      await server.setBlock(pos, 'air')
      knows = await start('decorated_pot', 762)
      await ctx.give(36, item, count)
      await client.select(0)
      for (let n = 1; n <= 3; n++) {
        await click(`${item} number ${n} into the pot`, knows, NORTH, undefined, block)
        const [got] = await inside()
        if (got?.name !== item || got.count !== n) ctx.problem(`the pot holds ${describe(got)} after ${n} clicks with ${item}`)
      }
      const left = (await server.inventory())[36]
      if (left?.count !== count - 3) ctx.problem(`${item}: the player holds ${describe(left)} after three clicks, not ${count - 3}`)
      // Broken by hand, a pot drops what it holds.
      await client.select(8)
      const before = await owned()
      await client.dig(pos, { face: NORTH, ms: 0 })
      if (!await ctx.until(() => server.hasBlock(pos, 'air'), 2000)) ctx.problem(`the pot with ${item} doesn't break`)
      ctx.touch(pos, 'air')
      // The player may pick them up between two answers of the console, so one count can miss them.
      let after
      await ctx.until(async () => {
        after = await owned()
        for (const k of Object.keys(after)) if (/^(?:decorated_pot|brick) /.test(k)) delete after[k]
        return Object.keys(before).every(k => before[k] === after[k])
      }, 2000)
      same(`the broken pot with ${item}`, before, after)
      await server.ask('kill @e[type=minecraft:item]')
    }

    inside = boxed
    knows = await start('oak_shelf[facing=north]', 773)
    for (const [n, [item, count]] of SHELF.entries()) await ctx.give(36 + n, item, count)
    const swap = async (slot, place) => {
      await client.select(slot)
      const mine = (await server.inventory())[36 + slot]
      const its = (await server.items(pos)).get(place)
      const what = `${describe(mine)} for ${describe(its)} on the shelf`
      await click(what, knows, NORTH, spotOn(place, 1), SHELF[slot]?.[2]?.block && mine?.name === SHELF[slot][0])
      const [now, there] = [(await server.inventory())[36 + slot], (await server.items(pos)).get(place)]
      if (JSON.stringify([now ?? null, there ?? null]) !== JSON.stringify([its ?? null, mine ?? null])) ctx.problem(`${what}: the player now has ${describe(now)} and the shelf ${describe(there)}`)
      await shown(what)
    }
    for (const n of [0, 1, 2]) await swap(n, n)
    for (const n of [0, 1, 2]) await swap(n + 3, n)
    for (const n of [0, 1, 2]) await swap(n + 6, n)
    // A shelf with power swaps all three with the end of the hotbar.
    await ctx.put(at(1, 0, 2), 'redstone_block')
    await client.select(8)
    const [hotbar, kept] = [(await server.inventory()).slice(42, 45), await server.items(pos)]
    await click('three stacks at once on the shelf with power', knows, NORTH, spotOn(1, 1))
    const [now, there] = [(await server.inventory()).slice(42, 45), await server.items(pos)]
    for (const n of [0, 1, 2]) {
      if (JSON.stringify([now[n], there.get(n) ?? null]) !== JSON.stringify([kept.get(n) ?? null, hotbar[n]])) ctx.problem(`spot ${n} of the shelf with power has ${describe(there.get(n))} and the player ${describe(now[n])}`)
    }
    await shown('three stacks at once')
    if (shows && !lying().size) ctx.problem('nothing lies on the shelf for the client')
    ctx.touch(pos, 'air')
    await server.setBlock(pos, 'air')
    if (shows && !await ctx.until(() => !lying().size, 2000)) ctx.problem(`the shelf is gone, and the client is still shown ${JSON.stringify([...lying()])}`)
    return { seen }
  }
}
