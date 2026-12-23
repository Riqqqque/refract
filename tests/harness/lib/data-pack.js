// A data pack as server owners install them: worlds of their own, with kinds, heights and biomes no game has, and something new in
// every other registry a server sends a player who joins. The names, texts and values are ours. `startCalcite({ dataPacks })` lays
// it into the world before the server starts.
import fs from 'node:fs'
import path from 'node:path'

/** The number of the newest game's data packs. */
const FORMAT = 129

/** A sound only a resource pack has. */
const sound = name => ({ sound_id: `my:${name}` })
/** Ground of one kind, with grass at y = `min_y` + 3. */
const flat = biome => ({ type: 'minecraft:flat', settings: { biome, features: false, lakes: false, layers: [{ block: 'minecraft:bedrock', height: 1 }, { block: 'minecraft:dirt', height: 2 }, { block: 'minecraft:grass_block', height: 1 }], structure_overrides: [] } })
const world = more => ({ ambient_light: 0, coordinate_scale: 1, has_ceiling: false, has_ender_dragon_fight: false, has_skylight: true, infiniburn: '#minecraft:infiniburn_overworld', monster_spawn_block_light_limit: 0, monster_spawn_light_level: 7, ...more })
const biome = (attributes, effects = {}, more = {}) => ({ attributes, carvers: [], features: [], downfall: 0.4, temperature: 0.8, has_precipitation: true, effects: { water_color: '#3f76e4', ...effects }, ...more })
const enchantment = (description, more = {}) => ({ description, supported_items: '#minecraft:enchantable/sharp_weapon', weight: 5, max_level: 3, min_cost: { base: 1, per_level_above_first: 10 }, max_cost: { base: 20, per_level_above_first: 10 }, anvil_cost: 2, slots: ['mainhand'], ...more })

/** The worlds, by name: where the ground is, and what of it a client up to 1.16.5 can't have. */
export const WORLDS = {
  'my:farm': { feet: -60 },
  'my:tower': { feet: -252 },
  'my:cellar': { feet: 4 },
  'my:island': { feet: 4 }
}

