// What the game of a player in creative mode puts on a stack by itself, by version: what its own list of items has, and what a
// block picked with the control key held brings along. The server keeps such a stack as it is sent, and closes the connection
// over one it can't read. Up to 1.21.3 the game does this alone. After that it asks the server for the block.
import { createRequire } from 'node:module'
import { load } from '../../../tools/registries/lists.mjs'
import { withLengths } from './item-sweep.js'
import { serializePacket } from './protocol.js'

const t = createRequire(import.meta.url)('prismarine-nbt')
const PICKED = '(+NBT)'
/** The last version that makes a picked block's stack itself. */
export const PICKS = 768

/** A block with something in it: its item, the names of its data up to 1.10.2 and from 1.11 on, and that data. */
const BLOCKS = [
  ['sign', 'Sign', 'sign', p => p >= 763 ? sided() : Object.fromEntries([1, 2, 3, 4].map(n => [`Text${n}`, t.string(n === 1 ? '{"text":"A line","color":"red"}' : p < 107 ? '""' : '{"text":""}')]))],
  ['chest', 'Chest', 'chest', () => ({ Items: empty() })],
  ['trapped_chest', 'Chest', p => p < 393 ? 'chest' : 'trapped_chest', () => ({ Items: empty() })],
  ['ender_chest', 'EnderChest', 'ender_chest', () => ({})],
  ['furnace', 'Furnace', 'furnace', () => ({ BurnTime: t.short(0), CookTime: t.short(0), CookTimeTotal: t.short(0), Items: empty() })],
  ['dispenser', 'Trap', 'dispenser', () => ({ Items: empty() })],
  ['dropper', 'Dropper', 'dropper', () => ({ Items: empty() })],
  ['hopper', 'Hopper', 'hopper', () => ({ Items: empty(), TransferCooldown: t.int(-1) })],
  ['brewing_stand', 'Cauldron', 'brewing_stand', () => ({ BrewTime: t.short(0), Fuel: t.byte(0), Items: empty() })],
  ['enchanting_table', 'EnchantTable', 'enchanting_table', () => ({})],
  ['beacon', 'Beacon', 'beacon', p => p < 764 ? { Primary: t.int(-1), Secondary: t.int(-1), Levels: t.int(0) } : { primary_effect: t.string('minecraft:speed') }],
  ['comparator', 'Comparator', 'comparator', () => ({ OutputSignal: t.int(0) })],
  ['daylight_detector', 'DLDetector', 'daylight_detector', () => ({})],
  ['jukebox', 'RecordPlayer', 'jukebox', () => ({})],
  ['noteblock', 'Music', 'noteblock', () => ({ note: t.byte(3), powered: t.byte(0) })],
  ['flower_pot', 'FlowerPot', 'flower_pot', () => ({ Item: t.string('minecraft:red_flower'), Data: t.int(2) })],
  [p => p < 393 ? 'mob_spawner' : 'spawner', 'MobSpawner', p => p < 393 ? 'mob_spawner' : 'mob_spawner', p => ({
    Delay: t.short(20), MinSpawnDelay: t.short(200), MaxSpawnDelay: t.short(800), SpawnCount: t.short(4), SpawnRange: t.short(4), MaxNearbyEntities: t.short(6), RequiredPlayerRange: t.short(16),
    ...p < 107 ? { EntityId: t.string('Pig') } : p < 757 ? { SpawnData: t.comp({ id: t.string(p < 315 ? 'Pig' : 'minecraft:pig') }) } : { SpawnData: t.comp({ entity: t.comp({ id: t.string('minecraft:pig') }) }) }
  })],
  ['command_block', 'Control', 'command_block', p => ({ Command: t.string('say hi'), SuccessCount: t.int(0), CustomName: t.string(p < 393 ? '@' : '{"text":"@"}'), TrackOutput: t.byte(1), powered: t.byte(0), auto: t.byte(0), conditionMet: t.byte(1), UpdateLastExecution: t.byte(1) })],
  ['structure_block', 'Structure', 'structure_block', () => ({ name: t.string('minecraft:house'), author: t.string('Someone'), metadata: t.string(''), posX: t.int(0), posY: t.int(1), posZ: t.int(0), sizeX: t.int(5), sizeY: t.int(5), sizeZ: t.int(5), rotation: t.string('NONE'), mirror: t.string('NONE'), mode: t.string('SAVE'), ignoreEntities: t.byte(1), powered: t.byte(0), showair: t.byte(0), showboundingbox: t.byte(1), integrity: t.float(1), seed: t.long([0, 0]) })],
  ['white_banner', 'Banner', 'banner', p => ({ Patterns: t.list(t.comp([{ Pattern: t.string('cre'), Color: t.int(p < 393 ? 1 : 14) }])) })],
  ['white_shulker_box', 'none', 'shulker_box', () => ({ Items: empty() })],
  ['red_bed', 'none', 'bed', p => p < 393 ? { color: t.int(14) } : {}],
  ['conduit', 'none', 'conduit', () => ({})],
  ...['barrel', 'smoker', 'blast_furnace'].map(n => [n, 'none', n, () => ({ Items: empty() })]),
  ['campfire', 'none', 'campfire', () => ({ Items: empty(), CookingTimes: t.intArray([0, 0, 0, 0]), CookingTotalTimes: t.intArray([0, 0, 0, 0]) })],
  ['bell', 'none', 'bell', () => ({})],
  ['lectern', 'none', 'lectern', () => ({ Page: t.int(0) })],
  ['jigsaw', 'none', 'jigsaw', () => ({ name: t.string('minecraft:empty'), target: t.string('minecraft:empty'), pool: t.string('minecraft:empty'), joint: t.string('rollable'), final_state: t.string('minecraft:air') })],
  ['bee_nest', 'none', 'beehive', p => p < 766 ? { Bees: empty() } : { bees: empty() }],
  ['sculk_sensor', 'none', 'sculk_sensor', () => ({ last_vibration_frequency: t.int(0) })],
  ['sculk_shrieker', 'none', 'sculk_shrieker', () => ({ warning_level: t.int(0) })],
  ['sculk_catalyst', 'none', 'sculk_catalyst', () => ({ cursors: empty() })],
  ['chiseled_bookshelf', 'none', 'chiseled_bookshelf', () => ({ Items: empty(), last_interacted_slot: t.int(-1) })],
  ['decorated_pot', 'none', 'decorated_pot', p => p < 766 ? { sherds: t.list(t.string(['minecraft:brick', 'minecraft:angler_pottery_sherd', 'minecraft:brick', 'minecraft:brick'])) } : {}],
  ['oak_hanging_sign', 'none', 'hanging_sign', sided],
  ['suspicious_sand', 'none', 'brushable_block', () => ({})],
  ['trial_spawner', 'none', 'trial_spawner', () => ({})],
  ['vault', 'none', 'vault', () => ({})],
  ['crafter', 'none', 'crafter', () => ({ Items: empty(), crafting_ticks_remaining: t.int(0), triggered: t.int(0), disabled_slots: t.intArray([]) })]
]
const empty = () => t.list({ type: 'end', value: [] })
function sided () {
  const side = () => t.comp({ messages: t.list(t.string(['{"text":"A line"}', '""', '""', '""'])), color: t.string('black'), has_glowing_text: t.byte(0) })
  return { front_text: side(), back_text: side(), is_waxed: t.byte(0) }
}

