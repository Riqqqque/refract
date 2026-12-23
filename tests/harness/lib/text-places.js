// Every place in 26.4.1's packets where a text can stand, each as a packet with the text in it.
//
// `missing()` holds the list against the packet layouts, so a new version's new place is not forgotten.
import fs from 'node:fs'
import { serializePacket } from './protocol.js'
import { CASES, tag } from './text-cases.js'
import { loadVersion } from './versions.js'
import { load } from '../../../tools/registries/lists.mjs'

export const NEWEST = 779
const refused = JSON.parse(fs.readFileSync(new URL('../../../tools/texts/refused.json', import.meta.url)))
/** The texts the newest game reads, which its server may send. */
export const SENT = CASES.filter(([name]) => !refused[name]?.includes(NEWEST))
/** All of them in one. */
export const EVERYTHING = tag({ text: '', extra: SENT.map(([, text]) => typeof text === 'string' ? { text } : Array.isArray(text) ? { text: '', extra: text } : text) })
const UUID = '00000000-0000-0001-0000-000000000002'
const entityType = name => load('entity_type').get(NEWEST).list.indexOf(name)
const compound = o => ({ type: 'compound', value: o })
const st = value => ({ type: 'string', value })
const listOf = tags => ({ type: 'list', value: { type: 'compound', value: tags.map(t => t.type === 'compound' ? t.value : { '': t }) } })
const one = { itemCount: 1, itemId: 1 }
const slot = (type, data) => ({ ...one, addedComponentCount: 1, removedComponentCount: 0, components: [{ type, data }], removeComponents: [] })
const inSlot = (type, data) => ['set_slot', { windowId: 0, stateId: 1, slot: 36, item: slot(type, data) }]
const metadata = (entityId, key, type, value) => ['entity_metadata', { entityId, metadata: [{ key, type, value }] }]
const team = (mode, name, prefix, suffix) => ['teams', { team: 'a', mode, name, prefix, suffix, nameTagVisibility: 'always', collisionRule: 'always', color: 1, flags: {}, players: mode === 'add' ? ['Ann'] : undefined }]
const said = t => ({ globalIndex: 0, senderUuid: UUID, index: 0, plainMessage: 'hi', timestamp: 0n, salt: 0n, previousMessages: [], filterType: 0, type: { chatType: 1 }, networkName: t })
const plainName = st('Ann')
const sign = t => { const side = compound({ messages: listOf([t, t, t, t]) }); return compound({ front_text: side, back_text: side }) }

const [DISPLAY, COW] = [77, 78]
const spawn = (entityId, type) => ['play', 'spawn_entity', { entityId, objectUUID: UUID.replace(/.$/, entityId % 10), type: entityType(type), x: 0, y: 64, z: 0, velocity: { x: 0, y: 0, z: 0 }, pitch: 0, yaw: 0, headPitch: 0, objectData: 0 }]

/** What the places stand on: the packets sent before any of them. */
export const BEFORE = [
  spawn(DISPLAY, 'text_display'), spawn(COW, 'cow'),
  ['play', 'player_info', { action: { add_player: true, update_listed: true }, data: [{ uuid: UUID, player: { name: 'Ann', properties: [] }, listed: true }] }]
]

