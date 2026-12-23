// What a player hears that today's server leaves to the game: lightning, and gear that breaks (`engine/unheard.calx`), and what the player's
// own hands do (`engine/own_hands.calx`, `engine/played.calx`). An older game waits for the server to say so. A newer one makes the sound itself, and must not be
// told as well. For a few it is the other way round.
import { load } from '../../../../../tools/registries/lists.mjs'
import { at } from '../context.js'
import { listen, watcher } from '../player.js'
import { played } from './sounds.js'

/** The first version that makes each sound itself, and what it is called there, the newest first; before 1.9 by 1.8's own names. */
const THUNDER = { by: 755, names: { 393: ['entity.lightning_bolt.thunder', 'entity.lightning_bolt.impact'], 107: ['entity.lightning.thunder', 'entity.lightning.impact'], 47: ['ambient.weather.thunder', 'random.explode'] } }
const BREAKS = { by: 477, names: { 107: ['entity.item.break'], 47: ['random.break'] } }
/** What is picked up is heard by itself since 1.9. */
const POP = { by: 107, names: { 47: ['random.pop'] } }
const RING = { by: 107, names: { 47: ['random.orb'] } }
const WATCHED = /thunder|impact|explode|break$/
const PICKED = /random\.(pop|orb)$|pickup$/
const HANDS = /^dig\.|^step\.|^random\.click|equip|burp|random\.splash$|(place|click_on|click|till|flatten|strip|hit|shear|ignite|steel\.use|bottle\.fill|drop_contents)$/
/** What the hands do: what is in them, the block they use, and what 1.8, 1.9 to 1.12.2 and later ones from a protocol on are told of it. The game plays the rest itself. */
const DEEDS = [
  { what: 'a block put down', item: 'birch_planks', on: null, turns: 'birch_planks', 47: 'dig.wood' },
  { what: 'a pane beside the last block', item: 'glass_pane', on: null, turns: 'glass_pane', 47: 'dig.stone' },
  { what: 'a comparator', item: 'stick', on: 'comparator[facing=north]', 47: 'random.click' },
  { what: 'a hoe on grass', item: 'iron_hoe', on: 'grass_block', turns: 'farmland', 47: 'dig.gravel' },
  { what: 'a shovel on grass', item: 'iron_shovel', on: 'grass_block', turns: 'dirt_path', 47: 'dig.gravel' },
  { what: 'an axe on a log', item: 'iron_axe', on: 'birch_log', turns: 'stripped_birch_log', 47: 'step.wood', 107: 'block.wood.hit' },
  { what: 'a stick on a log', item: 'stick', on: 'birch_log' },
  // It comes out again after a second, which every game is told of.
  { what: 'a button', item: 'birch_planks', on: 'stone_button[face=floor,facing=north]', 47: 'random.click' },
  // These today's server tells everybody, and the games in between have played them already.
  { what: 'flint and steel on a campfire', item: 'flint_and_steel', on: 'campfire[lit=false]', turns: 'campfire', 47: 'fire.ignite', 778: 'item.flintandsteel.use' },
  { what: 'shears on a hive', item: 'shears', on: 'beehive[honey_level=5]', 773: 'block.beehive.shear' },
  // A hive that a bottle is filled at is silent up to 1.14.4, which know none.
  { what: 'a bottle at a hive', item: 'glass_bottle', on: 'beehive[honey_level=5]', turns: 'beehive', 47: 'random.splash', 107: 'item.bottle.fill', 393: 'item.bottle.fill', 573: null },
  // Up to 1.17 bundles are silent, from 1.18 to 1.21.1 the game empties them by itself.
  { what: 'a bundle emptied', item: 'bundle[bundle_contents=[{id:"stone",count:5}]]', by: 'useItem', 768: 'item.bundle.drop_contents' },
  { what: 'a helmet put on', item: 'iron_helmet', by: 'useItem', 47: null, 762: 'item.armor.equip_iron' },
  // And this one only the newest game plays by itself.
  { what: 'a meal', item: 'golden_apple', by: 'eat', 47: 'random.burp', 107: 'entity.player.burp', 393: 'entity.player.burp', 778: null }
]

