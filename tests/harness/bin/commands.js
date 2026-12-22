// Sends every argument a command of 26.4.1 can have through the whole chain to every client with a
// tree of commands, and reads what comes out as strictly as the game does. Servers have plugins with
// commands of their own, so vanilla's own tree is not enough. "Every argument" in docs/dev/TESTING.md.
import { encodeVarInt, framePacket, splitFrames } from '../lib/framing.js'
import { packetTable, parsePacket } from '../lib/protocol.js'
import { translate } from '../lib/sweep.js'
import { parsersOf, unreadable } from '../lib/survival/command-tree.js'
import { loadVersion, PROTOCOLS, toProtocol } from '../lib/versions.js'

const [xlate, ...clients] = process.argv.slice(2)
if (!xlate) throw new Error('usage: commands.js path/to/xlate [clients ...]')

const text = s => Buffer.concat([encodeVarInt(Buffer.byteLength(s)), Buffer.from(s)])
const byte = (...n) => Buffer.from(n)
const bounds = size => Buffer.concat([byte(3), Buffer.alloc(size), Buffer.alloc(size, 1)])
// No client is sent the first three, and the last is a plugin's own.
const UNKNOWN = ['minecraft:advancement', 'minecraft:recipe', 'minecraft:worldgen/structure', 'shop:things']
const registries = [...UNKNOWN, 'minecraft:entity_type', 'minecraft:mob_effect'].map(text)
// What follows a parser of 26.4.1, in each form; the others have nothing.
const FORMS = {
  integer: [byte(0), bounds(4)], float: [byte(0), bounds(4)], long: [byte(0), bounds(8)], double: [byte(0), bounds(8)],
  time: [byte(0), bounds(4)], entity: [0, 1, 2, 3].map(n => byte(n)), score_holder: [byte(0), byte(1)], vec2: [byte(0), byte(1)], vec3: [byte(0), byte(1)],
  pattern: [Buffer.concat([text('[a-z]+'), byte(0)])],
  resource: registries, resource_or_tag: registries, resource_selector: registries,
  ...Object.fromEntries(['context_float_provider', 'context_int_provider', 'loot_modifier', 'loot_predicate', 'loot_table', 'slot_source'].map(n => [n, [byte(0)]]))
}
// None, each kind the game has, and one it doesn't.
const SUGGESTIONS = [null, byte(0), byte(1), byte(2), byte(3), Buffer.concat([byte(4, 2), text('one'), text('two')]), byte(9)]

const native = loadVersion(779)
const PARSERS = Object.values(JSON.stringify(native.protocolJson.types.command_node).match(/"name":"parser","type":\["mapper",.*?"mappings":(\{.*?\})/).slice(1).map(JSON.parse)[0]).map(n => n.replace('minecraft:', ''))

const nodes = []
const sent = []
PARSERS.forEach((parser, id) => {
  for (const form of FORMS[parser] ?? [Buffer.alloc(0)]) {
    for (const suggestion of SUGGESTIONS) {
      // At the end of a command, and with a word after it.
      for (const more of [false, true]) {
        const name = `${parser}-${nodes.length}`
        sent.push({ name, parser })
        nodes.push(Buffer.concat([byte(0x06 | (suggestion ? 0x10 : 0)), more ? byte(1, 1) : byte(0), text(name), encodeVarInt(id), form, suggestion ?? Buffer.alloc(0)]))
      }
    }
  }
})
const packet = packetTable(native, 'play', 'toClient').byName.get('declare_commands')
const first = 2
const root = Buffer.concat([byte(0), encodeVarInt(nodes.length), ...nodes.map((_, i) => encodeVarInt(first + i))])
// A tree goes down a few steps in each call (`pipeline.IN_STAGES`), so the keep-alives behind it take it further.
const alive = framePacket(packetTable(native, 'play', 'toClient').byName.get('keep_alive'), Buffer.alloc(8))
const input = Buffer.concat([framePacket(packet, Buffer.concat([encodeVarInt(first + nodes.length), root, Buffer.concat([byte(5, 0), text('more')]), ...nodes, byte(0)])), ...Array(64).fill(alive)])

// The same parser under the name each version has for it.
const SAME = { bool: 'brigadier:bool', integer: 'brigadier:integer', long: 'brigadier:long', float: 'brigadier:float', double: 'brigadier:double', word: 'brigadier:string', quoted_string: 'brigadier:string', greedy_string: 'brigadier:string', team_color: 'minecraft:color', nbt: 'minecraft:nbt_compound_tag' }

for (const protocol of (clients.length ? clients.map(toProtocol) : PROTOCOLS).filter(p => p >= 393 && p < 779)) {
  const version = loadVersion(protocol)
  const got = splitFrames(translate(xlate, protocol, input)).map(f => parsePacket(version, 'play', 'toClient', f.payload))
  const trees = got.filter(p => p.name !== 'keep_alive')
  if (trees.length !== 1) throw new Error(`${protocol}: expected one packet beside the keep-alives, got ${trees.length}`)
  const { name, data, consumed, error } = trees[0]
  if (name !== 'declare_commands' || !consumed) throw new Error(`${protocol}: ${error || `${name}, not all of it read`}`)
  const errors = unreadable(protocol, data)
  // Before 1.21.6 a dialog is answered with `/refract answer <answer>`, three nodes the server doesn't have.
  const all = nodes.length + first + (protocol < 771 ? 3 : 0)
  if (data.nodes.length !== all) errors.push(`${data.nodes.length} nodes instead of ${all}`)
  const known = parsersOf(protocol) ?? new Set(Object.values(JSON.stringify(version.protocolJson.types.command_node).match(/"name":"parser","type":\["mapper",.*?"mappings":(\{.*?\})/).slice(1).map(JSON.parse)[0]))
  const standIns = new Set()
  sent.forEach(({ name, parser }, i) => {
    const got = data.nodes[first + i]?.extraNodeData
    if (got?.name !== name) return errors.push(`${name} came as ${got?.name}`)
    if (typeof got.parser !== 'string') errors.push(`${name} has the parser number ${got.parser}, which this version lacks`)
    const names = [`minecraft:${parser}`, SAME[parser]]
    if (names.includes(got.parser)) return
    // A registry the client lacks is why these three may be another although the version has them.
    const why = /^resource(?:_or_tag|_selector)?$/.test(parser) && UNKNOWN.includes(got.properties?.registry ?? 'shop:things')
    if (names.some(n => known.has(n)) && !why) errors.push(`${name} came as ${got.parser}, and the version has its own`)
    standIns.add(parser)
  })
  if (errors.length) {
    console.error(protocol, errors.length, JSON.stringify(errors.slice(0, 8)))
    process.exitCode = 1
  } else console.log(protocol, `${PARSERS.length} arguments in ${nodes.length} forms, stand-ins for`, [...standIns].join(' '))
}