const MINE = {
  'dimension_type/tower': world({ min_y: -256, height: 1024, logical_height: 1024, attributes: { 'minecraft:visual/sky_color': '#ff8800', 'minecraft:visual/cloud_height': 400 } }),
  'dimension_type/cellar': world({ min_y: 0, height: 128, logical_height: 64, has_skylight: false, has_ceiling: true, has_fixed_time: true, ambient_light: 0.3, coordinate_scale: 4, cardinal_light: 'nether', skybox: 'none', infiniburn: '#minecraft:infiniburn_nether', attributes: { 'minecraft:visual/fog_color': '#200000', 'minecraft:visual/fog_end_distance': 40 } }),
  'dimension_type/island': world({ min_y: 0, height: 256, logical_height: 256, has_fixed_time: true, skybox: 'end' }),
  'dimension/farm': { type: 'minecraft:overworld', generator: flat('my:meadow') },
  'dimension/tower': { type: 'my:tower', generator: flat('my:heights') },
  'dimension/cellar': { type: 'my:cellar', generator: flat('my:embers') },
  'dimension/island': { type: 'my:island', generator: flat('minecraft:plains') },

  'worldgen/biome/meadow': biome({
    'minecraft:visual/sky_color': '#88ccff',
    'minecraft:visual/fog_color': '#ffeecc',
    'minecraft:visual/water_fog_color': '#0a3050',
    'minecraft:audio/ambient_sounds': { loop: sound('wind'), additions: [{ sound: sound('bird'), tick_chance: 0.01 }, { sound: 'minecraft:ambient.cave', tick_chance: 0.002 }], mood: { block_search_extent: 8, offset: 2, sound: 'minecraft:ambient.cave', tick_delay: 6000 } },
    'minecraft:audio/background_music': { default: { sound: sound('song'), min_delay: 1200, max_delay: 2400 }, creative: { sound: 'minecraft:music.creative', min_delay: 1200, max_delay: 2400, replace_current_music: true } }
  }, { grass_color: '#55ee55', foliage_color: '#22aa22', dry_foliage_color: '#aa8855' }),
  'worldgen/biome/heights': biome({ 'minecraft:visual/ambient_particles': { argument: [{ particle: { type: 'minecraft:ash' }, probability: 0.02 }], modifier: 'append' } }, { grass_color_modifier: 'dark_forest' }, { has_precipitation: true, temperature: -0.7, temperature_modifier: 'frozen' }),
  'worldgen/biome/embers': biome({ 'minecraft:audio/background_music': {}, 'minecraft:audio/music_volume': 0 }, { grass_color_modifier: 'swamp' }, { has_precipitation: false, temperature: 2, downfall: 0 }),

  'enchantment/lumber': enchantment({ text: 'Lumberjack', color: 'gold' }, { effects: { 'minecraft:damage': [{ effect: { type: 'minecraft:add', value: { type: 'minecraft:linear', base: 1, per_level_above_first: 1 } } }] }, exclusive_set: 'minecraft:sharpness' }),
  'enchantment/quiet': enchantment('Quiet', { supported_items: ['minecraft:mace', 'minecraft:stick'], max_level: 1, slots: ['any'] }),
  'enchantment/light': enchantment({ translate: 'enchantment.my.light', fallback: 'Light' }, { primary_items: 'minecraft:diamond_boots', supported_items: '#minecraft:enchantable/foot_armor', max_level: 255, slots: ['armor'], effects: { 'minecraft:attributes': [{ id: 'my:light', attribute: 'minecraft:gravity', amount: { type: 'minecraft:linear', base: -0.01, per_level_above_first: 0 }, operation: 'add_value' }] } }),

  'painting_variant/sunset': { asset_id: 'my:sunset', width: 3, height: 2, title: { text: 'Sunset', color: 'yellow' }, author: 'Someone' },
  'painting_variant/wall': { asset_id: 'my:wall', width: 16, height: 16 },
  'jukebox_song/harvest': { comparator_output: 7, description: { text: 'Harvest', color: 'green' }, length_in_seconds: 20, sound_event: { ...sound('harvest'), range: 40 } },
  'trim_material/jade': { palette_id: 'my:trim/jade', description: { text: 'Jade', color: '#00aa66' } },
  'trim_pattern/leaf': { asset_id: 'my:leaf', decal: true, description: 'Leaf' },
  'banner_pattern/wheat': { asset_id: 'my:wheat', translation_key: 'my.wheat' },
  'damage_type/thorn': { message_id: 'my.thorn', exhaustion: 0.2, scaling: 'never', effects: 'poking', death_message_type: 'fall_variants' },
  'wolf_variant/red': { assets: { wild: 'my:wolf', tame: 'my:wolf_tame', angry: 'my:wolf_angry' }, baby_assets: { wild: 'my:wolf', tame: 'my:wolf_tame', angry: 'my:wolf_angry' }, spawn_conditions: [] },
  'cat_variant/red': { asset_id: 'my:cat', baby_asset_id: 'my:cat_baby', spawn_conditions: [] },
  'cow_variant/red': { asset_id: 'my:cow', baby_asset_id: 'my:cow_baby', model: 'cold', spawn_conditions: [] },
  'pig_variant/red': { asset_id: 'my:pig', baby_asset_id: 'my:pig_baby', spawn_conditions: [] },
  'chicken_variant/red': { asset_id: 'my:chicken', baby_asset_id: 'my:chicken_baby', spawn_conditions: [] },
  'frog_variant/red': { asset_id: 'my:frog', spawn_conditions: [] },
  'cow_sound_variant/low': { ambient_sound: sound('cow'), death_sound: sound('cow'), hurt_sound: sound('cow'), step_sound: 'minecraft:entity.cow.step' },
  'instrument/bell': { description: 'A bell', range: 64, sound_event: 'minecraft:block.bell.use', use_duration: 2 },
  'chat_type/shout': { chat: { parameters: ['sender', 'content'], style: { color: 'red', bold: true }, translation_key: '%s shouts: %s' }, narration: { parameters: ['sender', 'content'], translation_key: '%s shouts: %s' } },
  'dialog/welcome': { type: 'minecraft:notice', title: 'Welcome', body: { type: 'minecraft:plain_message', contents: 'Read the rules.' } },
  'decorated_pot_pattern/wheat': { asset_id: 'my:wheat' },
  'world_clock/slow': {},
  'timeline/slow': { clock: 'my:slow', period_ticks: 48000, tracks: { 'minecraft:visual/sky_color': { keyframes: [{ ticks: 0, value: '#ffffff' }, { ticks: 24000, value: '#000000' }], modifier: 'multiply' } } },

  'tags/enchantment/mine': { values: ['my:lumber', 'my:quiet', '#minecraft:curse'] },
  'tags/worldgen/biome/mine': { values: ['my:meadow', 'my:heights'] },
  'tags/block/mine': { values: ['minecraft:oak_log', 'minecraft:creaking_heart'] },
  'tags/item/mine': { values: ['minecraft:mace', 'minecraft:stick'] },
  'recipe/club': { type: 'minecraft:crafting_shaped', category: 'equipment', key: { L: '#my:mine' }, pattern: ['L', 'L'], result: { id: 'minecraft:mace', components: { 'minecraft:custom_name': { text: 'Club', color: 'gold' }, 'minecraft:enchantments': { 'my:lumber': 2 } } } },
  'advancement/root': { display: { icon: { id: 'minecraft:mace', components: { 'minecraft:enchantments': { 'my:lumber': 1 } } }, title: { text: 'The farm', color: 'gold' }, description: 'Come to the farm.', background: 'my:gui/farm', frame: 'goal', announce_to_chat: true }, criteria: { here: { trigger: 'minecraft:location' } } },
  'advancement/far': { parent: 'my:root', display: { icon: { id: 'minecraft:creaking_heart' }, title: 'Far away', description: 'Go somewhere else.', frame: 'challenge', hidden: true }, criteria: { there: { trigger: 'minecraft:changed_dimension', conditions: { to: 'my:tower' } } } }
}