const lore = p => t.comp({ Lore: t.list(t.string([p < 477 ? PICKED : `"${PICKED}"`])) })
const owner = p => t.comp({
  Id: p < 735 ? t.string('069a79f4-44e9-4726-a5be-fca90e38aaf5') : t.intArray([110787060, 1156138790, -1514210135, 238594805]), Name: t.string('Notch'),
  Properties: t.comp({ textures: t.list(t.comp([{ Value: t.string(Buffer.from('{"textures":{}}').toString('base64')) }])) })
})
const EFFECTS = ['night_vision', 'long_swiftness', 'strong_healing', 'turtle_master', 'slow_falling', 'luck', 'water', 'awkward', 'infested', 'wind_charged']

/** Stacks of the game's own list, up to 1.20.4: `[item, tag, damage]`. */
function listed (p) {
  const enchant = p < 393 ? [t.short(16), t.short(70), t.short(34)] : ['sharpness', 'mending', 'unbreaking', 'soul_speed', 'binding_curse'].map(n => t.string(`minecraft:${n}`))
  const mob = p < 315 ? 'Creeper' : 'minecraft:creeper'
  return [
    ...enchant.map(id => ['enchanted_book', { StoredEnchantments: t.list(t.comp([{ id, lvl: t.short(1) }])) }]),
    ...p < 107 ? [8193, 16417, 8229].map(d => ['potion', null, d]) : ['potion', 'splash_potion', 'lingering_potion', 'tipped_arrow'].flatMap(i => EFFECTS.map(e => [i, { Potion: t.string(`minecraft:${e}`) }])),
    ...p < 393 ? [['spawn_egg', ...p < 107 ? [null, 50] : [{ EntityTag: t.comp({ id: t.string(mob) }) }]], ['skull', { SkullOwner: t.string('Notch') }, 3], ['skull', { SkullOwner: owner(p) }, 3]] : [['player_head', { SkullOwner: owner(p) }], ['player_head', { SkullOwner: t.string('Notch') }]],
    ['firework_rocket', { Fireworks: t.comp({ Flight: t.byte(2) }) }],
    ['white_banner', { BlockEntityTag: t.comp({ ...p >= 757 && { id: t.string('minecraft:banner') }, Patterns: t.list(t.comp([['mr', 9], ['bs', 8], ['cs', 7], ['bo', 8], ['ms', 15], ['hh', 8], ['mc', 8], ['bo', 15]].map(([Pattern, Color]) => ({ Pattern: t.string(Pattern), Color: t.int(Color) })))) }), HideFlags: t.int(32), display: t.comp({ Name: t.string('{"color":"gold","translate":"block.minecraft.ominous_banner"}') }) }],
    ['shield', { BlockEntityTag: t.comp({ Base: t.int(4), Patterns: t.list(t.comp([{ Pattern: t.string('ss'), Color: t.int(0) }])) }) }],
    ['suspicious_stew', p < 764 ? { Effects: t.list(t.comp([{ EffectId: p < 759 ? t.byte(19) : t.int(19), EffectDuration: t.int(220) }])) } : { effects: t.list(t.comp([{ id: t.string('minecraft:poison'), duration: t.int(220) }])) }],
    ['goat_horn', { instrument: t.string('minecraft:sing_goat_horn') }],
    ['painting', { EntityTag: t.comp({ variant: t.string('minecraft:kebab') }) }],
    ['light', { BlockStateTag: t.comp({ level: t.string('7') }) }],
    ['bee_nest', { BlockStateTag: t.comp({ honey_level: t.string('5') }), BlockEntityTag: t.comp({ Bees: empty() }) }],
    ['axolotl_bucket', { Variant: t.int(2) }]
  ]
}