const wanted = ({ by, names }, protocol) => protocol >= by ? [] : names[Math.max(...Object.keys(names).map(Number).filter(p => p <= protocol))]

export default {
  name: 'own-sounds',
  timeoutMs: 45000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const list = load('sound').get(protocol)?.list ?? []
    const heard = []; let watched = WATCHED
    const stop = listen(client, (name, p) => { const sound = played(list, name, p, protocol); if (sound && watched.test(sound)) heard.push(sound) })
    const hears = async (what, want, act) => {
      heard.length = 0
      await act()
      if (want.length) await ctx.until(() => heard.length >= want.length, 2000)
      // Nobody can wait for silence, nor for a second time. Half a second is ten times what a sound takes.
      await ctx.idle(500)
      if (heard.join() !== want.join()) ctx.problem(`${what} is heard as ${heard.join(', ') || 'nothing'}, not ${want.join(', ') || 'nothing'}`, ctx.packets(/sound|entity_status|spawn_entity/))
    }
    try {
      const { x, y, z } = client.position()
      const there = `${x + 5} ${y} ${z + 5}`
      await hears('lightning', wanted(THUNDER, protocol), () => server.ask(`summon lightning_bolt ${there}`))
      await hears('silent lightning', [], () => server.ask(`summon lightning_bolt ${there} {Silent:1b}`))
      watched = PICKED
      await hears('an item picked up', wanted(POP, protocol), () => server.ask(`summon item ${x} ${y} ${z} {Item:{id:"minecraft:stick"},PickupDelay:0s}`))
      await hears('experience picked up', wanted(RING, protocol), () => server.ask(`summon experience_orb ${x} ${y} ${z} {Value:1s}`))
      watched = WATCHED
      const breaks = wanted(BREAKS, protocol)
      await server.order(`item replace entity ${ctx.username} armor.head with leather_helmet[damage=54]`)
      await hears('a helmet that breaks', breaks, () => server.ask(`damage ${ctx.username} 4 minecraft:cactus`))
      const eye = await watcher(ctx)
      try {
        await server.order(`tp RefractEye ${x - 3} ${y} ${z}`)
        await server.order('item replace entity RefractEye armor.head with leather_helmet[damage=54]')
        await ctx.idle(300)
        await hears('somebody else\'s helmet that breaks', breaks, () => server.ask('damage RefractEye 4 minecraft:cactus'))
      } finally { await eye.quit() }
      await server.order(`item replace entity ${ctx.username} hotbar.2 with wooden_pickaxe[damage=58]`)
      await client.select(2)
      const pos = at(2, 0, 2)
      await ctx.put(pos, 'stone')
      // 1.8 wears the tool out by itself and plays it.
      await hears('the player\'s own pickaxe that breaks', protocol === 47 ? [] : breaks, () => client.dig(pos, { ms: client.digMs(pos) }))
      watched = HANDS
      const did = {}
      for (const [i, deed] of DEEDS.entries()) {
        const spot = at(-2 + i % 3 * 2, 0, i < 3 ? -2 : i < 6 ? 2 : 3)
        await ctx.give(36, deed.item)
        await client.select(0)
        if (deed.on) await ctx.put(spot, deed.on)
        if (deed.turns) ctx.touch(spot, deed.turns)
        const want = protocol < 107 ? deed[47] : protocol < 393 ? deed[107] : deed[Math.max(...Object.keys(deed).map(Number).filter(p => p >= 393 && p <= protocol))]
        await hears(deed.what, want ? [want] : [], async () => {
          if (deed.by) return client[deed.by]()
          if (!deed.on) return client.place({ ...spot, y: spot.y - 1 }, 1)
          await client.use(spot, 1)
          // These games know no use of an axe on a log, and so go on with the other hand at once.
          if (protocol >= 107 && protocol < 393 && deed.on.endsWith('_log')) client.useOtherHand(spot, 1)
        })
        did[deed.what] = [...heard]
        // The button springs back after a second, and 1.8 hears that too.
        if (deed.on?.includes('button')) await ctx.idle(1000)
      }
      return { did, thunder: wanted(THUNDER, protocol), breaks }
    } finally {
      stop()
      await server.ask(`item replace entity ${ctx.username} armor.head with air`)
      await server.ask('kill @e[type=!player]')
    }
  }
}