/** What packs for higher mountains and deeper caves do to the worlds the game has. */
const HIGHER = {
  'dimension_type/overworld': world({ min_y: -128, height: 640, logical_height: 640, default_clock: 'minecraft:overworld', timelines: '#minecraft:in_overworld' }),
  'worldgen/biome/plains': biome({ 'minecraft:visual/sky_color': '#99bbff' }, { grass_color: '#77cc55' })
}

const particles = (...list) => ({ 'minecraft:visual/ambient_particles': { argument: list.map(particle => ({ particle, probability: 0.01 })), modifier: 'append' } })
const linear = { type: 'minecraft:linear', base: 1, per_level_above_first: 1 }
const exponent = { type: 'minecraft:exponent', base: 2, power: linear }
const always = { type: 'minecraft:entity_properties', entity: 'this', predicate: { 'minecraft:entity_type': 'minecraft:frostbite' } }
const strong = more => enchantment({ text: 'New' }, more)
const voices = (kinds, name) => Object.fromEntries(kinds.map(kind => [`${kind}_sound`, name(kind)]))
/** A text with what newer versions of the game brought to texts. */
const NEW_TEXT = {
  text: 'New ',
  shadow_color: -65536,
  hover_event: { action: 'show_item', id: 'minecraft:ice_ball', count: 2 },
  click_event: { action: 'show_dialog', dialog: 'new:items' },
  extra: [{ object: 'atlas', atlas: 'minecraft:blocks', sprite: 'minecraft:block/poplar_planks' }, { object: 'player', player: { name: 'Someone' } }, { translate: 'item.minecraft.ice_ball' }, { keybind: 'key.quickActions' }]
}