// minecraft-data has another word for the name in 1.21.
const state = (name, value) => ({ name, property: name, value })

/** The same from 1.20.5 on, as components. */
function componentsOf (p) {
  const nbt = (type, tag) => ({ type, data: t.comp(tag) })
  return [
    ['painting', [nbt('entity_data', { id: t.string('minecraft:painting'), variant: t.string('minecraft:kebab') })], p < 770],
    ['light', [{ type: 'block_state', data: { properties: [state('level', '7')] } }], true],
    ['bee_nest', [{ type: 'block_state', data: { properties: [state('honey_level', '5')] } }], true]
  ].filter(c => c[2])
}

/**
 * Stacks as players make them with a command in a world of their own, and keep in a saved hotbar: levels no table gives, lines, signs
 * and books written by hand, names of things the newest game calls something else. Up to 1.20.4 the game checks none of it.
 */
function made (p) {
  const text = s => t.string(p < 393 ? s : JSON.stringify({ text: s }))
  const enchanted = (...list) => ({ [p < 393 ? 'ench' : 'Enchantments']: t.list(t.comp(list.map(([number, name, lvl]) => ({ id: p < 393 ? t.short(number) : t.string(name), lvl: t.short(lvl) })))) })
  const modifier = more => ({ AttributeModifiers: t.list(t.comp([{ AttributeName: t.string(p < 735 ? 'generic.attackDamage' : 'minecraft:generic.attack_damage'), Name: t.string('Strong'), Amount: t.double(50), Operation: t.int(0), ...p < 735 ? { UUIDMost: t.long([1, 2]), UUIDLeast: t.long([3, 4]) } : { UUID: t.intArray([1, 2, 3, 4]) }, ...more }])) })
  const effect = more => ({ [p < 764 ? 'CustomPotionEffects' : 'custom_potion_effects']: t.list(t.comp([{ ...p < 764 ? { Id: (p < 759 ? t.byte : t.int)(5), Amplifier: t.byte(1), Duration: t.int(600) } : { id: t.string('minecraft:strength'), amplifier: t.byte(1), duration: t.int(600) }, ...more }])) })
  const [amplifier, duration] = p < 764 ? ['Amplifier', 'Duration'] : ['amplifier', 'duration']
  const inside = (id, more) => ({ Slot: t.byte(0), id: t.string(`minecraft:${id}`), Count: t.byte(1), ...p < 393 && { Damage: t.short(0) }, ...more })
  const lines = n => Array.from({ length: n }, (_, i) => text(`Line ${i}`))
  const strings = list => t.list(t.string(list.map(x => x.value)))
  return [
    ['diamond_sword', enchanted([16, 'minecraft:sharpness', 1000], [34, 'minecraft:unbreaking', 32767])],
    ['diamond_sword', enchanted([16, 'minecraft:sharpness', 0])],
    ['diamond_sword', enchanted([16, 'minecraft:sharpness', -1])],
    ['diamond_sword', enchanted([16, 'sharpness', 3])],
    ['diamond_sword', enchanted([16, 'minecraft:sharpness', 3], [16, 'minecraft:sharpness', 5])],
    ['diamond_sword', enchanted([99, 'other:thing', 3])],
    ['diamond_sword', { [p < 393 ? 'ench' : 'Enchantments']: t.list(t.comp([{}])) }],
    ['diamond_sword', { Unbreakable: t.byte(1), HideFlags: t.int(63), display: t.comp({ Name: text('Bane') }) }],
    ['diamond_sword', { HideFlags: t.int(255) }],
    ['diamond_sword', { RepairCost: t.int(-1) }],
    ['diamond_sword', { RepairCost: t.int(2147483647) }],
    ['diamond_sword', { Damage: t.int(-5) }, p < 393 ? -5 : 0],
    ['diamond_sword', { Damage: t.int(30000) }, p < 393 ? 30000 : 0],
    ['diamond_sword', modifier({})],
    ['diamond_sword', modifier({ Slot: t.string('mainhand') })],
    ['diamond_sword', modifier({ Slot: t.string('hand') })],
    ['diamond_sword', modifier({ Operation: t.int(5) })],
    ['diamond_sword', modifier({ Name: t.string('') })],
    ['diamond_sword', modifier({ Name: t.string('Übermäßig Stark!') })],
    ['diamond_sword', modifier({ AttributeName: t.string('my.own') })],
    ['stone', { display: t.comp({ Name: t.string(''), Lore: t.list(t.string([''])) }) }],
    ['stone', { display: t.comp({ Name: t.string('not json {') }) }],
    ['stone', { display: t.comp({ Name: t.string('{"text":"Name","color":"no such color"}') }) }],
    ...['{"text":"Name","color":"reset"}', '{"text":"Name","bold":"true","italic":1}', '{"text":5,"extra":[]}', '{"color":"red","extra":["Name",["a","b"]]}', '{"translate":"%s","with":[5,true]}', '{"text":"Name","font":"My Font"}', '{"score":{"name":"a"}}', '["",{"text":"Name"}]', '[]', '7'].map(name => ['stone', { display: t.comp({ Name: t.string(name), Lore: t.list(t.string([name])) }) }]),
    ['stone', { display: t.comp({ Name: t.string('{"text":"Name","hoverEvent":{"action":"show_item","value":"{id:stone}"},"clickEvent":{"action":"open_url","value":"no address"}}') }) }],
    ['stone', { display: t.comp({ Lore: strings(lines(60)) }) }],
    ['stone', { CustomModelData: t.int(-7), Mine: t.comp({ a: t.int(1) }) }],
    ['stone', { CanPlaceOn: t.list(t.string(['minecraft:stone', '#minecraft:logs', 'minecraft:oak_log[axis=y]', 'other:block', 'minecraft:grass'])), CanDestroy: t.list(t.string(['minecraft:chain', 'grass', 'minecraft:bed'])) }],
    ['leather_chestplate', { display: t.comp({ color: t.int(-1) }) }],
    ['leather_chestplate', { display: t.comp({ color: t.int(0x1abcdef) }) }],
    ['potion', effect({})],
    ['potion', effect({ [amplifier]: t.byte(-1), [duration]: t.int(-1) })],
    ['potion', effect({ [amplifier]: t.byte(127), [duration]: t.int(2147483647) })],
    ['potion', { ...effect({}), CustomPotionColor: t.int(-1), Potion: t.string('other:potion') }],
    ['written_book', { title: t.string('A title that is longer than the game itself lets a player write'), author: t.string('Someone'), generation: t.int(7), pages: t.list(t.string(['Plain words', '{"text":"json"}', '{"broken', ''])) }],
    ['written_book', { title: t.string('No pages'), author: t.string('Someone') }],
    ['written_book', { pages: t.list(t.string(['"No title"'])) }],
    ['writable_book', { pages: t.list(t.string(Array.from({ length: 100 }, (_, i) => `Page ${i}`))) }],
    ['firework_rocket', { Fireworks: t.comp({ Flight: t.byte(-1), Explosions: t.list(t.comp([{ Type: t.byte(9), Colors: t.intArray([]) }])) }) }],
    ['firework_rocket', { Fireworks: t.comp({ Flight: t.byte(127), Explosions: t.list(t.comp([{ Type: t.byte(1), Colors: t.intArray([-1, 16711680]), FadeColors: t.intArray([255]), Flicker: t.byte(1), Trail: t.byte(1) }])) }) }],
    ['filled_map', { map: t.int(-1), Decorations: t.list(t.comp([{ id: t.string('+'), type: t.byte(99), x: t.double(0), z: t.double(0), rot: t.double(400) }])) }],
    ['compass', { LodestonePos: t.comp({ X: t.int(1), Y: t.int(2), Z: t.int(3) }), LodestoneDimension: t.string('other:world'), LodestoneTracked: t.byte(0) }],
    ['chest', { BlockEntityTag: t.comp({ Items: t.list(t.comp([inside('stone', { Count: t.byte(127) }), inside('stone', { Slot: t.byte(40) }), inside('stone', { Slot: t.byte(-1) }), inside('stone', { Slot: t.byte(3), Count: t.byte(0) }), inside('air', { Slot: t.byte(4) }), inside('other_thing', { Slot: t.byte(5) })])), Lock: t.string('Key'), CustomName: text('Mine') }) }],
    ['chest', { BlockEntityTag: t.comp({ LootTable: t.string('minecraft:chests/simple_dungeon'), LootTableSeed: t.long([0, 5]) }) }],
    ['player_head', { SkullOwner: t.comp({ Name: t.string('A name that is too long'), Properties: t.comp({}) }) }],
    ['player_head', { SkullOwner: t.string('') }],
    ['player_head', { SkullOwner: t.comp({ Id: p < 735 ? t.string('no number') : t.intArray([1, 2]), Properties: t.comp({ textures: t.list(t.comp([{ Value: t.string('e30='), Signature: t.string('c2ln') }])) }) }) }],
    ['white_banner', { BlockEntityTag: t.comp({ Patterns: t.list(t.comp([{ Pattern: t.string('zz'), Color: t.int(3) }, { Pattern: t.string('cre'), Color: t.int(99) }])) }) }],
    ['crossbow', { Charged: t.byte(1), ChargedProjectiles: t.list(t.comp([{ id: t.string('minecraft:arrow'), Count: t.byte(1) }, { id: t.string('minecraft:air'), Count: t.byte(1) }])) }],
    ['bundle', { Items: t.list(t.comp([{ id: t.string('minecraft:stone'), Count: t.byte(64) }, { id: t.string('minecraft:stone'), Count: t.byte(64) }, { id: t.string('other:thing'), Count: t.byte(1) }])) }],
    ['iron_chestplate', { Trim: t.comp({ material: t.string('other:material'), pattern: t.string('minecraft:coast') }) }],
    ['goat_horn', { instrument: t.string('other:instrument') }],
    ['knowledge_book', { Recipes: t.list(t.string(['minecraft:stick', 'Not A Name'])) }],
    ['debug_stick', { DebugProperty: t.comp({ 'minecraft:chain': t.string('axis'), 'minecraft:oak_log': t.string('axis') }) }],
    ['suspicious_stew', p < 764 ? { Effects: t.list(t.comp([{ EffectId: (p < 759 ? t.byte : t.int)(99), EffectDuration: t.int(-5) }])) } : { effects: t.list(t.comp([{ id: t.string('other:effect'), duration: t.int(-5) }])) }],
    ['oak_stairs', { BlockStateTag: t.comp({ facing: t.string('sideways'), half: t.int(1), other: t.string('x') }) }],
    ['armor_stand', { EntityTag: t.comp({ Small: t.byte(1), CustomName: text('Stand') }) }],
    ['bat_spawn_egg', { EntityTag: t.comp({ id: t.string('minecraft:zombie'), CustomName: text('Bob'), Health: t.float(100) }) }]
  ]
}

