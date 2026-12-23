// What is tried: every item that places a block, and every block with every item that does something to it.
import { targetData } from '../registry-audit.js'
import { loadVersion } from '../versions.js'

// Items named otherwise than the block they place.
const PLACES = {
  redstone: 'redstone_wire', string: 'tripwire', wheat_seeds: 'wheat', beetroot_seeds: 'beetroots', carrot: 'carrots', potato: 'potatoes',
  melon_seeds: 'melon_stem', pumpkin_seeds: 'pumpkin_stem', torchflower_seeds: 'torchflower_crop', pitcher_pod: 'pitcher_crop',
  cocoa_beans: 'cocoa', sweet_berries: 'sweet_berry_bush', glow_berries: 'cave_vines', powder_snow_bucket: 'powder_snow',
  water_bucket: 'water', lava_bucket: 'lava'
}
// Only operators can place these.
const NOT_IN_SURVIVAL = /command_block|^(?:structure_block|structure_void|jigsaw|barrier|light|test_block|test_instance_block|spawner|trial_spawner|vault)$|_spawn_egg$/

/** The ground a block grows or stands on, or null for grass. */
export function ground (block) {
  if (/^(?:wheat|beetroots|carrots|potatoes|melon_stem|pumpkin_stem|torchflower_crop|pitcher_crop|attached_.*_stem)$/.test(block)) return 'farmland[moisture=7]'
  if (block === 'nether_wart') return 'soul_sand'
  if (/^(?:cactus|cactus_flower|dead_bush|short_dry_grass|tall_dry_grass)$/.test(block)) return 'sand'
  if (/^chorus_/.test(block)) return 'end_stone'
  if (/^(?:crimson|warped)_(?:roots|fungus)$|^nether_sprouts$/.test(block)) return 'warped_nylium'
  if (/dripleaf/.test(block)) return 'clay'
  if (/^(?:fire|redstone_wire|.*_mushroom|bamboo.*)$/.test(block)) return block.startsWith('bamboo') ? null : 'podzol'
  if (block === 'soul_fire') return 'soul_soil'
  return null
}

/** The wall a block needs, or null for stone. */
export const wall = block => block === 'cocoa' ? 'jungle_log' : null

/** Every item that places a block in survival: `{ item, block }`. */
export function placing () {
  const { itemRows, blockRows } = targetData(loadVersion(779))
  const blocks = new Set(blockRows.map(b => b.name))
  return itemRows.map(i => ({ item: i.name, block: PLACES[i.name] ?? i.name })).filter(c => blocks.has(c.block) && c.block !== 'air' && !NOT_IN_SURVIVAL.test(c.item))
}

// What a player holds when they click a block. An empty hand comes first.
export const HELD = [
  null, 'stone', 'bone_meal', 'iron_shovel', 'iron_axe', 'iron_hoe', 'shears', 'bucket', 'water_bucket', 'lava_bucket', 'powder_snow_bucket',
  'glass_bottle', 'honeycomb', 'flint_and_steel', 'candle', 'red_dye', 'glow_ink_sac', 'ink_sac', 'book', 'music_disc_cat', 'brick', 'glowstone',
  'poppy', 'oak_sign', 'wheat_seeds', 'ender_eye', 'leather_boots', 'brush', 'copper_ingot', 'resin_brick'
]

/** Every block of 26.4.1 by name, with the state that is worth clicking. */
export function blocks () {
  const { blockRows } = targetData(loadVersion(779))
  const FLOOR = '[down=true]'; const WALLS = '[north=true,east=true,south=true,west=true]'
  const STATES = {
    composter: ['[level=0]', '[level=8]'], cauldron: [''], water_cauldron: ['[level=3]', '[level=1]'], cake: ['', '[bites=5]'],
    // No state here says where a block faces: `setup` turns it to the player, on whichever side of them it comes to stand.
    chiseled_bookshelf: ['', '[slot_0_occupied=true]'], sweet_berry_bush: ['[age=3]'], cave_vines: ['[berries=true]'],
    cave_vines_plant: ['[berries=true]'], bee_nest: ['[honey_level=5]'], beehive: ['[honey_level=5]'], respawn_anchor: ['[charges=0]'],
    end_portal_frame: ['[eye=false]'], farmland: [''],
    // On no side at all they are nowhere to be hit, and no game places them so.
    vine: [WALLS], glow_lichen: [FLOOR, WALLS], sculk_vein: [FLOOR, WALLS], resin_clump: [FLOOR, WALLS]
  }
  const skip = /^(?:air|cave_air|void_air|moving_piston|end_portal|nether_portal|end_gateway|bubble_column)$/
  return blockRows.filter(b => !skip.test(b.name)).flatMap(b => {
    const wants = STATES[b.name] ?? (/(?:^|_)candle(?:$|_)/.test(b.name) && b.states.some(s => s.name === 'lit') ? ['[lit=false]', '[lit=true]'] : [''])
    return wants.map(state => ({ block: b.name, state }))
  })
}

/** Whether a version's players have nothing there to aim at: water plants are water before 1.13, and nobody aims at a fire before 1.16. */
export const nothingToHit = (protocol, block) => protocol < 393
  ? /^(?:kelp|kelp_plant|seagrass|tall_seagrass|sea_pickle|fire|soul_fire)$/.test(block)
  : protocol < 735 && /^(?:soul_)?fire$/.test(block)
