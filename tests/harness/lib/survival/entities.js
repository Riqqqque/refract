// Entities for the stages that need them: put there by the server, found on the client by where they
// appear, and hit with the packets that version's own client sends.
import { parseSnbt } from './snbt.js'

/** 1.8 counts places in 1/32 of a block. */
const unit = protocol => protocol === 47 ? 32 : 1

/** Collects every packet the client gets, from now until `stop`. */
export function listen (client) {
  const packets = []
  client.observe = function (name, data) {
    packets.push({ at: Date.now(), name, data })
    return Object.getPrototypeOf(this).observe.call(this, name, data)
  }
  return {
    packets,
    since: (at, re) => packets.filter(p => p.at >= at && re.test(p.name)),
    stop () { delete client.observe }
  }
}

/** A value of a server entity, or null if there is none. */
export async function entityData (server, selector, path) {
  const hit = (await server.ask(`data get entity ${selector} ${path}`)).map(l => /has the following entity data: (.*)$/.exec(l)).find(Boolean)
  return hit ? parseSnbt(hit[1]) : null
}

let serial = 0

/**
 * Puts a creature that stands still at `x z` and waits for the client to have it. It drops nothing
 * when it dies: a drop spawns at the same place, and could be taken for the next creature there.
 */
export async function summon (ctx, heard, type, { x, y = -60, z, nbt = '' }) {
  const tag = `s${++serial}`
  const start = Date.now()
  await ctx.server.order(`summon minecraft:${type} ${x} ${y} ${z} {Tags:["${tag}"],NoAI:1b,Silent:1b,PersistenceRequired:1b,DeathLootTable:"minecraft:empty"${nbt}}`)
  const k = unit(ctx.protocol)
  // From 1.21.5 on an experience orb comes in the same packet, and the animal killed before may drop one here.
  const near = p => Math.hypot(p.data.x / k - x, p.data.z / k - z) < 0.1 && typeOf(ctx.client, p.data.entityId) !== 'experienceorb'
  const seen = await ctx.until(() => heard.since(start, /^spawn_entity(_living)?$/).find(near), 2000)
  if (!seen) throw new Error(`the ${type} at ${x} ${z} never reached the client`)
  const selector = `@e[tag=${tag},limit=1]`
  return { type, id: seen.data.entityId, selector, health: () => entityData(ctx.server, selector, 'Health') }
}

/** What the client takes entity `id` for, in small letters and without underscores ('undefined' if it doesn't know it). */
export const typeOf = (client, id) => String(client.bot ? client.bot.entities[id]?.name : client.world.mobs.get(id)?.kind?.name).toLowerCase().replaceAll('_', '')

/** What a game draws no hearts or smoke for, whatever the server says of it by a number. */
const COLD = ['bat', 'vex', 'squid', 'silverfish', 'salmon', 'cod']

/**
 * Whether the client has shown since `at` that `mob` is in love (18), tamed (7) or refuses to be (6): by the server's
 * number, if its game has hearts for what it takes the mob for, or by particles around it.
 */
export function moodShown (ctx, heard, mob, { x, z }, at, numbers = [18]) {
  const told = heard.since(at, /^entity_status$/).some(({ data }) => data.entityId === mob.id && numbers.includes(data.entityStatus))
  const cloud = heard.since(at, /^world_particles$/).some(({ data }) => Math.hypot(data.x - x, data.z - z) < 0.5 && [3, 7].includes(data.particles ?? data.amount ?? data.count))
  return cloud || (told && !COLD.includes(typeOf(ctx.client, mob.id)))
}

/** One swing of the main arm, as the client tells of it. From 26.3 on that is a punch. */
export function swing (client) {
  if (client.wire) client.wire.write('arm_animation', { hand: 0 })
  else client.wave()
}

/**
 * One left click on an entity, in the order the client sends it: 1.8 swings the arm first, every
 * later version hits first (`Minecraft.startAttack` and its counterpart in the 1.8.9 jar).
 */
export function hit (client, id) {
  const types = client.version?.protocolJson.play.toServer.types
  const send = (name, fields) => client.wire ? client.wire.write(name, fields) : client.send(name, fields)
  const own = types ? Boolean(types.packet_attack) : client.protocol >= 775
  const attack = () => own ? send('attack', { entityId: id }) : send('use_entity', { target: id, mouse: 1, sneaking: false })
  if (client.protocol === 47) { swing(client); attack() } else { attack(); swing(client) }
}