/** An egg with each thing that lives or moves in the game, by the name the game has for it. From 1.21.9 on it is a number, which the other cases have. */
const mobs = p => (load('entity_type').get(p)?.list ?? []).filter(Boolean).map(name => ({ id: t.string(p < 315 ? name : `minecraft:${name}`), CustomName: t.string(p < 393 ? 'Bob' : '{"text":"Bob"}') }))
const EGG = 'pig_spawn_egg'

const LEGACY = { sign: 323, brewing_stand: 379, comparator: 404, flower_pot: 390, red_bed: 355, white_banner: 425, noteblock: 25, spawn_egg: 383, skull: 397, firework_rocket: 401, player_head: 397, filled_map: 358 }

/**
 * Stacks with every value of everything on them, as a server sends them and a creative player's game sends them back:
 * `sent` are the cases of `set_slot` in this version.
 */
export function sentBack (version, sent) {
  const out = []
  for (const { at, pick, data } of sent) {
    try {
      const item = version.protocol >= 770 ? withLengths(version, data.item) : data.item
      out.push({ packet: 'set_creative_slot', at, pick, payload: serializePacket(version, 'play', 'toServer', 'set_creative_slot', { slot: 36, item }) })
    } catch (e) { out.push({ packet: 'set_creative_slot', at, pick, failed: e.message }) }
  }
  return out
}

