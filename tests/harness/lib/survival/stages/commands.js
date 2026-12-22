// The server's answers to commands the player types: common ones, mistakes, and one the player may
// not use. Before 1.13 the client has no texts for most of them.
import { component, languageOf, plainText, rawKeys } from '../text.js'

const RIGHT = [
  'give @s minecraft:stone 3', 'clear @s', 'time set day', 'time query gametime', 'weather rain', 'weather clear',
  'gamemode creative', 'gamemode survival', 'difficulty hard', 'difficulty', 'gamerule minecraft:keep_inventory true',
  'gamerule minecraft:keep_inventory', 'gamerule minecraft:keep_inventory false', 'effect give @s minecraft:speed 1', 'effect clear @s',
  'tp @s 8.5 -60 8.5', 'summon minecraft:husk 12 -60 12 {NoAI:1b,Silent:1b}', 'kill @e[type=minecraft:husk]', 'xp add @s 3 points',
  'spawnpoint', 'setblock 12 -60 12 minecraft:stone', 'setblock 12 -60 12 minecraft:air', 'list', 'seed', 'difficulty easy',
  'scoreboard objectives add refract dummy "A score"', 'scoreboard objectives setdisplay sidebar refract', 'scoreboard players set @s refract 5',
  'scoreboard players add @s refract 2', 'scoreboard players get @s refract', 'scoreboard players list @s', 'scoreboard objectives list',
  'scoreboard players reset @s', 'scoreboard objectives setdisplay sidebar', 'scoreboard objectives remove refract',
  'team add refract "A team"', 'team modify refract color red', 'team modify refract friendlyFire false', 'team modify refract prefix "[R] "',
  'team join refract @s', 'team list refract', 'team list', 'team leave @s', 'team empty refract', 'team remove refract',
  'bossbar add refract:bar "A bar"', 'bossbar set refract:bar players @s', 'bossbar set refract:bar value 40', 'bossbar set refract:bar color red',
  'bossbar get refract:bar players', 'bossbar list', 'bossbar set refract:bar visible false', 'bossbar remove refract:bar',
  'advancement grant @s only minecraft:story/root', 'advancement revoke @s only minecraft:story/root', 'attribute @s minecraft:max_health get',
  'attribute @s minecraft:max_health base get', 'data get entity @s Health', 'data get entity @s Health 2', 'data merge storage refract:test {a:1}',
  'data get storage refract:test', 'execute if entity @s', 'forceload add 0 0', 'forceload query', 'forceload query 0 0', 'forceload remove 0 0',
  'datapack list enabled', 'tick query', 'spreadplayers 8 8 1 4 false @s', 'version'
]
const WRONG = [
  'refract', 'give @s minecraft:refract', 'give @s', 'give Nobody minecraft:stone', 'clear @s', 'gamemode flying', 'tp @s 1 2',
  'effect give @s minecraft:speed 99999999', 'effect clear @s', 'kill @e[refract=1]', 'give @s minecraft:stone 99999999', 'time set 5x',
  'scoreboard players get @s refract', 'team join refract @s', 'bossbar remove refract:bar', 'data get entity @s Refract', 'data merge entity @s {}',
  'execute unless entity @s', 'forceload remove 0 0', 'datapack enable refract', 'tick step 5', 'advancement revoke @s only minecraft:story/root',
  'schedule clear refract:none', 'place template refract:none', 'attribute @s minecraft:temper get'
]

export default {
  name: 'commands',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const language = languageOf(protocol)
    const shown = []
    const type = async command => {
      const from = client.texts.length
      if (client.bot) client.bot.chat('/' + command)
      else client.send('chat_command', { command })
      if (!await ctx.until(() => client.texts.length > from, 3000)) return ctx.problem(`/${command}: no answer reached the client`)
      // A mistake is answered with two messages, the second one with the place of it.
      await ctx.idle(150)
      const texts = client.texts.slice(from)
      shown.push({ command, texts: texts.map(t => plainText(component(t.raw))), raw: texts.map(t => component(t.raw)) })
      // 1.8 has its boss bars above the hotbar, and hiding one empties that line.
      if (!texts.some(t => plainText(component(t.raw)).trim())) ctx.problem(`/${command}: an empty answer`)
      for (const t of texts) {
        for (const k of rawKeys(t.raw, protocol, language)) ctx.problem(`/${command}: shows the key ${k.key} (${k.path})`)
      }
    }
    // First, since the server counts commands and only an operator may type this many.
    await type('give @s minecraft:stone')
    await server.order(`op ${ctx.username}`)
    try {
      await ctx.idle(500)
      for (const command of [...RIGHT, ...WRONG]) await type(command)
    } finally {
      await server.ask(`deop ${ctx.username}`)
    }
    return { summary: `${shown.length} commands answered without a key`, shown }
  }
}
