// Why a stand-in is what it is, where nothing nearer can be done: `[class, items, stand-ins, reason]`. The
// first that fits every item of a row counts. A row without one is open.
const NOT_HELD_BACK = 'Up to 1.12.2 the game says nothing to the server of a block it thinks can\'t go there, and an old plant or torch goes few places. ' +
  'So it is an item, which the game lets be used anywhere. The block shows up when the server has answered.'
const AS_ITEM = /_dye$|^(apple|blaze_powder|blaze_rod|bone|bone_meal|cocoa_beans|flint|glowstone_dust|ink_sac|lapis_lazuli|nether_wart|rabbit_hide|stick|sugar_cane|wheat)$/
const PLACED = /candle$|lantern$|campfire$|_rod$|coral(_fan)?$|roots$|vines$|sprouts$|_bud$|dripleaf$|petals$|_dry_grass$|_fungus$|_berries$|^(ice_crystal|light|scaffolding|pointed_dripstone|sculk_vein|glow_lichen|leaf_litter|spore_blossom|amethyst_cluster|pale_hanging_moss|resin_clump|wildflowers|cactus_flower|shelf_mushroom|wither_rose|sulfur_spike|icicle)$/
const REASONS = [
  ['places', /_cushion$/, /_carpet$/, 'Looks like one, and there is one of each color. The carpet is gone when the server has answered.'],
  ['kind', /_cushion$/, /_carpet$/, 'Looks like one, and there is one of each color. An armor stand is put down the same way, but all 16 would look alike.'],
  ['stack', /_cushion$/, /_carpet$/, 'Nothing colored has a limit of 16. The server takes the rest back.'],
  ['places', PLACED, AS_ITEM, NOT_HELD_BACK],
  ['kind', PLACED, AS_ITEM, NOT_HELD_BACK],
  ['*', /^(brown|black|blue|white)_dye$/, /^(cocoa_beans|ink_sac|lapis_lazuli|bone_meal)$/, 'This was the dye before 1.14.'],
  ['kind', /_bundle$|^bundle$/, /^saddle$/, 'Leather, one to a slot, and nothing happens when it is used.'],
  ['kind', /azalea$/, /_leaves$/, 'The block is shown as leaves too.'],
  ['*', /_chain$|^(sniffer_egg|decorated_pot)$/, /^(nether_brick_fence|.*_mushroom_block|terracotta)$/, 'The block is shown as this too. It is at least as big as the real one, because the server puts a player back who walks into more than they see.'],
  ['kind', /^mangrove_propagule$/, /_sapling$/, 'It is a sapling.'],
  ['kind', /^(ice_crystal|icicle|sulfur_spike)$/, /^(amethyst_cluster|pointed_dripstone)$/, 'The same shape.'],
  ['kind', /^totem_of_undying$/, /^golden_horse_armor$/, 'Gold, one to a slot, and nothing happens when it is used.'],
  ['kind', /^shulker_shell$/, /_dye$/, 'Nothing of the kind is that old, and the color is right.'],
  ['kind', /^dragon_breath$/, /_dye$/, 'An empty bottle would be filled at water.'],
  ['made of', /_wool_(stairs|slab)$/, /_(stairs|slab)$/, 'Wool has none then, and wood has them in the most colors.'],
  ['made of', /^snow_brick_/, /^(quartz|diorite|cobblestone)_/, 'Snow has no such shape then, and this is the whitest.'],
  ['kind', /shulker_box$/, /_chest$/, 'The oldest thing that opens like one.'],
  ['stack', /shulker_box$/, /_chest$/, 'No block of the time has a limit of one. The server doesn\'t let two of them stay together.'],
  ['*', /^shield$/, /_sword$/, '1.8 guards with a sword.'],
  ['use', /_spear$|^(trident|mace)$/, /_sword$/, 'A sword is the nearest weapon, and 1.8 guards with every one. The server hears of each hit, and when the button is let go.'],
  ['use', /^(goat_horn|brush|spyglass)$|bundle$/, /./, 'The game repeats the use while the button is down, and the server hears when it is let go.'],
  ['stack', /^(powder_snow|sulfur_cube)_bucket$/, /^bucket$/, 'Every other bucket pours something out or is drunk.'],
  ['stack', /^goat_horn$/, /^bone$/, 'What has a limit of one then is a tool, is worn, or is ridden. The server doesn\'t let two of them stay together.'],
  ['stack', /^spyglass$/, /^compass$/, 'What has a limit of one then is a tool, is worn, or is ridden. The server doesn\'t let two of them stay together.'],
  ['stack', /_banner_pattern$/, /^paper$/, 'Nothing like paper has a limit of one then. The server doesn\'t let two of them stay together.'],
  ['stack', /^debug_stick$/, /^stick$/, 'An operator\'s tool, and a stick to look at.'],
  ['stack', /^straw_bed$/, /_bed$/, 'No other bed stacks.'],
  ['stack', /^(honey|ominous)_bottle$/, /^(potion|honey_bottle)$/, 'Nothing else that is drunk has a higher limit then. What the server gives stays together.'],
  ['use', /^knowledge_book$/, /_book$/, 'The game has no recipe book to show. The server learns that it was used.'],
  ['language', /_banner_pattern$/, /_banner_pattern$/, 'The game calls every pattern the same then. The English name says which one it is.'],
  ['language', /_smithing_template$/, /./, 'The game calls every template the same then. The English name says which one it is.'],
  ['language', /^smooth_(red_)?sandstone$|^(shulker_box|structure_block)$/, /./, 'Up to 1.12.2 a name on an item is plain text, which the game can\'t translate.'],
  ['wear', /^wolf_armor$/, /_horse_armor$/, 'No animal\'s armor wears out then, and what does is a tool or worn by the player.'],
  ['made of', /./, /^(end_rod|sugar_cane)$/, 'One click is enough to break it. It is gone when the server is through.'],
  ['made of', /./, /./, 'Dug at the server\'s speed.']
]

export function reasonFor (kind, items, shown) {
  return REASONS.find(([c, which, as]) => (c === kind || c === '*') && items.every(i => which.test(i)) && as.test(shown.replace('*', 'red')))?.[3] ?? null
}
