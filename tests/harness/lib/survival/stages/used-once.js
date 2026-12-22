// A click that a block takes is the end of it: the item in the hand isn't used as well. An older client doesn't
// know that a block takes clicks when it is shown another one there. Its own game goes on and uses the
// item too, in the same tick. Each block is clicked twice, once without that and once with it, and the player, the block
// and the place in front of it have to be the same afterwards. Where the block takes no click, the item has to work.
// The same with an item in the other hand, and with mobs that take one.
import { at, spot } from '../context.js'

const LECTERN = '{Page:0,Book:{id:"minecraft:written_book",count:1,components:{"minecraft:written_book_content":{title:{raw:"Tale"},author:"Someone",pages:[{raw:"one"}]}}}}'
const CORE = ['ender_pearl', 'lava_bucket']
const LONG = [...CORE, 'water_bucket', 'snowball', 'bow', 'golden_apple']
/** `[block, items it takes a click with, items it doesn't, above]`. The front of each is its north side. */
const BLOCKS = [
  ['decorated_pot', LONG, []],
  ['oak_shelf[facing=north]', LONG, []],
  ['chiseled_bookshelf[facing=north]', CORE, []],
  ['crafter[orientation=north_up]', CORE, []],
  ['vault[vault_state=active,facing=north]', CORE, []],
  ['copper_door[facing=north]', CORE, []],
  ['copper_trapdoor[facing=north]', CORE, []],
  ['copper_golem_statue[facing=north]', CORE, []],
  ['copper_chest[facing=north]', CORE, []],
  ['cave_vines[berries=true]', CORE, [], 'stone'],
  ['loom[facing=north]', CORE, []],
  ['cartography_table', CORE, []],
  ['smithing_table', CORE, []],
  ['stonecutter[facing=north]', CORE, []],
  ['grindstone[face=floor,facing=north]', CORE, []],
  ['barrel[facing=north]', CORE, []],
  ['blast_furnace[facing=north]', CORE, []],
  ['bell[attachment=floor,facing=north]', LONG, []],
  [`lectern[facing=north,has_book=true]${LECTERN}`, CORE, []],
  ['sweet_berry_bush[age=3]', CORE, []],
  ['composter[level=0]', ['bread'], ['ender_pearl']],
  ['composter[level=8]', CORE, []],
  ['campfire[facing=north]', ['beef'], ['ender_pearl']],
  ['beehive[facing=north,honey_level=5]', [], ['ender_pearl']],
  ['respawn_anchor[charges=1]', CORE, []],
  // Nobody can eat with a full stomach, so this one passes the click on.
  ['candle_cake', [], ['ender_pearl']],
  ['copper_bulb', [], ['ender_pearl', 'snowball']],
  ['chiseled_copper', [], ['ender_pearl']]
]
/** Blocks that take a click with an empty hand, clicked with something in the other one. */
const EMPTY_HANDED = ['oak_shelf[facing=north]{Items:[{Slot:0b,id:"minecraft:egg",count:4},{Slot:1b,id:"minecraft:egg",count:4},{Slot:2b,id:"minecraft:egg",count:4}]}', 'bell[attachment=floor,facing=north]', 'copper_golem_statue[facing=north]']
/** `[mob, item it takes, what the client has it as if its own game takes the click too, more of the mob]`. */
const MOBS = [
  ['allay', 'ender_pearl'],
  ['axolotl', 'water_bucket', /cod|salmon|fish/],
  ['tadpole', 'water_bucket', /cod|salmon|fish/],
  ['goat', 'bucket', /cow/],
  // Only a young one eats without being hurt.
  ['happy_ghast', 'snowball', null, 'Age:-24000']
]
/** How long the button stays down: a bow has to be drawn, and food eaten. */
const HELD = { bow: 700, golden_apple: 1900 }
/** What a click does something to in every version that has it, so its game stops there. */
const STOPS = /chest$|^crafting_table$|furnace$|^smoker$|^barrel$|^lever$|_button$|(?<!iron_)door$|fence_gate$|(?:^|_)bed$|^(?:repeater|comparator|note_block|daylight_detector|enchanting_table|brewing_stand|beacon|hopper|dispenser|dropper|loom|cartography_table|smithing_table|stonecutter|grindstone|bell|crafter)$|anvil$|shulker_box$|_sign$/

