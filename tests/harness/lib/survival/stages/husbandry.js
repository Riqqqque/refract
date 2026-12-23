// Newer mobs fed, bred, caught, milked, dressed and hit by a player whose game shows another mob for them: the server
// does to each what it does for a player of its own version.
import { HOME } from '../context.js'
import { entityData, hit, listen, moodShown, summon } from '../entities.js'

const love = { path: 'InLove', right: n => n > 0, says: 'falls in love' }
const has = item => ({ item, says: `gives ${item}` })
const wears = (slot, item) => ({ path: `equipment.${slot}.id`, right: id => id === `minecraft:${item}`, says: `has the ${item}` })

/** The mob, what is in the hand, and what comes of a click with it. `nbt` is what the mob needs to agree. */
const CASES = [
  ['bee', 'poppy', love], ['fox', 'sweet_berries', love], ['panda', 'bamboo', love], ['turtle', 'seagrass', love], ['goat', 'wheat', love],
  ['axolotl', 'tropical_fish_bucket', love], ['frog', 'slime_ball', love], ['camel', 'cactus', love], ['sniffer', 'torchflower_seeds', love],
  ['armadillo', 'spider_eye', love], ['strider', 'warped_fungus', love], ['hoglin', 'crimson_fungus', love], ['llama', 'hay_block', love, 'Tame:1b'],
  ['cod', 'water_bucket', has('cod_bucket')], ['salmon', 'water_bucket', has('salmon_bucket')], ['pufferfish', 'water_bucket', has('pufferfish_bucket')],
  ['tropical_fish', 'water_bucket', has('tropical_fish_bucket')], ['axolotl', 'water_bucket', has('axolotl_bucket')], ['tadpole', 'water_bucket', has('tadpole_bucket')],
  ['goat', 'bucket', has('milk_bucket')],
  ['strider', 'saddle', wears('saddle', 'saddle')], ['camel', 'saddle', wears('saddle', 'saddle')], ['llama', 'red_carpet', wears('body', 'red_carpet'), 'Tame:1b'],
  ['happy_ghast', 'white_harness', wears('body', 'white_harness')],
  ['allay', 'diamond', wears('mainhand', 'diamond')], ['piglin', 'gold_ingot', wears('offhand', 'gold_ingot'), 'IsImmuneToZombification:1b'],
  // The sun would burn it, and nothing hurts a mob for half a second after that.
  ['bogged', 'shears', { path: 'sheared', right: n => n === 1, says: 'is sheared' }, 'active_effects:[{id:"minecraft:fire_resistance",duration:-1,show_particles:0b}]'],
  ['llama', 'chest', { path: 'ChestedHorse', right: n => n === 1, says: 'has a chest' }, 'Tame:1b'],
  // Nothing comes of these. The game would take what it shows for a cow, a wolf or an ocelot.
  ['strider', 'wheat', null], ['strider', 'bucket', null], ['fox', 'bone', null], ['armadillo', 'cod', null]
]

export default {
  name: 'husbandry',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client } = ctx
    const latency = ctx.options.latency ?? 0
    const heard = listen(client)
    const at = { x: HOME.x + 0.5, z: HOME.z + 2.5 }
    const seen = {}
    try {
      await client.select(0)
      for (const [type, item, want, nbt] of CASES) {
        const what = `${item} on a ${type}`
        await ctx.give(36, item)
        const mob = await summon(ctx, heard, type, { ...at, nbt: nbt ? `,${nbt}` : '' })
        await ctx.idle(100)
        const from = Date.now()
        await client.useEntity(mob.id)
        if (want?.item) {
          if (!await ctx.until(async () => await server.count(want.item) === 1, 1500 + latency)) ctx.problem(`${what}: it never ${want.says}`, ctx.packets(/use_entity|set_slot|set_player_inventory/))
        } else if (want) {
          let told
          if (!await ctx.until(async () => want.right(told = await entityData(server, mob.selector, want.path)), 1500 + latency)) ctx.problem(`${what}: it never ${want.says}: ${JSON.stringify(told)}`, ctx.packets(/use_entity|set_slot|set_player_inventory/))
          else if (want === love && !await ctx.until(() => moodShown(ctx, heard, mob, at, from), 1000)) ctx.problem(`${what}: it falls in love, and the client shows no hearts`)
        } else {
          await ctx.idle(300 + latency)
          if (await server.count(item) !== 1) ctx.problem(`${what}: the server has ${await server.count(item)} ${item} left`)
        }
        // The one in the bucket is gone, and an allay isn't hurt by who gave it something.
        if (type !== 'allay' && (!want?.item?.endsWith('_bucket') || want.item === 'milk_bucket')) {
          const before = await mob.health()
          hit(client, mob.id)
          if (!await ctx.until(async () => (await mob.health() ?? 0) < before, 1000 + latency)) ctx.problem(`${what}: a hit doesn't hurt the ${type}, which has ${before} health`)
        }
        seen[type] = client.bot ? client.bot.entities[mob.id]?.name : client.world.mobs.get(mob.id)?.kind?.name
        await ctx.idle(200 + latency)
        await ctx.compare()
        await server.order(`clear ${ctx.username}`)
        // Out of the way at once, where a dying one would stay for a second.
        await server.ask(`tp ${mob.selector} ${at.x} -300 ${at.z}`)
        await server.ask(`kill ${mob.selector}`)
        await server.ask('kill @e[type=minecraft:item]')
      }
      return { seen, summary: Object.entries(seen).filter(([type, as]) => as !== type).map(([type, as]) => `${type} as ${as}`).join(', ') || 'all as themselves' }
    } finally {
      heard.stop()
      await server.ask('kill @e[type=!minecraft:player]')
    }
  }
}