/** `[{ at, payload }]`: a packet for each of them, as a client of this version sends it. */
export function creativeStacks (version) {
  const p = version.protocol
  const { list } = load('item').get(p) ?? {}
  if (!list) return []
  const known = new Map(list.map((name, id) => [name?.split(/[:[]/)[0], id]))
  // Before 1.13 the list goes by number and damage.
  const number = name => p >= 393 ? known.get(name) : LEGACY[name] ?? (known.has(name) ? known.get(name) : undefined)
  const out = []
  const say = (at, item) => {
    try { out.push({ packet: 'set_creative_slot', at, pick: '', payload: serializePacket(version, 'play', 'toServer', 'set_creative_slot', { slot: 36, item: p >= 770 ? withLengths(version, item) : item }) }) } catch (e) { out.push({ packet: 'set_creative_slot', at, pick: '', failed: e.message }) }
  }
  const stack = (id, tag, damage = 0) => {
    const nbtData = tag ? { type: 'compound', name: '', value: tag } : undefined
    return p >= 404 ? { present: true, itemId: id, itemCount: 1, nbtData } : { blockId: id, itemCount: 1, itemDamage: damage, nbtData }
  }
  if (p <= PICKS) {
    for (const [names, old, now, data] of BLOCKS) {
      const name = typeof names === 'function' ? names(p) : names
      const id = number(name)
      const kind = p < 315 ? old : `minecraft:${typeof now === 'function' ? now(p) : now}`
      if (id === undefined || kind === 'none') continue
      const tag = { ...data(p), id: t.string(kind), ...p < 757 && { x: t.int(8), y: t.int(64), z: t.int(-8) } }
      if (p < 766) say(`${name}, picked with what is in it`, stack(id, { BlockEntityTag: t.comp(tag), display: lore(p) }))
      else say(`${name}, picked with what is in it`, { itemCount: 1, itemId: id, addedComponentCount: 2, removedComponentCount: 0, components: [{ type: 'block_entity_data', data: t.comp(tag) }, { type: 'lore', data: [t.string(PICKED)] }], removeComponents: [] })
    }
  }
  if (p < 766) {
    if (p >= 107) for (const mob of mobs(p)) say(`an egg with ${mob.id.value}`, stack(number(p < 393 ? 'spawn_egg' : EGG), { EntityTag: t.comp(mob) }))
    for (const [name, tag, damage] of [...listed(p), ...made(p)]) if (number(name) !== undefined) say(`${name} ${JSON.stringify(t.simplify(t.comp(tag ?? {})))}`, stack(number(name), tag, damage))
  } else {
    if (p < 773) for (const mob of mobs(p)) say(`an egg with ${mob.id.value}`, { itemCount: 1, itemId: number(EGG), addedComponentCount: 1, removedComponentCount: 0, components: [{ type: 'entity_data', data: t.comp(mob) }], removeComponents: [] })
    for (const [name, components] of componentsOf(p)) say(`${name} with ${components[0].type}`, { itemCount: 1, itemId: number(name), addedComponentCount: components.length, removedComponentCount: 0, components, removeComponents: [] })
  }
  return out
}
