// What colors the gray parts of a block, by the game's BlockColors class: the grass or the leaves of
// the biome, or one color everywhere.
const KINDS = Object.entries({
  grass: /^(grass_block|grass|short_grass|fern|potted_fern|tall_grass|large_fern|sugar_cane|bush|pink_petals|wildflowers)$/,
  leaves: /^((oak|jungle|acacia|dark_oak|mangrove)_leaves|vine)$/,
  litter: /^leaf_litter$/,
  stem: /^attached_(pumpkin|melon)_stem$/,
  own: /^(spruce_leaves|birch_leaves|lily_pad|redstone_wire|(pumpkin|melon)_stem|water|(water_)?cauldron|bubble_column)$/
})

/** What colors block `name`: a key of COLORS, `own` for something no other block has, or null. */
export function tintOf (name, facts) {
  if (!facts.tinted) return null
  const found = KINDS.find(([, names]) => names.test(name))
  if (!found) throw new Error(`nothing is known of what colors ${name}`)
  return found[0]
}

/**
 * One color for each, for a carrier the game doesn't color: grass and leaves of the plains, and the
 * litter of a forest (textures/colormap/dry_foliage at x 76, y 112). A stem at its fruit has the last color of a stem.
 */
export const COLORS = { grass: 0x91BD59, leaves: 0x77AB2F, litter: 0xA36D46, stem: 0xE0C71C }

/** The name of a picture painted in one of them: `$1` is the picture's. */
export const PAINTED = `refract:([a-z0-9_/]+)_(?:${Object.keys(COLORS).join('|')})`
