// Moving over land the game made: in the air with an elytra, and on foot up and down hills.
import { setTimeout as sleep } from 'node:timers/promises'
import { glide } from './glide.js'

const TICK = 50
// What a player walks and flies through.
const OPEN = /air$|water|lava|grass$|fern|flower|tulip|dandelion|poppy|orchid|allium|bluet|daisy|cornflower|lily_of|sapling|vine|lichen|seagrass|kelp|bush|roots|sprouts|torch|petals|litter|mushroom$|sugar_cane|_portal|fire$|snow$|sign|banner|cobweb|sculk_vein|eyeblossom|propagule/

const flat = yaw => ({ x: -Math.sin(yaw * Math.PI / 180), z: Math.cos(yaw * Math.PI / 180) })

/** Whether a player can be in the block at a point. `null` where the client has no land yet. */
export function open (client, x, y, z) {
  const block = client.block({ x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) })
  return block && (block.air || OPEN.test(block.name))
}

// The corners of a player's feet.
const FEET = [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]
const fits = (client, p, tall = 1.8) => FEET.every(([dx, dz]) => { for (let y = p.y + 0.01; y < p.y + tall; y += 0.8) if (!open(client, p.x + dx, y, p.z + dz)) return false; return true })
const stands = (client, p) => FEET.some(([dx, dz]) => open(client, p.x + dx, p.y - 0.01, p.z + dz) === false)

/** Where the server has put the player since they were at `at`: back after a move too quick for it, or at the spawn after a death. */
const moved = (client, at) => {
  const now = client.position()
  return Math.hypot(now.x - at.x, now.y - at.y, now.z - at.z) > 0.01 ? now : null
}

/**
 * Flies from where the player is, in the air, toward `yaw`, until something is in the way, the land isn't there yet for
 * two seconds, or `ms` are over. Returns how far it went.
 */
export async function fly (client, yaw, ms) {
  const from = client.position()
  let at = from
  let motion = { x: 0, y: -0.1, z: 0 }
  let waited = 0
  client.write('entity_action', { entityId: client.selfId(), actionId: 'start_fall_flying', jumpBoost: 0 })
  client.inAir(true)
  try {
    const start = Date.now()
    for (let n = 1; Date.now() - start < ms && waited < 40; n++) {
      client.alive()
      const put = moved(client, at)
      if (put) { at = put; motion = { x: 0, y: -0.1, z: 0 } }
      // Down for speed at first, then level.
      const pitch = n < 25 ? 35 : 4
      const next = glide(motion, yaw, pitch)
      const to = { x: at.x + next.x, y: at.y + next.y, z: at.z + next.z }
      const clear = fits(client, to, 0.6)
      if (clear === false && client.block({ x: Math.floor(to.x), y: Math.floor(to.y), z: Math.floor(to.z) })) break
      if (clear) { motion = next; at = to; waited = 0 } else waited++
      client.soar({ ...at, yaw, pitch })
      await sleep(Math.max(0, start + n * TICK - Date.now()))
    }
  } finally { client.inAir(false) }
  return Math.hypot(at.x - from.x, at.z - from.z)
}

/** Walks over land toward `yaw` for `ms`, jumping up steps of one block and turning at what is higher. Returns how far it got. */
export async function roam (client, yaw, ms, random = Math.random) {
  const from = client.position()
  if (client.roam) await client.roam(yaw, ms, random)
  else await onFoot(client, yaw, ms, random)
  const p = client.position()
  return Math.hypot(p.x - from.x, p.z - from.z)
}

/** The same for a driver without a physics engine: full blocks only, gravity and jumps as the game has them. */
async function onFoot (client, yaw, ms, random) {
  let at = client.position()
  let fall = 0
  const start = Date.now()
  client.inAir(true)
  try {
    for (let n = 1; Date.now() - start < ms; n++) {
      client.alive()
      const put = moved(client, at)
      if (put) { at = put; fall = 0 }
      const ground = stands(client, at)
      if (ground && fall <= 0) fall = 0
      const way = flat(yaw)
      const ahead = { x: at.x + way.x * 0.21, y: at.y, z: at.z + way.z * 0.21 }
      let next = at
      if (fits(client, ahead)) next = ahead
      else if (ground && fits(client, { ...ahead, y: at.y + 1 }) && fits(client, { ...at, y: at.y + 1.2 })) fall = 0.42
      else if (ground) yaw += 60 + random() * 120
      if (!ground || fall > 0) {
        const down = { ...next, y: next.y + fall }
        if (fits(client, down)) next = down
        else if (fall < 0) { next = { ...next, y: Math.floor(next.y + 0.001) }; fall = 0 }
        fall = (fall - 0.08) * 0.98
      }
      at = next
      client.soar({ ...at, yaw, pitch: 0 }, stands(client, at))
      await sleep(Math.max(0, start + n * TICK - Date.now()))
    }
    // Not left hanging in the air.
    for (let n = 0; n < 60 && !stands(client, at); n++) {
      const down = { ...at, y: at.y + fall }
      at = fits(client, down) ? down : { ...at, y: Math.floor(at.y + 0.001) }
      fall = (fall - 0.08) * 0.98
      client.soar({ ...at, yaw, pitch: 0 }, stands(client, at))
      await sleep(TICK)
    }
  } finally { client.inAir(false) }
}