export default {
  name: 'used-once',
  timeoutMs: 400000,
  async run (ctx) {
    const { server, client } = ctx
    const pos = at(0, 0, 2)
    const front = at(0, 0, 1)
    const seen = {}
    ctx.touch(pos, 'air')
    ctx.touch(front, 'air')
    // Every pearl costs health, and a charged anchor explodes outside the Nether.
    await server.order(`effect give ${ctx.username} fire_resistance infinite 0 true`)
    await server.order(`effect give ${ctx.username} resistance infinite 4 true`)
    await server.order(`effect give ${ctx.username} saturation infinite 0 true`)

    /** Everything as it was before a click. */
    const reset = async (block, above) => {
      if (client.screen) client.closeWindow()
      await server.ask('kill @e[type=!minecraft:player]')
      await server.order(`fill ${spot(at(-2, 0, -2))} ${spot(at(2, 2, 2))} minecraft:air`)
      await server.ask(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
      await server.order(`clear ${ctx.username}`)
      if (above) await server.setBlock({ ...pos, y: pos.y + 1 }, above)
      await server.setBlock(pos, block)
      return ctx.until(() => { const b = client.block(pos); return b && !b.air ? b : null }, 3000)
    }
    const picture = async () => JSON.stringify({
      // Whether a bush's or a vine's berries, a composter's bone meal and the dirt an anchor's explosion throws up land
      // where the player picks them up is chance.
      player: (await server.inventory()).filter(s => s && !/_berries$|^(?:bone_meal|dirt)$/.test(s.name)).map(s => `${s.count} ${s.name}`),
      // An anchor leaves fires where it likes.
      front: await server.block(front, ['water', 'lava']) ?? 'dry',
      holds: await server.blockData(pos, 'Items') ?? await server.blockData(pos, 'item')
    })
    const click = async (block, above, item, again) => {
      const shown = await reset(block, above)
      if (!shown) return null
      if (item === 'bow') await ctx.give(37, 'arrow', 5)
      await ctx.give(36, item, /bucket|bow/.test(item) ? 1 : 5)
      await client.select(0)
      await client.use(pos, 2)
      if (again) {
        client.useItem()
        if (HELD[item]) await ctx.idle(HELD[item])
        else await ctx.idle(80)
        if (/^(?:bow|golden_apple|bread|beef)$/.test(item)) client.letGo()
      }
      await ctx.idle(350)
      return picture()
    }

    for (const [block, taken, free, above] of BLOCKS) {
      const name = block.replace(/[[{].*$/, '')
      const shown = (await reset(block, above))?.name
      if (!shown) { ctx.problem(`${name} never reached the client`); continue }
      if (shown === name || STOPS.test(shown)) { seen[block.slice(0, 40)] = `${shown}, which takes the click there too`; continue }
      const row = seen[block.slice(0, 40)] = { shown, wrong: [] }
      for (const item of taken) {
        const once = await click(block, above, item, false)
        const both = await click(block, above, item, true)
        if (once !== both) { row.wrong.push(item); ctx.problem(`${name}, shown as ${shown}, with ${item}: one click leaves ${both}, not ${once}`) }
      }
      for (const item of free) {
        await click(block, above, item, true)
        if (await server.count(item) !== 4) { row.wrong.push(item); ctx.problem(`${name}, shown as ${shown}, takes no click, and yet ${item} isn't used: ${await server.count(item)} of 5 left`) }
      }
    }

    for (const block of ctx.protocol < 107 ? [] : EMPTY_HANDED) {
      const name = block.replace(/[[{].*$/, '')
      const shown = (await reset(block))?.name
      if (!shown || shown === name || STOPS.test(shown)) continue
      const left = []
      for (const both of [false, true]) {
        if (!await reset(block)) break
        await ctx.give(45, 'ender_pearl', 5)
        await client.select(0)
        await client.use(pos, 2)
        if (both) client.useOtherHand(pos, 2)
        await ctx.idle(450)
        left.push(await picture())
      }
      seen[`${name}, other hand`] = left[0] === left[1] ? 'right' : 'wrong'
      if (left[0] !== left[1]) ctx.problem(`${name}, shown as ${shown}, with a pearl in the other hand: one click leaves ${left[1]}, not ${left[0]}`)
    }

    const meet = async (mob, item, again, more) => {
      await reset('air')
      await ctx.give(36, item, /bucket/.test(item) ? 1 : 5)
      await client.select(0)
      const [x, y, z] = [pos.x + 0.5, pos.y, pos.z + 0.5]
      await server.ask(`summon minecraft:${mob} ${x} ${y} ${z} {NoAI:1b,Silent:1b,PersistenceRequired:1b${more ? `,${more}` : ''}}`)
      const id = await ctx.until(() => client.entityAt({ x, y, z }, 3), 3000)
      if (!id) { ctx.problem(`${mob} never reached the client`); return null }
      const shown = client.mobName(id)
      await client.useEntity(id)
      if (again) client.useItem()
      // Milk that the player never asked to drink takes a second and a half.
      await ctx.idle(item === 'bucket' ? 2200 : 450)
      const there = (await server.ask(`execute if entity @e[type=minecraft:${mob}]`)).join(' ')
      return { shown, left: JSON.stringify({ player: (await server.inventory()).map(s => s && `${s.count} ${s.name}`).filter(Boolean), mob: /passed/.test(there) }) }
    }
    for (const [mob, item, takes, more] of MOBS) {
      const once = await meet(mob, item, false, more)
      if (!once) continue
      if (once.shown === mob || takes?.test(once.shown)) { seen[mob] = `${once.shown}, which takes the click there too`; continue }
      const both = await meet(mob, item, true, more)
      seen[mob] = { shown: once.shown, wrong: once.left === both?.left ? [] : [item] }
      if (once.left !== both?.left) ctx.problem(`${mob}, shown as ${once.shown}, with ${item}: one click leaves ${both?.left}, not ${once.left}`)
    }
    await reset('air').catch(() => {})
    await server.ask(`effect clear ${ctx.username}`)
    await ctx.compare(500)
    return { seen }
  }
}
