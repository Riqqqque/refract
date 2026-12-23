// Replay each native block state as a single-block update through the actual plugin engine.
import { blockIndex, properties, stateProblem } from '../lib/accuracy.js'
import { translate } from '../lib/sweep.js'
import { encodeVarInt, framePacket, readVarInt, splitFrames } from '../lib/framing.js'
import { loadVersion, PROTOCOLS, toProtocol } from '../lib/versions.js'
import { packetTable } from '../lib/protocol.js'
import { targetData } from '../lib/registry-audit.js'

const [xlate, ...clients] = process.argv.slice(2)
if (!xlate) throw new Error('usage: block-states.js path/to/xlate [clients ...]')
const server = loadVersion(779)
const registry = targetData(server).blockRows
const source = []
const input = []
const update = packetTable(server, 'play', 'toClient').byName.get('block_change')
for (const block of registry) {
  for (let id = block.minStateId; id <= block.maxStateId; id++) {
    source.push({ name: block.name, id, props: properties(block, id) })
    // Set X to the source ID. Its 26 high bits survive both position layouts,
    // so a missing, duplicate or reordered update cannot pass as another state.
    const position = Buffer.alloc(8)
    position.writeBigUInt64BE((BigInt(id) << 38n) | 20n)
    input.push(framePacket(update, Buffer.concat([position, encodeVarInt(id)])))
  }
}
const stream = Buffer.concat(input)
const air = new Set(['air', 'void_air', 'cave_air'])
// 1.17 (755) brought the block that gives light and can't be seen. A game without it gets nothing at all, or the water it is in.
const isAir = (protocol, { name, props }) =>
  air.has(name) || (name === 'light' && protocol < 755 && props.waterlogged !== 'true')
const protocols = clients.length ? clients.map(toProtocol) : PROTOCOLS
for (const protocol of protocols) {
  const version = loadVersion(protocol)
  const { states, airStates, blockRows } = targetData(version)
  const indexById = blockIndex(protocol, blockRows)
  const packet = packetTable(version, 'play', 'toClient').byName.get('block_change')
  const output = translate(xlate, protocol, stream)
  // Numeric clients get extra tile updates for flower pots, banners and skulls.
  const tile = packetTable(version, 'play', 'toClient').byName.get('tile_entity_data')
  const frames = splitFrames(output).filter(p => p.id !== tile)
  if (frames.length !== source.length) throw new Error(protocol + ': expected ' + source.length + ' updates, got ' + frames.length)
  const errors = []
  for (const [index, p] of frames.entries()) {
    const offset = p.idSize + 8 // packed position
    const state = readVarInt(p.payload, offset)
    if (p.id !== packet || !state || offset + state.size !== p.payload.length) throw new Error('Malformed update for ' + protocol)
    const { name, id } = source[index]
    const x = Number(p.payload.readBigUInt64BE(p.idSize) >> 38n)
    if (x !== id) throw new Error(`Protocol ${protocol} sent X=${x} for state ${id}`)
    const target = indexById.states.get(state.value)
    const problem = stateProblem(protocol, source[index], target, indexById.names)
    if (problem || !states.has(state.value) || airStates.has(state.value) !== isAir(protocol, source[index])) {
      errors.push({ protocol, name, id, target: state.value, actual: target?.name, problem: problem || 'air mismatch' })
    }
  }
  if (errors.length) {
    console.error(protocol, errors.length, JSON.stringify(errors.slice(0, 3)))
    process.exitCode = 1
  } else console.log(protocol, frames.length, 'PASS')
}
