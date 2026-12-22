// A map of ground in every color of the newest game. Blocks since 1.12 brought new colors: an old game has no
// color for such a number, stops with an error in the middle of the picture, and the map stays blank. So each
// color must be one the client's own game has.
import { HOME } from '../context.js'
import { listen } from '../player.js'

const DYES = ['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black']
/** A block of each color from 36 on, in the order of their numbers (`MapColor`, 26.4.1 jar), after three old ones. */
const GROUND = [
  ['sandstone', 2], ['stone', 11], ['redstone_block', 4],
  ...[
    ...DYES.map(dye => `${dye}_terracotta`), 'crimson_nylium', 'crimson_planks', 'crimson_hyphae', 'warped_nylium', 'warped_planks',
    'warped_hyphae', 'warped_wart_block', 'deepslate', 'raw_iron_block', 'verdant_froglight'
  ].map((block, i) => [block, 36 + i])
]

/** How many colors the client's own game has. */
const colorsOf = protocol => protocol < 335 ? 36 : protocol < 735 ? 52 : protocol < 755 ? 59 : 62

export default {
  name: 'map',
  timeoutMs: 40000,
  async run (ctx) {
    const { client, server, protocol } = ctx
    const pixels = new Uint8Array(128 * 128)
    const stop = listen(client, (name, d) => {
      // Some versions' data calls the byte signed, and a whole map is 128 columns wide.
      const columns = (d.columns ?? 0) & 255
      if (name !== 'map' || !columns) return
      for (let i = 0; i < d.data.length; i++) pixels[d.x + i % columns + 128 * (d.y + Math.floor(i / columns))] = d.data[i]
    })
    // Two blocks deep, so that the row behind each does not shade it.
    const row = `${HOME.z + 5}`
    const x = i => HOME.x - 14 + i
    const put = (i, block) => server.order(`fill ${x(i)} ${HOME.y - 1} ${row} ${x(i)} ${HOME.y - 1} ${HOME.z + 6} minecraft:${block}`)
    try {
      for (const [i, [block]] of GROUND.entries()) await put(i, block)
      await ctx.give(36, 'map')
      client.useItem()
      if (!await ctx.until(async () => (await server.inventory())[36]?.name === 'filled_map', 2000)) return ctx.problem('using an empty map drew none')
      // The map lies around the middle of the world, one block a pixel.
      const color = i => pixels[x(i) + 64 + 128 * (HOME.z + 6 + 64)]
      if (!await ctx.until(() => GROUND.every((_, i) => color(i)), 12000)) ctx.problem(`no color at all on the map for ${GROUND.filter((_, i) => !color(i)).map(([block]) => block)}`, ctx.packets(/^map$/).slice(0, 3))
      for (const [i, [block, sent]] of GROUND.entries()) {
        const got = color(i) >> 2
        if (sent < colorsOf(protocol) ? got !== sent : got >= colorsOf(protocol)) ctx.problem(`${block}: the map has color ${got}, the server's is ${sent}, and the game has ${colorsOf(protocol)}`)
      }
    } finally {
      stop()
      await server.order(`fill ${x(0)} ${HOME.y - 1} ${row} ${x(GROUND.length - 1)} ${HOME.y - 1} ${HOME.z + 6} minecraft:grass_block`)
      await server.order(`clear ${ctx.username}`)
    }
  }
}
