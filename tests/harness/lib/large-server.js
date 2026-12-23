// What a server with many players, plugins and years behind it sends, in 26.4.1's own format. Every packet
// is one the server sends in ordinary play, as large as such a server makes it. The sizes are measured
// where the comment says so; the others are a guess at what a large server has.
import fs from 'node:fs'
import path from 'node:path'
import { rng } from './synth.js'
import { packetTable, parsePacket, serializePacket } from './protocol.js'
import { capture } from './semantic-prelude.js'
import { loadVersion } from './versions.js'
import { encodeVarInt as varint, frame, splitFrames } from './framing.js'

const V = loadVersion(779)
const list = name => JSON.parse(fs.readFileSync(path.join(V.dataDir, name + '.json'), 'utf8'))
const items = new Map(list('items').map(i => [i.name, i.id]))
const blocks = new Map(list('blocks').map(b => [b.name, b]))
const { u32, int, pick } = rng(779)

const s = value => ({ type: 'string', value })
const compound = value => ({ type: 'compound', value })
const many = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))
const letters = n => many(n, () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'[u32() % 64]).join('')
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const DAY = 'We walked along the river until the evening and found a village with a smith. '

const none = { itemCount: 0 }
const stack = (name, count = 1, components = []) => ({ itemCount: count, itemId: items.get(name), addedComponentCount: components.length, removedComponentCount: 0, components, removeComponents: [] })
const GEAR = ['sword', 'pickaxe', 'axe', 'shovel', 'helmet', 'chestplate', 'leggings', 'boots'].map(n => `netherite_${n}`)
const gear = i => stack(GEAR[i % 8], 1, [
  { type: 'custom_name', data: s(`Old faithful ${i}`) },
  { type: 'lore', data: [s('Forged by a friend'), s('Do not lose it')] },
  { type: 'enchantments', data: { enchantments: many(3, n => ({ id: (i + 7 * n) % 40, level: 1 + n })) } },
  { type: 'damage', data: i }, { type: 'repair_cost', data: 7 }
])
const NAMES = [...items.keys()].filter(n => n !== 'air')
const plain = i => stack(NAMES[i * 13 % NAMES.length], 1 + i % 64)
const box = contents => stack('red_shulker_box', 1, [{ type: 'container', data: { contents: contents.map(({ itemCount, itemId, ...rest }) => ({ itemId, itemCount, ...rest })) } }])
/** A page a player has filled. */
export const page = p => `Page ${p}. ${DAY.repeat(4)}`.slice(0, 290)
// A page has 14 lines of 114 pixels: about 290 letters of English, or 170 of Chinese, which are twice the bytes.
const book = (n, text, letters) => stack('written_book', 1, [{ type: 'written_book_content', data: { rawTitle: `Diary ${n}`, author: 'Refract', generation: 0, pages: many(50, p => ({ content: s(`Day ${p} of ${n}. ${text.repeat(20)}`.slice(0, letters)) })), resolved: true } }])

/** The largest stacks a player has at hand: `[name, stack]`. */
export const LARGE = [
  ['a full box of enchanted gear', box(many(27, i => gear(7000 + i)))],
  ['a full box of blocks', box(many(27, i => plain(7000 + i)))],
  ['a written book of 50 pages', book(1, DAY, 290)],
  ['a book of 100 pages being written', stack('writable_book', 1, [{ type: 'writable_book_content', data: { pages: many(100, p => ({ content: page(p) })) } }])],
  ['an enchanted sword', gear(7000)]
]

/** 24 sections of a hilly world: stone with ores below, a few dozen states in each up to the ground, air above. */
function hills () {
  const states = [...blocks.values()].filter(b => /stone$|_ore$|dirt|grass_block|gravel|_log$|_leaves$|water|andesite|granite|diorite|tuff|short_grass/.test(b.name)).map(b => b.defaultState)
  const container = (size, bits, palette) => {
    const perLong = Math.floor(64 / bits); const longs = Buffer.alloc(8 * Math.ceil(size / perLong))
    for (let at = 0; at < longs.length; at += 8) {
      let word = 0n
      for (let k = 0; k < perLong; k++) word |= BigInt(u32() % palette.length) << BigInt(k * bits)
      longs.writeBigUInt64BE(word, at)
    }
    return Buffer.concat([Buffer.from([bits]), varint(palette.length), ...palette.map(varint), longs])
  }
  return Buffer.concat(many(24, y => y < 12
    ? Buffer.concat([Buffer.from([16, 0, 0, 0]), container(4096, 5, many(30, () => pick(states))), Buffer.from([0]), varint(1)])
    : Buffer.concat([Buffer.alloc(4), Buffer.from([0]), varint(0), Buffer.from([0]), varint(1)])))
}

/** A biome with everything a data pack can say of one: colours, music, sounds and particles. */
const biome = i => {
  const n = (type, value) => ({ type, value })
  const sound = name => s(`pack:ambient.biome_${i}.${name}`)
  return compound({
    has_precipitation: n('byte', i % 2), temperature: n('float', 0.5), downfall: n('float', 0.25),
    effects: compound({ water_color: s('#102030') }),
    attributes: compound({
      'minecraft:visual/sky_color': s('#405060'),
      'minecraft:visual/fog_color': s('#708090'),
      'minecraft:audio/background_music': compound({ default: compound({ sound: sound('music'), min_delay: n('int', 100), max_delay: n('int', 200) }) }),
      'minecraft:audio/ambient_sounds': compound({
        loop: sound('loop'),
        mood: compound({ sound: sound('mood'), tick_delay: n('int', 100), block_search_extent: n('int', 4), offset: n('double', 1) }),
        additions: compound({ sound: sound('additions'), tick_chance: n('double', 0.5) })
      })
    })
  })
}

const NONE = { add_player: false, initialize_chat: false, update_game_mode: false, update_listed: false, update_latency: false, update_display_name: false, update_hat: false, update_list_order: false }

/**
 * `{ join, cases }`: the frames of a join up to the game, and `[{ name, often, frames }]`. `often` is for what
 * comes many times a minute; the rest comes with a join, a window or a new place. `stay` is a player who walks on: `rounds` times a
 * new chunk and an animal with it. What lies more than 40 chunks behind the server takes away, as one does.
 */
export function largeServer () {
  const { out, configuration } = capture()
  // A data pack for the world brings about a hundred biomes of its own.
  const biomes = out.findIndex(p => p.includes('worldgen/biome'))
  const { data } = parsePacket(V, 'configuration', 'toClient', out[biomes])
  data.entries.push(...many(120, i => ({ key: `pack:biome_${i}`, value: biome(i) })))
  out[biomes] = serializePacket(V, 'configuration', 'toClient', 'registry_data', data)
  const table = packetTable(V, 'play', 'toClient')
  const frames = splitFrames(Buffer.concat(out.map(payload => frame(payload))))
  const ofCapture = name => {
    const id = table.byName.get(name)
    return parsePacket(V, 'play', 'toClient', frames.find((f, i) => i >= configuration && f.id === id).payload).data
  }
  const cases = []
  const add = (name, often, ...packets) => cases.push({ name, often, frames: packets.map(([packet, fields]) => frame(serializePacket(V, 'play', 'toClient', packet, fields))) })

  const everybody = Object.fromEntries(Object.keys(NONE).map(k => [k, k !== 'initialize_chat']))
  add('200 players in the tab list, with skins', false, ['player_info', { action: everybody, data: many(200, i => ({ uuid: uuid(i), player: { name: `Player${i}`, properties: [{ name: 'textures', value: letters(480), signature: letters(684) }] }, gamemode: 0, listed: 1, latency: 40 + i % 100, displayName: compound({ text: s(''), extra: { type: 'list', value: compoundList([{ text: s('[Member] '), color: s('gold') }, { text: s(`Player${i}`), color: s('white') }]) } }), listPriority: 0, showHat: true })) }])
  add('the latency of 200 players', true, ['player_info', { action: { ...NONE, update_latency: true }, data: many(200, i => ({ uuid: uuid(i), latency: 50 })) }])

  // Everything the game counts of blocks, items and mobs, each once.
  const counted = [[0, blocks.size], [1, items.size], [2, items.size], [3, items.size], [4, items.size], [5, items.size]].flatMap(([categoryId, n]) => many(n, statisticId => ({ categoryId, statisticId, value: 12345 })))
  add(`${counted.length.toLocaleString('en')} statistics`, false, ['statistics', { entries: counted }])
  add('a whole map', true, ['map', { itemDamage: 1, scale: 0, locked: false, icons: many(20, i => ({ type: i % 30, x: i, z: i, direction: 0 })), columns: 128, rows: 128, x: 0, y: 0, data: Buffer.from(many(16384, i => (i * 7) % 248)) }])

  const word = () => ({ flags: flags(2, 1, 1), children: [], extraNodeData: { name: 'args', parser: 'brigadier:string', properties: 'GREEDY_PHRASE', suggestionType: { type: 'minecraft:ask_server' } } })
  const literal = (name, children) => ({ flags: flags(1, 0, 1), children, extraNodeData: { name } })
  // An operator's own tree in 26.4.1 has 2,582 nodes; the plugins' commands come on top.
  const tree = plugins => {
    const nodes = [{ flags: flags(0, 0, 0), children: [] }]
    const put = node => nodes.push(node) - 1
    for (let i = 0; i < 80; i++) {
      const parts = many(8, k => put(literal(`part${k}`, [put({ flags: flags(2, 0, 1), children: [], extraNodeData: k % 2 ? { name: 'count', parser: 'brigadier:integer', properties: { flags: { unused: 0, max_present: 0, min_present: 1 }, min: 0 } } : { name: 'targets', parser: 'minecraft:entity', properties: { unused: 0, onlyAllowPlayers: 0, onlyAllowEntities: 0 } } }), put(literal('more', [])), put(literal('again', []))])))
      nodes[0].children.push(put(literal(`command${i}`, parts)))
    }
    for (let i = 0; i < plugins; i++) nodes[0].children.push(put(literal(`${i % 2 ? 'someplugin:' : ''}plugin${i}`, [put(word())])))
    return ['declare_commands', { nodes, rootIndex: 0 }]
  }
  add('an operator\'s commands with 250 of plugins', false, tree(250))
  add('an operator\'s commands with 1,000 of plugins', false, tree(1000))
  add('1,700 completions', true, ['tab_complete', { transactionId: 1, start: 6, length: 0, matches: many(1700, i => ({ match: `minecraft:${NAMES[i % NAMES.length]}` })) }])

  const window = stacks => [['open_window', { windowId: 3, inventoryType: stacks.length > 80 ? 5 : 2, windowTitle: s('Storage') }], ['window_items', { windowId: 3, stateId: 1, items: stacks, carriedItem: none }], ['close_window', { windowId: 3 }]]
  const filled = (n, slots, fn) => window(many(slots, i => i < n ? fn(i) : none))
  const chest = 63; const double = 90
  add('a double chest and an inventory of full boxes', false, ...filled(81, double, n => box(many(27, i => gear(n * 27 + i)))))
  add('a double chest and an inventory of boxes of blocks', false, ...filled(81, double, n => box(many(27, i => plain(n * 27 + i)))))
  add('a full box in a slot', true, ['set_slot', { windowId: 0, stateId: 1, slot: 20, item: box(many(27, i => gear(9000 + i))) }])
  add('a chest and an inventory of enchanted gear', false, ...filled(chest, chest, i => gear(3000 + i)))
  add('a chest and an inventory of blocks', false, ...filled(chest, chest, i => plain(5000 + i)))
  add('a chest with 27 books of 50 pages', false, ...filled(27, chest, i => book(i, DAY, 290)))
  add('a chest with 27 Chinese books of 50 pages', false, ...filled(27, chest, i => book(i, '今天我们去了山上的矿洞，', 170)))
  add('an enchanted item in a slot', true, ['set_slot', { windowId: 0, stateId: 1, slot: 21, item: gear(9999) }])

  const chunk = { ...ofCapture('map_chunk'), chunkData: hills(), blockEntities: [] }
  const inChunk = (type, n, nbt) => many(n, i => ({ x: i % 16, z: Math.floor(i / 16) % 16, y: 80 + Math.floor(i / 256), type, nbtData: compound(nbt(i)) }))
  const line = (...texts) => compound({ messages: { type: 'list', value: { type: 'string', value: texts } }, color: s('black'), has_glowing_text: { type: 'byte', value: 0 } })
  add('a chunk of hills', true, ['map_chunk', { ...chunk, x: 4, z: 4 }])
  add('a chunk with 256 signs', false, ['map_chunk', { ...chunk, x: 5, z: 4, blockEntities: inChunk(7, 256, i => ({ front_text: line(`Shop ${i}`, 'Buy 64 for 10', 'Stone bricks', 'Refract'), back_text: line('', '', '', ''), is_waxed: { type: 'byte', value: 0 } })) }])
  add('a chunk with 150 heads', false, ['map_chunk', { ...chunk, x: 6, z: 4, blockEntities: inChunk(16, 150, i => ({ profile: compound({ name: s(`Head${i}`), id: { type: 'intArray', value: [1, 2, 3, i] }, properties: { type: 'list', value: compoundList([{ name: s('textures'), value: s(letters(400)) }]) } }) })) }])
  add('4,096 changed blocks', true, ['multi_block_change', { chunkCoordinates: { x: 4, z: 4, y: 4 }, records: many(4096, i => (blocks.get(i % 2 ? 'oak_planks' : 'deepslate_bricks').defaultState << 12) | i) }])

  // Vanilla has 130 with a picture and 1,790 for recipes.
  const recipes = many(1790, i => ({ key: `minecraft:recipes/building_blocks/recipe_${i}`, value: { parentId: 'minecraft:recipes/root', requirements: [['has_the_recipe', 'has_material']], sendsTelemtryData: false }, xCord: 0, yCord: 0 }))
  const shown = many(130, i => ({ key: `minecraft:story/step_${i}`, value: { ...i && { parentId: `minecraft:story/step_${i - 1}` }, displayData: { title: compound({ translate: s(`advancements.story.step_${i}.title`) }), description: compound({ translate: s(`advancements.story.step_${i}.description`) }), icon: plain(i), frameType: 0, flags: { unused: 0, hidden: 0, show_toast: 1, has_background_texture: 0 } }, requirements: [['done']], sendsTelemtryData: true }, xCord: i, yCord: 0 }))
  const all = [...shown, ...recipes]
  // The client hears of them in pieces, which leave with the packets after it.
  add('every advancement and recipe of vanilla', false, ['advancements', { reset: true, advancementMapping: all, identifiers: [], progressMapping: all.map(a => ({ key: a.key, value: a.value.requirements[0].map(criterionIdentifier => ({ criterionIdentifier, criterionProgress: [418, 5] })) })), showAdvancements: false }], ...many(200, i => ['keep_alive', { keepAliveId: [0, i] }]))

  const send = (packet, fields) => frame(serializePacket(V, 'play', 'toClient', packet, fields))
  const stay = rounds => many(rounds, i => [
    send('map_chunk', { ...chunk, x: 10 + i, z: 4 }),
    send('spawn_entity', { entityId: 5000 + i, objectUUID: uuid(5000 + i), type: 'cow', x: 8, y: 80, z: 8, velocity: { x: 0, y: 0, z: 0 }, pitch: 0, yaw: 0, headPitch: 0, objectData: 0 }),
    ...i < 40 ? [] : [send('unload_chunk', { chunkX: 10 + i - 40, chunkZ: 4 }), send('entity_destroy', { entityIds: [5000 + i - 40] })]
  ]).flat()
  return { join: out.map(payload => frame(payload)), cases, stay }
}

const flags = (type, suggests, runs) => ({ unused: 0, allows_restricted: 0, has_custom_suggestions: suggests, has_redirect_node: 0, has_command: runs, command_node_type: type })
const compoundList = value => ({ type: 'compound', value })