/** Something newer than most games in every place where an entry can name one: what a pack made for the newest version alone does. */
const NEWER = {
  'worldgen/biome/glade': biome({
    ...particles({ type: 'minecraft:firefly' }, { type: 'minecraft:ash' }),
    'minecraft:audio/ambient_sounds': { loop: 'minecraft:block.ice.ambient', additions: { sound: 'minecraft:block.firefly_bush.idle', tick_chance: 0.01 }, mood: { block_search_extent: 8, offset: 2, sound: 'minecraft:entity.frostbite.ambient', tick_delay: 6000 } },
    'minecraft:audio/background_music': { default: { sound: 'minecraft:music.overworld.sulfur_caves', min_delay: 1200, max_delay: 2400 }, creative: { sound: 'minecraft:music_disc.tears', min_delay: 1200, max_delay: 2400 } },
    'minecraft:visual/default_dripstone_particle': { type: 'minecraft:freezing' }
  }),
  'worldgen/biome/cold': biome(particles({ type: 'minecraft:freezing' }), {}, { temperature: 0 }),
  'worldgen/biome/bright': biome(particles({ type: 'minecraft:dust', color: 16711680, scale: 1 })),
  'worldgen/biome/turning': biome(particles({ type: 'minecraft:dust_color_transition', from_color: 16711680, to_color: 255, scale: 1 })),
  'worldgen/biome/leaves': biome(particles({ type: 'minecraft:tinted_leaves', color: -65536 })),
  'worldgen/biome/chips': biome(particles({ type: 'minecraft:falling_dust', block_state: { id: 'minecraft:oak_log', properties: { axis: 'x' } } })),
  'worldgen/biome/new_chips': biome(particles({ type: 'minecraft:block', block_state: { id: 'minecraft:snow_bricks' } })),
  'worldgen/biome/snacks': biome(particles({ type: 'minecraft:item', item: { id: 'minecraft:apple' } })),
  'worldgen/biome/new_snacks': biome(particles({ type: 'minecraft:item', item: { id: 'minecraft:ice_ball', components: { 'minecraft:custom_name': 'Ball' } } })),
  'worldgen/biome/sparks': biome(particles({ type: 'minecraft:flash', color: -1 }, { type: 'minecraft:effect', color: 255, power: 1 })),
  'dimension_type/glade': world({ min_y: 0, height: 256, logical_height: 256, monster_spawn_light_level: { type: 'minecraft:weighted_list', distribution: [{ data: 3, weight: 1 }, { data: { type: 'minecraft:uniform', min_inclusive: 0, max_inclusive: 5 }, weight: 2 }] }, attributes: { ...particles({ type: 'minecraft:freezing' }), 'minecraft:visual/default_dripstone_particle': { type: 'minecraft:freezing' }, 'minecraft:audio/background_music': { default: { sound: 'minecraft:music.overworld.sulfur_caves', min_delay: 1200, max_delay: 2400 } } }, timelines: 'new:glade', default_clock: 'minecraft:overworld' }),
  'dimension_type/deep': world({ min_y: 0, height: 256, logical_height: 256, monster_spawn_light_level: { type: 'minecraft:very_biased_to_bottom', min_inclusive: 0, max_inclusive: 7 } }),
  'timeline/glade': { clock: 'minecraft:overworld', period_ticks: 24000, tracks: { 'minecraft:visual/ambient_particles': { keyframes: [{ ticks: 0, value: [{ particle: { type: 'minecraft:freezing' }, probability: 0.01 }] }, { ticks: 12000, value: [] }] } } },

  'enchantment/spread': strong({ supported_items: ['minecraft:mace', 'minecraft:poplar_planks', 'minecraft:ice_ball', 'minecraft:iron_spear'], primary_items: ['minecraft:mace', 'minecraft:ice_ball'], exclusive_set: ['minecraft:lunge', 'minecraft:sharpness'], slots: ['saddle', 'mainhand'] }),
  'enchantment/single': strong({ supported_items: 'minecraft:ice_ball', primary_items: 'minecraft:ice_ball', exclusive_set: 'minecraft:lunge', slots: ['saddle'] }),
  'enchantment/far_sight': strong({ effects: { 'minecraft:attributes': [{ id: 'new:far', attribute: 'minecraft:camera_distance', amount: linear, operation: 'add_value' }, { id: 'new:big', attribute: 'minecraft:scale', amount: exponent, operation: 'add_value' }, { id: 'new:step', attribute: 'minecraft:step_height', amount: linear, operation: 'add_value' }] } }),
  'enchantment/loud': strong({ effects: { 'minecraft:trident_sound': ['minecraft:item.spear.lunge_1', 'minecraft:item.trident.throw'], 'minecraft:crossbow_charging_sounds': [{ start: 'minecraft:item.spear.lunge_1', mid: 'minecraft:entity.frostbite.throw', end: 'minecraft:item.crossbow.loading_end' }], 'minecraft:crossbow_charge_time': { type: 'minecraft:add', value: exponent }, 'minecraft:trident_spin_attack_strength': { type: 'minecraft:exponential', base: linear, exponent: linear } } }),
  'enchantment/busy': strong({ effects: {
    'minecraft:damage': [{ effect: { type: 'minecraft:exponential', base: linear, exponent: linear }, requirements: always }],
    'minecraft:post_piercing_attack': [{ effect: { type: 'minecraft:apply_exhaustion', amount: 1 } }],
    'minecraft:post_attack': [
      { enchanted: 'attacker', affected: 'victim', effect: { type: 'minecraft:apply_mob_effect', to_apply: 'minecraft:freezing', min_amplifier: 0, max_amplifier: 1, min_duration: 1, max_duration: 2 } },
      { enchanted: 'attacker', affected: 'victim', effect: { type: 'minecraft:summon_entity', entity: 'minecraft:frostbite' } }
    ],
    'minecraft:tick': [
      { effect: { type: 'minecraft:play_sound', sound: 'minecraft:entity.frostbite.ambient', volume: 1, pitch: 1 } },
      { effect: { type: 'minecraft:spawn_particles', particle: { type: 'minecraft:freezing' }, horizontal_position: { type: 'in_bounding_box' }, vertical_position: { type: 'in_bounding_box' }, horizontal_velocity: {}, vertical_velocity: {}, speed: 1 } },
      { effect: { type: 'minecraft:apply_impulse', direction: [0, 0, 1], coordinate_scale: [1, 0, 1], magnitude: linear } }
    ],
    'minecraft:hit_block': [{ effect: { type: 'minecraft:replace_block', offset: [0, 1, 0], block_state: { id: 'minecraft:snow_bricks' } } }]
  } }),

  'jukebox_song/storm': { comparator_output: 7, description: NEW_TEXT, length_in_seconds: 20, sound_event: 'minecraft:entity.frostbite.ambient' },
  'instrument/howl': { description: NEW_TEXT, range: 64, sound_event: 'minecraft:entity.frostbite.ambient', use_duration: 2 },
  'painting_variant/storm': { asset_id: 'new:storm', width: 1, height: 1, title: NEW_TEXT, author: NEW_TEXT },
  'trim_material/ice': { palette_id: 'new:trim/ice', description: NEW_TEXT },
  'trim_pattern/ice': { asset_id: 'new:ice', description: NEW_TEXT },
  'chat_type/howl': { chat: { parameters: ['sender', 'content'], style: { color: '#12abef', shadow_color: -65536, font: 'minecraft:uniform', insertion: 'x', hover_event: NEW_TEXT.hover_event }, translation_key: '%s howls: %s' }, narration: { parameters: ['sender', 'content'], translation_key: '%s howls: %s' } },
  'wolf_sound_variant/cold': { adult_sounds: voices(['ambient', 'death', 'growl', 'hurt', 'pant', 'step', 'whine'], () => 'minecraft:entity.frostbite.ambient'), baby_sounds: voices(['ambient', 'death', 'growl', 'hurt', 'pant', 'step', 'whine'], () => 'minecraft:entity.frostbite.ambient') },
  'cow_sound_variant/cold': voices(['ambient', 'death', 'hurt', 'step'], () => 'minecraft:entity.frostbite.ambient'),
  'chicken_sound_variant/cold': { adult_sounds: voices(['ambient', 'death', 'hurt', 'step'], () => 'minecraft:entity.frostbite.ambient'), baby_sounds: voices(['ambient', 'death', 'hurt', 'step'], () => 'minecraft:entity.frostbite.ambient') },
  'dialog/items': { type: 'minecraft:notice', title: NEW_TEXT, body: [{ type: 'minecraft:item', item: { id: 'minecraft:ice_ball', components: { 'minecraft:custom_name': 'Ball' } }, description: { contents: NEW_TEXT } }, { type: 'minecraft:item', item: { id: 'minecraft:mace', components: { 'minecraft:enchantments': { 'new:spread': 1 }, 'minecraft:instrument': 'new:howl' } } }] },

  'tags/enchantment/all': { values: ['new:spread', 'new:single', 'minecraft:lunge'] },
  'tags/item/all': { values: ['minecraft:ice_ball', 'minecraft:mace'] }
}

const PACKS = { mine: ['my', MINE], newer: ['new', NEWER], higher: ['minecraft', HIGHER] }

/** Lays the packs of these names (`mine`, `newer`, `higher`) into the world in `folder`. */
export function writeDataPacks (folder, names) {
  for (const name of names) {
    if (!PACKS[name]) throw new Error(`no data pack ${name}, only ${Object.keys(PACKS).join(' and ')}`)
    const [space, files] = PACKS[name]
    const pack = path.join(folder, 'datapacks', name)
    fs.mkdirSync(pack, { recursive: true })
    fs.writeFileSync(path.join(pack, 'pack.mcmeta'), JSON.stringify({ pack: { description: `Refract's test pack ${name}`, min_format: FORMAT, max_format: FORMAT } }))
    for (const [file, value] of Object.entries(files)) {
      const to = path.join(pack, 'data', space, `${file}.json`)
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.writeFileSync(to, JSON.stringify(value, null, 1))
    }
  }
}
