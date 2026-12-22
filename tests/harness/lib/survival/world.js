// Puts the test ground and the player back as they were before a stage.
import { HOME } from './context.js'
import { setTimeout as sleep } from 'node:timers/promises'
import { isEmpty } from './items.js'

// Mobs would attack the bot on `easy`, and random ticks would decay leaves and kill covered
// grass. Neither is what a stage tests, so both are off; everything else is as on a new server.
export const RULES = [
  'gamerule minecraft:spawn_mobs false',
  'gamerule minecraft:random_tick_speed 0',
  'gamerule minecraft:advance_time false',
  'gamerule minecraft:advance_weather false',
  'time set noon'
]

/** Clears the ground, the drops and the inventory, and brings the player home. */
export async function resetWorld (server, client) {
  const { x, y, z } = HOME
  // Out of sight at once. A mob that dies lies there for a second more, near the next one.
  await server.ask('tp @e[type=!minecraft:player] ~ -300 ~')
  await server.ask('kill @e[type=!minecraft:player]')
  await server.order(`tp ${server.username} ${x}.5 ${y} ${z}.5 0 0`)
  await server.order(`fill ${x - 6} ${y} ${z - 6} ${x + 6} ${y + 3} ${z + 6} minecraft:air`)
  await server.order(`fill ${x - 6} ${y - 1} ${z - 6} ${x + 6} ${y - 1} ${z + 6} minecraft:grass_block`)
  await server.ask('kill @e[type=!minecraft:player]')
  await server.ask(`clear ${server.username}`)
  await server.ask(`effect give ${server.username} minecraft:instant_health 1 5 true`)
  client.closeInventory()
  await client.select(0)
}

/** Why the client is not back at an empty start, or null once it is. */
export async function notReset (client, ms = 2500) {
  let why
  for (const deadline = Date.now() + ms; Date.now() < deadline; await sleep(50)) {
    client.alive()
    const p = client.position()
    const full = client.slots().findIndex(s => !isEmpty(s))
    why = Math.hypot(p.x - HOME.x - 0.5, p.z - HOME.z - 0.5) > 0.5 ? `the client stands at ${p.x.toFixed(1)} ${p.y.toFixed(1)} ${p.z.toFixed(1)}`
      : full >= 0 ? `slot ${full} still shows an item after the server cleared the inventory`
        : client.cursor() ? 'the client still has a stack on its cursor'
          : client.items().length ? 'the client still shows item entities the server removed' : null
    if (!why) return null
  }
  return why
}
