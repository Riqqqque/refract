// What a player hears that today's server leaves to the game (`engine/unheard.calx`): lightning, and gear that breaks. An older game
// waits for the server to say so. A newer one makes the sound itself, and must not be told as well.
import { load } from '../../../../../tools/registries/lists.mjs'
import { at } from '../context.js'
import { listen, watcher } from '../player.js'
import { played } from './sounds.js'

/** The first version that makes each sound itself, and what it is called there, the newest first; before 1.9 by 1.8's own names. */
const THUNDER = { by: 755, names: { 393: ['entity.lightning_bolt.thunder', 'entity.lightning_bolt.impact'], 107: ['entity.lightning.thunder', 'entity.lightning.impact'], 47: ['ambient.weather.thunder', 'random.explode'] } }
const BREAKS = { by: 477, names: { 107: ['entity.item.break'], 47: ['random.break'] } }
const WATCHED = /thunder|impact|explode|break$/

const wanted = ({ by, names }, protocol) => protocol >= by ? [] : names[Math.max(...Object.keys(names).map(Number).filter(p => p <= protocol))]

export default {
  name: 'own-sounds',
  timeoutMs: 45000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const list = load('sound').get(protocol)?.list ?? []
    const heard = []
    const stop = listen(client, (name, p) => { const sound = played(list, name, p); if (sound && WATCHED.test(sound)) heard.push(sound) })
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
      return { thunder: wanted(THUNDER, protocol), breaks }
    } finally {
      stop()
      await server.ask('kill @e[type=!player]')
    }
  }
}