/** `[where, state, packet, its fields]` for the text `t`, a tag, in every place. */
export const places = t => [
  ['the disconnect while configuring', 'configuration', 'disconnect', { reason: t }],
  ['the resource pack prompt while configuring', 'configuration', 'add_resource_pack', { uuid: UUID, url: 'http://127.0.0.1/a.zip', hash: '', forced: false, promptMessage: t }],
  ['a server link while configuring', 'configuration', 'server_links', { links: [{ hasKnownType: false, unknownType: t, link: 'https://a.b' }] }],
  ['a dialog while configuring', 'configuration', 'show_dialog', { dialog: dialog(t) }],
  ['the name of an enchantment', 'configuration', 'registry_data', { id: 'minecraft:enchantment', entries: [{ key: 'my:own', value: compound({ description: t }) }] }],
  ['a dialog of a data pack', 'configuration', 'registry_data', { id: 'minecraft:dialog', entries: [{ key: 'my:own', value: dialog(t) }] }],
  ...[
    ['chat', 'system_chat', { content: t, isActionBar: false }],
    ['the action bar of chat', 'system_chat', { content: t, isActionBar: true }],
    ['the action bar', 'action_bar', { text: t }],
    ['a title', 'set_title_text', { text: t }],
    ['a subtitle', 'set_title_subtitle', { text: t }],
    ['a disconnect', 'kick_disconnect', { reason: t }],
    ['the death screen', 'death_combat_event', { playerId: 1, message: t }],
    ['a boss bar', 'boss_bar', { entityUUID: UUID, action: 0, title: t, health: 1, color: 0, dividers: 0, flags: 0 }],
    ['a boss bar\'s new name', 'boss_bar', { entityUUID: UUID, action: 3, title: t }],
    ['the tab list\'s header and footer', 'playerlist_header', { header: t, footer: t }],
    ['a name in the tab list', 'player_info', { action: { update_display_name: true }, data: [{ uuid: UUID, displayName: t }] }],
    ['a new team', ...team('add', t, t, t)],
    ['a changed team', ...team('change', t, t, t)],
    ['an objective', 'scoreboard_objective', { name: 'o', action: 0, displayText: t, type: 0, number_format: 2, styling: t }],
    ['a changed objective', 'scoreboard_objective', { name: 'o', action: 2, displayText: t, type: 0, number_format: 2, styling: t }],
    ['a score', 'scoreboard_score', { itemName: 'Ann', scoreName: 'o', value: 1, display_name: t, number_format: 2, styling: t }],
    ['a menu\'s title', 'open_window', { windowId: 1, inventoryType: 0, windowTitle: t }],
    ['a player\'s message', 'player_chat', { ...said(t), unsignedChatContent: t, networkTargetName: t }],
    ['a message without a player', 'profileless_chat', { message: t, type: { chatType: 1 }, name: t, target: t }],
    ['the style of a message', 'profileless_chat', { message: plainName, type: { data: { chat: decoration(t), narration: decoration(t) } }, name: plainName }],
    ['a suggestion\'s tooltip', 'tab_complete', { transactionId: 1, start: 0, length: 1, matches: [{ match: 'a', tooltip: t }] }],
    ['a banner on a map', 'map', { itemDamage: 1, scale: 0, locked: false, icons: [{ type: 0, x: 0, z: 0, direction: 0, displayName: t }], columns: 0 }],
    ['the message of the day', 'server_data', { motd: t }],
    ['the resource pack prompt', 'add_resource_pack', { uuid: UUID, url: 'http://127.0.0.1/a.zip', hash: '', forced: false, promptMessage: t }],
    ['a server link', 'server_links', { links: [{ hasKnownType: false, unknownType: t, link: 'https://a.b' }] }],
    ['a dialog', 'show_dialog', { dialog: { data: dialog(t) } }],
    ['a test block', 'test_instance_block_status', { status: t }],
    ['an entity\'s name', ...metadata(COW, 2, 'optional_component', t)],
    ['a text display', ...metadata(DISPLAY, 23, 'component', t)],
    ['a sign', 'tile_entity_data', { location: { x: 0, y: 64, z: 0 }, action: 7, nbtData: sign(t) }],
    ['a named chest\'s data', 'nbt_query_response', { transactionId: 1, nbt: compound({ CustomName: t }) }],
    ['an advancement', 'advancements', advancement(t, { itemId: 1, itemCount: 1, addedComponentCount: 0, removedComponentCount: 0, components: [], removeComponents: [] })],
    ['an advancement\'s icon', 'advancements', advancement(plainName, slot('custom_name', t))],
    ['an item\'s name', ...inSlot('custom_name', t)],
    ['an item\'s own name', ...inSlot('item_name', t)],
    ['an item\'s lore', ...inSlot('lore', [t, t])],
    ['a book', ...inSlot('written_book_content', { rawTitle: 'a', author: 'a', generation: 0, pages: [{ content: t }], resolved: true })],
    ['an item in a box', ...inSlot('container', { contents: [slot('custom_name', t)] })],
    ['a sign in the hand', ...inSlot('block_entity_data', { type: 7, data: sign(t) })],
    ['an egg with a name', ...inSlot('entity_data', { type: entityType('cow'), data: compound({ CustomName: t }) })],
    ['an item of a menu', 'window_items', { windowId: 0, stateId: 1, items: Array(46).fill(slot('custom_name', t)), carriedItem: { itemCount: 0 } }],
    ['an item someone holds', 'entity_equipment', { entityId: COW, equipments: [{ slot: 0, item: slot('custom_name', t) }] }]
  ].map(([where, name, data]) => [where, 'play', name, data])
]

