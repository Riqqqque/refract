// Modern chunk sections have two counts, followed by blocks and biomes.
// The long arrays have implicit lengths. No value straddles a long.
import fs from 'node:fs'
import path from 'node:path'
import { readVarInt } from './framing.js'

export function decodeColumn (buf, protocol, height) {
  let offset = 0
  function integer () {
    const n = readVarInt(buf, offset)
    if (!n || n.value < 0) throw new Error('bad palette VarInt')
    offset += n.size
    return n.value
  }
  function container (count, indirectMax) {
    const bits = buf.readUInt8(offset++)
    if (bits === 0) {
      const value = integer()
      return () => value
    }
    if (bits > 16) throw new Error('invalid palette width ' + bits)
    let palette
    if (bits <= indirectMax) {
      const length = integer()
      if (!length || length > (1 << bits)) throw new Error('invalid palette length ' + length)
      palette = Array.from({ length }, integer)
    }
    const perLong = Math.floor(64 / bits)
    const start = offset
    offset += Math.ceil(count / perLong) * 8
    if (offset > buf.length) throw new Error('truncated palette data')
    return index => {
      const word = buf.readBigUInt64BE(start + 8 * Math.floor(index / perLong))
      const value = Number((word >> BigInt((index % perLong) * bits)) & BigInt((1 << bits) - 1))
      if (!palette) return value
      if (value >= palette.length) throw new Error('invalid palette index ' + value)
      return palette[value]
    }
  }
  const sections = []
  const biomes = []
  for (let y = 0; y < height; y += 16) {
    if (buf.readUInt16BE(offset) > 4096 || buf.readUInt16BE(offset + 2) > 4096) throw new Error('invalid section counts')
    offset += 4
    sections.push(container(4096, 8))
    biomes.push(protocol >= 778 ? container(4096, 8) : container(64, 3))
  }
  if (offset !== buf.length) throw new Error(`${buf.length - offset} extra chunk bytes`)
  const index = (x, y, z) => (y & 15) << 8 | (z & 15) << 4 | (x & 15)
  const column = (x, y, z) => sections[y >> 4](index(x, y, z))
  column.biome = (x, y, z) => biomes[y >> 4](protocol >= 778
    ? index(x, y, z)
    : ((y & 12) << 2) | (z & 12) | ((x & 15) >> 2))
  return column
}

export const key = p => [p.x, p.y, p.z].join(',')
export const chunk = p => [Math.floor(p.x / 16), Math.floor(p.z / 16)].join(',')

export class World {
  constructor (version) {
    this.protocol = version.protocol
    const registry = name => JSON.parse(fs.readFileSync(path.join(version.dataDir, name + '.json'), 'utf8'))
    this.blocks = []
    for (const b of registry('blocks')) {
      for (let id = b.minStateId; id <= b.maxStateId; ++id) this.blocks[id] = b.name
    }
    this.items = new Map(registry('items').map(i => [i.name, i.id]))
    this.entities = new Map(registry('entities').map(e => [e.id, e]))
    this.columns = new Map()
    this.changes = new Map()
    this.tiles = new Map()
    this.mobs = new Map()
    this.batches = 0
    this.viewMoves = 0
  }

  block (pos) {
    const column = this.columns.get(chunk(pos))
    if (!column || pos.y < this.minY || pos.y >= this.minY + this.height) return
    const state = this.changes.get(key(pos)) ?? column(pos.x, pos.y - this.minY, pos.z)
    if (!this.blocks[state]) throw new Error('unknown block state ' + state)
    return this.blocks[state]
  }

  observe (name, data) {
    switch (name) {
      case 'registry_data':
        if (data.id === 'minecraft:worldgen/biome') this.biomes = data.entries.map(e => e.key.replace(/^minecraft:/, ''))
        if (data.id === 'minecraft:dimension_type') this.dimensions = data.entries
        if (data.id === 'minecraft:world_clock') this.clock = data.entries.findIndex(e => e.key === 'minecraft:overworld')
        break
      case 'login':
      case 'respawn': {
        const state = data.worldState
        const type = this.dimensions[state.dimension]?.value?.value
        this.minY = type?.min_y?.value
        this.height = type?.height?.value
        if (!Number.isInteger(this.minY) || !Number.isInteger(this.height) || this.height <= 0 || this.height % 16) {
          throw new Error('missing dimension geometry for ' + state.name)
        }
        // A login starts a new world, also after one of the same name: a proxy's next server has its own.
        if (name === 'login' || this.dimension !== state.name) {
          this.columns.clear()
          this.changes.clear()
          this.tiles.clear()
          this.batches = 0
          this.view = null
        }
        this.dimension = state.name
        this.mobs.clear()
        break
      }
      case 'update_view_position':
        this.view = [data.chunkX, data.chunkZ].join(',')
        this.viewMoves++
        break
      case 'map_chunk':
      case 'unload_chunk': {
        const id = [data.x ?? data.chunkX, data.z ?? data.chunkZ].join(',')
        for (const map of [this.changes, this.tiles]) {
          for (const k of map.keys()) {
            const [x, , z] = k.split(',')
            if (chunk({ x, z }) === id) map.delete(k)
          }
        }
        if (name === 'unload_chunk') this.columns.delete(id)
        else this.columns.set(id, decodeColumn(data.chunkData, this.protocol, this.height))
        break
      }
      case 'chunk_batch_finished': this.batches++; break
      case 'block_change': this.changes.set(key(data.location), data.type); break
      case 'multi_block_change': {
        const { x, y, z } = data.chunkCoordinates
        for (const n of data.records) {
          const p = { x: x * 16 + ((n >> 8) & 15), y: y * 16 + (n & 15), z: z * 16 + ((n >> 4) & 15) }
          this.changes.set(key(p), n >>> 12)
        }
        break
      }
      case 'tile_entity_data': this.tiles.set(key(data.location), data.nbtData); break
      case 'spawn_entity':
        this.mobs.set(data.entityId, { ...data, kind: this.entities.get(data.type), metadata: new Map() })
        break
      case 'entity_destroy':
        for (const id of data.entityIds) this.mobs.delete(id)
        break
      case 'entity_metadata': {
        const mob = this.mobs.get(data.entityId)
        if (mob) for (const entry of data.metadata) mob.metadata.set(mob.kind?.metadataKeys?.[entry.key], entry.value)
        break
      }
    }
  }
}
