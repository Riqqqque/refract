// A player who has the pack with the newer textures walks through a town that is built of newer blocks: stairs, fences and walls that the
// client has a stand-in for, with displays over the nearest (docs/dev/LEGACY_TEXTURES.md, "Displays over a stand-in").
import { shownOn } from '../../../tools/textures/shown.js'
import { both, joined } from './item-sweep.js'
import { encodeVarInt as varint } from './framing.js'
import { parsePacket, packetTable, serializePacket } from './protocol.js'
import { capture } from './semantic-prelude.js'
import { rng } from './synth.js'
import { loadVersion } from './versions.js'

const V = loadVersion(779)
/** Refract's own, by its UUID. */
export const PACK = '5e7a0c1b-6f2d-4e83-a4d3-82e1b0c59467'
/** Where the client is told to get the pack from. Nobody fetches it here. */
export const PACK_URL = 'http://127.0.0.1:1/newer.zip'
const [ACCEPTED, LOADED] = [3, 0]
/** How far the player goes in a tick: a sprint. */
const STEP = 0.28
const many = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))

/** The blocks of a chunk of the town, for sections -4 to 19: ground up to y 63, houses in the next 48 blocks, and air. One block in `every` is a newer one. */
function houses (states, every, random) {
  const palette = [0, 1, ...states]
  const section = pick => {
    const longs = Buffer.alloc(8 * Math.ceil(4096 / 12))
    for (let at = 0; at < longs.length; at += 8) {
      let word = 0n
      for (let k = 0; k < 12; k++) word |= BigInt(pick()) << BigInt(5 * k)
      longs.writeBigUInt64BE(word, at)
    }
    return Buffer.concat([Buffer.from([16, 0, 0, 0, 5]), varint(palette.length), ...palette.map(varint), longs])
  }
  const same = state => Buffer.concat([Buffer.from(state ? [16, 0, 0, 0, 0] : [0, 0, 0, 0, 0]), varint(state)])
  const biome = Buffer.from([0, 1])
  return Buffer.concat(many(24, i => Buffer.concat([
    i < 8 ? same(1) : i < 11 ? section(() => random.u32() % every ? random.u32() % 3 ? 0 : 1 : 2 + random.u32() % states.length) : same(0),
    biome
  ])))
}

/**
 * The session for xlate's `--bound both` and `--pack`, on `protocol`: `{ input, parts, ticks }`, or null where no block has displays. `parts`
 * is `[{ name, from, to }]`, with the numbers of the packets in the input. One in `every` blocks of the houses is a newer one, `ticks` is how
 * long the player walks, and the chunks go `radius` far from where they start.
 */
export function town (protocol, { every = 8, ticks = 200, radius = 3 } = {}) {
  const { coats } = shownOn(protocol)
  if (!coats.length) return null
  const random = rng(454)
  const states = many(24, () => { const c = coats[random.u32() % coats.length]; return c.first + c.states.findIndex(models => models.length) })
  const own = loadVersion(protocol)
  const packets = []
  const parts = []
  const server = (name, fields) => packets.push([0, serializePacket(V, 'play', 'toClient', name, fields)])
  const player = (name, fields) => packets.push([1, serializePacket(own, 'play', 'toServer', name, fields)])
  const part = (name, make) => { const from = packets.length; make(); parts.push({ name, from, to: packets.length }) }
  const quiet = n => { for (let i = 0; i < n; i++) server('keep_alive', { keepAliveId: [0, i] }) }

  packets.push(...joined(protocol))
  const { out, configuration } = capture()
  const chunkId = packetTable(V, 'play', 'toClient').byName.get('map_chunk')
  const chunk = { ...parsePacket(V, 'play', 'toClient', out.slice(configuration).find(p => p[0] === chunkId)).data, blockEntities: [] }
  const place = { x: 8.5, y: 72, z: 8.5 }
  server('position', { teleportId: 1, ...place, dx: 0, dy: 0, dz: 0, yaw: 0, pitch: 0, flags: 0 })
  // Up to 1.16.5 the lowest block of a world, here 64 below 0, is at 0.
  const lift = protocol < 755 ? 64 : 0
  const step = () => player('position', { ...place, y: place.y + lift, onGround: true, flags: { onGround: true, hasHorizontalCollision: false } })
  step()
  const load = (x, z) => server('map_chunk', { ...chunk, x, z, chunkData: houses(states, every, random) })
  // The world is held back from here until the player has said what became of the pack.
  server('chunk_batch_start', {})
  for (const result of [ACCEPTED, LOADED]) player('resource_pack_receive', { hash: '0'.repeat(40), uuid: PACK, result })
  part('the town comes', () => {
    for (let x = -radius; x <= radius; x++) for (let z = -radius; z <= radius; z++) load(x, z)
    server('chunk_batch_finished', { batchSize: (2 * radius + 1) ** 2 })
  })
  part('its displays come', () => quiet(100))
  part('a walk', () => {
    for (let i = 0; i < ticks; i++) {
      place.x += STEP
      step()
      server('keep_alive', { keepAliveId: [1, i] })
    }
  })
  part('a changed block', () => {
    server('block_change', { location: { x: Math.floor(place.x) + 2, y: 73, z: 8 }, type: states[0] })
    quiet(2)
  })
  return { input: Buffer.concat(packets.map(([way, payload]) => both(way, payload))), parts, ticks }
}