function dialog (t) {
  return compound({
    type: st('minecraft:notice'), title: t, external_title: t,
    body: listOf([compound({ type: st('minecraft:plain_message'), contents: t }), compound({ type: st('minecraft:item'), item: compound({ id: st('minecraft:stone') }), description: compound({ contents: t }) })]),
    action: compound({ label: t, tooltip: t })
  })
}
const decoration = t => ({ translationKey: 'chat.type.text', parameters: ['content'], style: t })
const advancement = (t, icon) => ({
  reset: false, identifiers: [], progressMapping: [], showAdvancements: false,
  advancementMapping: [{ key: 'my:own', value: { displayData: { title: t, description: t, icon, frameType: 0, flags: { unused: 0, hidden: 0, show_toast: 1, has_background_texture: 0 } }, requirements: [], sendsTelemtryData: false }, xCord: 0, yCord: 0 }]
})

/**
 * The texts as packets of play, in the form `everyValue` has them in: every one in the chat, and in every other place one without a
 * style, an empty one, a list and all of them in one.
 */
export function everyText (version) {
  const packed = (packet, fields, at, pick) => ({ packet, at, pick, payload: serializePacket(version, 'play', 'toClient', packet, fields) })
  const some = [['a string', tag('a')], ['an empty string', tag('')], ['a list', tag(['a', { text: 'b' }])], ['every text', EVERYTHING]]
  return [
    ...BEFORE.map(([, packet, fields]) => packed(packet, fields, '(before the texts)', '')),
    ...SENT.map(([name, text]) => packed('system_chat', { content: tag(text), isActionBar: false }, '(a text)', name)),
    ...some.flatMap(([name, text]) => places(text).filter(([, state]) => state === 'play').map(([where, , packet, fields]) => packed(packet, fields, `(${where})`, name)))
  ]
}

/** Packets that hold an item, which `set_slot` stands for: one codec writes the items of all of them. */
const ITEMS = ['explosion', 'world_particles', 'trade_list', 'craft_recipe_response', 'recipe_book_add', 'set_cursor_item', 'set_player_inventory', 'declare_recipes']
/** Packets whose NBT is no text: a command's parsers, and block entities, which `tile_entity_data` stands for. */
const OTHERS = ['declare_commands', 'map_chunk']

/** The packets with NBT in them, and so perhaps a text, that no place above stands for. */
export function missing () {
  const covered = new Set([...places(st('a')).map(([, state, name]) => `${state} ${name}`), ...[...ITEMS, ...OTHERS].map(n => `play ${n}`), 'configuration declare_commands'])
  const { protocolJson } = loadVersion(NEWEST)
  const out = []
  for (const state of ['configuration', 'play']) {
    const own = protocolJson[state].toClient.types
    const types = { ...protocolJson.types, ...own }
    const holds = (t, seen) => typeof t === 'string'
      ? /^anon(?:ymous|Optional)Nbt$/.test(t) || (!seen.has(t) && types[t] !== undefined && types[t] !== 'native' && holds(types[t], seen.add(t)))
      : t && typeof t === 'object' ? Object.values(t).some(x => holds(x, seen)) : false
    for (const key of Object.keys(own)) {
      const name = key.replace(/^packet_/, '')
      if (name !== key && !covered.has(`${state} ${name}`) && holds(own[key], new Set())) out.push(`${state} ${name}`)
    }
  }
  return out
}
