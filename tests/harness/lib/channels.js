// What a game sends a server in plugin channels. Up to 1.12.2 that is a book, a name on the anvil, a trade, the beacon, a command or
// structure block, for which later games have packets, and what mods say as a player joins, under names no later game can read. Since
// then it is the name of the game itself and what its mods say.
import { createRequire } from 'node:module'
import { encodeVarInt } from './framing.js'
import { packetTable, protoFor, serializePacket, written } from './protocol.js'

const t = createRequire(import.meta.url)('prismarine-nbt')
/** The last version that has none of the packets. */
const LAST = 340
/** The first that says it before it is in the world. */
const CONFIGURES = 764
/** The first with dialogs. */
const DIALOGS = 771
const WRITABLE_BOOK = 386
const WRITTEN_BOOK = 387

const int = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b }
const float = n => { const b = Buffer.alloc(4); b.writeFloatBE(n); return b }
const byte = n => Buffer.from([n & 255])
const text = s => { const b = Buffer.from(s); return Buffer.concat([encodeVarInt(b.length), b]) }
const words = n => 'Wide words '.repeat(n).slice(0, n)

/** `[channel, what, content]` for what a game since 1.13 says as it joins, and mods in it. */
const greeting = [
  ['minecraft:brand', 'vanilla', text('vanilla')],
  ['minecraft:brand', 'mods', text('fml,forge')],
  ['minecraft:register', 'mods', Buffer.from('fml:handshake\0fabric:registry/sync\0worldedit:cui\0c:version')],
  ['minecraft:register', 'nothing', Buffer.alloc(0)],
  ['minecraft:unregister', 'mods', Buffer.from('worldedit:cui')],
  ['worldedit:cui', 'a version', Buffer.from('v|4')],
  ['c:version', 'numbers', Buffer.from([1, 1])]
]

/** The same for each thing a player of a game up to 1.12.2 can do. */
function said (version) {
  const p = version.protocol
  const book = (id, tag) => written(protoFor(version, 'play', 'toServer'), 'slot', { blockId: id, itemCount: 1, itemDamage: 0, nbtData: t.comp(tag) })
  const pages = list => ({ pages: t.list(t.string(list)) })
  const texts = [['One page'], ['', 'Two', words(255)], Array.from({ length: 50 }, (_, i) => `Page ${i}\n§cred søt ☃`)]
  // The title and the pages of a book that is signed are JSON on 1.8 to 1.8.9 only, where the game writes them itself.
  const signed = list => ({ ...pages(p < 107 ? list.map(s => JSON.stringify({ text: s })) : list), title: t.string('A title of 15 ..'), author: t.string('Someone') })
  const names = ['Blade', '', words(30), '§cRed søt 😀']
  const commands = ['say hi', '', `/say ${words(32000)}`]
  const at = [int(8), int(64), int(-8)]
  const block = (mode, name = 'house', size = 5) => Buffer.concat([...at, byte(1), text(mode), text(name), int(0), int(1), int(0), int(size), int(size), int(size), text('NONE'), text('NONE'), text(''), byte(1), byte(0), byte(1), float(1), encodeVarInt(0)])
  return [
    ['MC|Brand', 'vanilla', text('vanilla')],
    ['MC|Brand', 'mods', text('fml,forge')],
    ['REGISTER', 'mods', Buffer.from('FML|HS\0FML\0FML|MP\0WDL|INIT\0worldedit:cui\0Some Channel')],
    ['WDL|INIT', 'nothing', Buffer.alloc(0)],
    ['FML|HS', 'hello', Buffer.from([1, 2])],
    ['worldedit:cui', 'a version', Buffer.from('v|3')],
    ...names.map(n => ['MC|ItemName', n, text(n)]),
    ...[0, 7].map(n => ['MC|TrSel', n, int(n)]),
    ...[[1, 0], [1, 10], [5, 5], [11, 0]].map(([a, b]) => ['MC|Beacon', `${a} ${b}`, Buffer.concat([int(a), int(b)])]),
    ...texts.flatMap((list, i) => [['MC|BEdit', i, book(WRITABLE_BOOK, pages(list))], ['MC|BSign', i, book(p < 107 ? WRITTEN_BOOK : WRITABLE_BOOK, signed(list))]]),
    ...commands.flatMap(c => [0, 1].map(kind => [p < 107 ? 'MC|AdvCdm' : 'MC|AdvCmd', `${kind} ${c}`, Buffer.concat([byte(kind), ...kind ? [int(5)] : at, text(c), byte(1)])])),
    ...p < 107 ? [] : [
      ...commands.flatMap(c => ['SEQUENCE', 'AUTO', 'REDSTONE'].map(mode => ['MC|AutoCmd', `${mode} ${c}`, Buffer.concat([...at, text(c), byte(1), text(mode), byte(0), byte(1)])])),
      ['MC|PickItem', 12, encodeVarInt(12)],
      ...['SAVE', 'LOAD', 'CORNER', 'DATA'].map(mode => ['MC|Struct', mode, block(mode)]),
      ['MC|Struct', 'without a name', block('SAVE', '')],
      ['MC|Struct', 'with a name later games refuse', block('SAVE', 'My House', 32)]
    ]
  ]
}

/**
 * What a game with dialogs tells the server of a click on a button or a text that asks for it: a name, and what was filled in, or
 * nothing. The schema of the bots lacks the length in front of it.
 */
export function clickPackets (version) {
  if (version.protocol < DIALOGS) return []
  const loads = [['nothing', Buffer.from([0])], ['a text', t.string('søt')], ['a form', t.comp({ name: t.string('Steve'), agree: t.byte(1), size: t.float(3.5) })]]
  return ['configuration', 'play'].flatMap(state => loads.map(([pick, load]) => {
    const body = Buffer.isBuffer(load) ? load : written(protoFor(version, state, 'toServer'), 'anonymousNbt', load)
    const id = encodeVarInt(packetTable(version, state, 'toServer').byName.get('custom_click_action'))
    return { state, packet: 'custom_click_action', at: 'nbt', pick, payload: Buffer.concat([id, text('refract:clicked'), encodeVarInt(body.length), body]) }
  }))
}

/** A packet for each thing a game says in a channel, as `every-value.js` has its cases. */
export function channelPackets (version) {
  const states = version.protocol >= CONFIGURES ? ['configuration', 'play'] : ['play']
  return states.flatMap(state => (version.protocol > LAST ? greeting : said(version)).map(([channel, pick, data]) => ({ state, packet: 'custom_payload', at: channel, pick: String(pick).slice(0, 40), payload: serializePacket(version, state, 'toServer', 'custom_payload', { channel, data }) })))
}
