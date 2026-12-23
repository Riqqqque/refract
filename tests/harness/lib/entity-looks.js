// What a player notices of an entity's data, and what each entity can wear. The table of
// docs/ENTITIES.md is made with it (lib/entity-table.js); everything else there is measured.

/**
 * The synched fields a player can see, by what they show, with the page's words for them. A field that is
 * in no list here and not in `UNSEEN` stops the table, so that a new version's fields get a place.
 */
export const SEEN = {
  young: { 'AgeableMob.baby': 'baby', 'Zombie.baby': 'baby', 'Piglin.baby': 'baby', 'Zoglin.baby': 'baby' },
  kind: {
    'Axolotl.variant': 'colour', 'Bogged.sheared': 'sheared', 'Cat.variant': 'breed', 'Cat.collar_color': 'collar', 'Wolf.collar_color': 'collar', 'Chicken.variant': 'climate variant', 'CopperGolem.weather_state': 'weathering',
    'Cow.variant': 'climate variant', 'Fox.type': 'colour', 'Frog.variant': 'colour', 'Goat.has_left_horn': 'missing horn', 'Goat.has_right_horn': 'missing horn',
    'Horse.type_variant': 'colour', 'Llama.variant': 'colour', 'Mannequin.profile': 'skin', 'MushroomCow.type': 'colour', 'Painting.painting_variant': 'picture',
    'Panda.hidden_gene': 'personality', 'Panda.main_gene': 'personality', 'Parrot.variant': 'colour', 'Phantom.size': 'size', 'Pig.variant': 'climate variant',
    'Rabbit.type': 'colour', 'Salmon.type': 'size', 'Shulker.color': 'colour', 'TropicalFish.type_variant': 'pattern', 'Villager.villager_data': 'profession',
    'Wolf.variant': 'breed', 'Zombie.special_type': 'kind', 'ZombieNautilus.variant': 'climate variant', 'ZombieVillager.villager_data': 'profession'
  },
  shows: {
    'AreaEffectCloud.particle': 'particle', 'AreaEffectCloud.radius': 'size', 'Arrow.effect_color': 'colour of its effect', 'Cushion.color': 'colour',
    'Display$BlockDisplay.block_state': 'block', 'Display$ItemDisplay.item_stack': 'item', 'Display$TextDisplay.text': 'text', 'EyeOfEnder.item_stack': 'item',
    'Fireball.item_stack': 'item', 'Mannequin.description': 'line below its name', 'OminousItemSpawner.item': 'item', 'PrimedTnt.block_state': 'block', 'ThrowableItemProjectile.item_stack': 'item', 'ThrownTrident.foil': 'glint'
  },
  does: {
    'AbstractBoat.bubble_time': 'shaking over bubbles', 'Allay.dancing': 'dancing', 'Armadillo.armadillo_state': 'rolling up', 'Axolotl.playing_dead': 'playing dead',
    'Bee.flags': 'anger, nectar and stinger', 'Camel.dash': 'dash', 'Camel.last_pose_change_tick': 'sitting', 'Cat.is_lying': 'lying down', 'Cat.relax_state_one': 'relaxing',
    'CopperGolem.copper_golem_state': 'handling items', 'Creaking.is_active': 'glowing eyes', 'Creaking.is_tearing_down': 'falling apart', 'EndCrystal.beam_target': 'beam',
    'EnderDragon.phase': 'phase', 'Fox.flags': 'sitting, sleeping and pouncing', 'Frog.tongue_target': 'tongue', 'GlowSquid.dark_ticks_remaining': 'going dark when hit',
    'Mob.mob_flags': 'raised arms', 'Panda.eat_counter': 'eating', 'Panda.flags': 'rolling, sitting and sneezing', 'Panda.sneeze_counter': 'sneezing', 'Panda.unhappy_counter': 'shaking its head',
    'Piglin.is_charging_crossbow': 'loading a crossbow', 'Piglin.is_dancing': 'dancing', 'Pillager.is_charging_crossbow': 'loading a crossbow', 'PolarBear.standing': 'standing up',
    'PrimedTnt.fuse': 'fuse', 'Pufferfish.puff_state': 'puffing up', 'Raider.is_celebrating': 'celebrating', 'Shulker.attach_face': 'side it hangs on', 'Shulker.peek': 'opening',
    'Sniffer.state': 'sniffing and digging', 'SpellcasterIllager.spell_casting': 'casting', 'Strider.suffocating': 'shivering', 'TamableAnimal.flags': 'sitting and tame',
    'Vex.flags': 'charging', 'Warden.client_anger_level': 'heartbeat', 'Wolf.anger_end_time': 'anger', 'Zombie.drowned_conversion': 'shaking before it is a drowned', 'Zombie.frostbite_conversion': 'shaking before it is a frostbite'
  }
}

/**
 * Data that looks as if a client would refuse it and is right, by its field or its entity, with the first and last client it is
 * seen on. Anything else of the kind fails the check, and so does an entry that is no longer needed.
 */
export const KNOWN = [
  { type: /^(fishing_bobber|lightning_bolt)$/, clients: [47, 490], why: 'The jars before 1.14.4 have no register that ties these two to a class, so the tables have no data to compare with.' },
  { about: /^Allay\.(dancing|can_duplicate)$/, clients: [759, 759], why: 'The 1.19 allay lacks both, and a client up to 1.20.4 skips an index its entity does not have (`SynchedEntityData.assignValues`).' },
  { about: /^(ThrowableItemProjectile\.item_stack|ItemEntity\.item|Display\$BlockDisplay\.block_state)$/, clients: [107, 110], why: 'A thrown potion and a dropped item share a class for their item there, so each has it at 5 or at 6, whichever the game saw first. Both get it at both, and the client skips the index it lacks.' },
]

/** What a player does see, though not by the entity's data, which is all the table looks at. `clients` are the first and last it is so on, if not all. */
export const ELSEWHERE = [
  // `engine/steps/s770_771/ghastlings.calx`: a small ghast by an attribute, and before 1.20.5 a squid.
  { type: 'happy_ghast', field: 'AgeableMob.baby' },
  // `engine/steps/s767_768/sizes.calx`: the attribute `scale`, which came with 1.20.5.
  ...['dolphin', 'squid', 'glow_squid'].map(type => ({ type, field: 'AgeableMob.baby', clients: [766, 767] })),
  { type: 'salmon', field: 'Salmon.type', clients: [766, 767] },
  // `engine/steps/s772_773/figures.calx`: the entry in the list of players, from where these take the skin of the player they show.
  { type: 'mannequin', field: 'Mannequin.profile' }
]

/** Fields that change nothing a player sees, or only on a client that has them. */
export const UNSEEN = [
  /^AbstractArrow\.(in_ground|pierce_level)$/, /\.from_bucket$/, /\.age_locked$/, /\.sound_variant$/, /\.villager_data_finalized$/, /\.immune_to_zombification$/,
  /^AbstractBoat\.paddle_/, /^AbstractNautilus\.dash$/, /^AbstractVillager\.unhappy_counter$/, /^Allay\.can_duplicate$/, /^AreaEffectCloud\.waiting$/, /^Avatar\./,
  /^Bee\.anger_end_time$/, /^Creaking\.(can_move|home_pos)$/, /^Display\./, /^Dolphin\./, /^EndCrystal\.show_bottom$/, /^Enderman\.stared_at$/, /^Entity\./, /^ExperienceOrb\.value$/,
  /^FallingBlockEntity\.start_pos$/, /^FireworkRocketEntity\.(attached_to_target|shot_at_angle)$/, /^FishingHook\.biting$/, /^Fox\.trusted_id_/, /^Goat\.is_screaming_goat$/,
  /^HangingEntity\.direction$/, /^HappyGhast\./, /^Interaction\./, /^LivingEntity\./, /^Llama\.strength$/, /^Mannequin\.immovable$/, /^Ocelot\.trusting$/,
  /^Pig\.boost_time$/, /^Player\./, /^Skeleton\.stray_conversion$/, /^Sniffer\.drop_seed_at_tick$/, /^SnowGolem\.pumpkin$/, /^Strider\.boost_time$/, /^SulfurCube\.max_fuse$/,
  /^TamableAnimal\.owneruuid$/, /^ThrownTrident\.loyalty$/, /^Turtle\./, /^Display\$/
]

const list = text => text.split(' ')
const boats = (from, to, woods, first = 0) => list(woods).flatMap((wood, i) => [[`${wood}_boat`, 'boat'], ...from < 759 ? [] : [[`${wood}_chest_boat`, 'chest_boat']]].map(([type, as]) => ({ type: type.replace('bamboo_boat', 'bamboo_raft').replace('bamboo_chest_boat', 'bamboo_chest_raft'), as, field: 'Boat.type', value: i + first, from, to })))
/**
 * What an older game has as a kind of another type, with the value that says so in the entity's data, or
 * under another name. `to` is the first protocol where that is over.
 */
export const KINDS = [
  { type: 'zombified_piglin', as: 'zombie_pigman', to: 735 },
  { type: 'oak_boat', as: 'boat', to: 107 },
  { type: 'splash_potion', as: 'potion', to: 770 },
  { type: 'cat', as: 'ocelot', field: 'Ocelot.cat_type', value: 1, to: 477 },
  { type: 'lingering_potion', as: 'potion', from: 107, to: 770 },
  { type: 'elder_guardian', as: 'guardian', field: 'Guardian.guardian_flags', value: 4, to: 315 },
  ...['donkey', 'mule', 'zombie_horse', 'skeleton_horse'].map((type, i) => ({ type, as: 'horse', field: 'Horse.horse_type', value: i + 1, to: 315 })),
  { type: 'wither_skeleton', as: 'skeleton', field: 'Skeleton.skeleton_type', value: 1, to: 315 },
  { type: 'stray', as: 'skeleton', field: 'Skeleton.skeleton_type', value: 2, from: 210, to: 315 },
  { type: 'husk', as: 'zombie', field: 'Zombie.zombie_type', value: 6, from: 210, to: 315 },
  { type: 'zombie_villager', as: 'zombie', field: 'Zombie.zombie_villager', value: 1, to: 107 },
  { type: 'zombie_villager', as: 'zombie', field: 'Zombie.zombie_type', value: 1, from: 107, to: 315 },
  ...boats(107, 759, 'oak spruce birch jungle acacia dark_oak'),
  ...boats(759, 761, 'oak spruce birch jungle acacia dark_oak mangrove'),
  ...boats(761, 762, 'oak spruce birch jungle acacia dark_oak mangrove bamboo'),
  ...boats(762, 768, 'oak spruce birch jungle acacia cherry dark_oak mangrove bamboo')
]
/**
 * What the steps make out of other entities, for a client that has nothing like it: a list of `{ as, called, lost }`,
 * with `as` what the entity itself is spawned as, and in `lost` what the player misses, if anything. It has the size
 * of the real one: these stands are markers, which nobody can hit.
 */
export const MADE = {
  text_display: [{ as: 'armor_stand', called: 'Name of an invisible Armor Stand for each line', lost: 'size, turning, alignment, background, shadow and see-through letters' }],
  block_display: [{ as: 'armor_stand', called: 'its item on the head of an invisible Armor Stand', lost: 'the exact size, all of its state but the way it faces, sliding, glowing and anything under a fifth of a block' }],
  item_display: [{ as: 'armor_stand', called: 'a dropped item on an invisible Armor Stand, or worn by it', lost: 'the exact size, sliding, and turning unless it is a block' }],
  interaction: [{ as: 'armor_stand', called: 'nothing to see, but invisible entities to click all over its area', lost: 'clicks on it while it rides a mob or a player' }],
  ominous_item_spawner: [
    { as: 'armor_stand', called: 'a dropped item on an invisible Armor Stand', lost: 'growing' },
    { as: 'item_display', called: 'an Item Display of its item, as large as a dropped one', lost: 'growing and turning' }
  ],
  cushion: [
    { as: 'armor_stand', called: 'a Falling Block of a carpet in its color, a quarter as high and clicked a whole block high, with an invisible seat', lost: 'three quarters of its height' },
    { as: 'interaction', called: 'a Block Display of a carpet in its color, four times as high as a carpet' }
  ]
}

/**
 * Entities a client shows larger or smaller than their type is, as `[width, height]`: by the `value` of a `field`, or
 * by what the steps say beside the data, for the clients `from` up to before `to`. The old games' sizes are read in their jars.
 */
export const SIZES = [
  { as: 'skeleton', field: 'Skeleton.skeleton_type', value: 1, to: 107, size: [0.72, 2.535] },
  { as: 'skeleton', field: 'Skeleton.skeleton_type', value: 1, from: 107, to: 315, size: [0.7, 2.4] },
  { as: 'magma_cube', field: 'Slime.size', value: 2, to: 107, size: [1.02, 1.02] },
  // `engine/steps/s772_773/golems.calx`: the attribute `scale`, which came with 1.20.5.
  { type: 'copper_golem', as: 'iron_golem', from: 766, to: 773, size: [0.51, 0.98] }
]

const HUMANS = list('armor_stand bogged drowned frostbite giant husk mannequin parched piglin piglin_brute player skeleton stray wither_skeleton zombie zombie_villager zombified_piglin')
/** What a player can see on the entities of the newest version, by the slots of `entity_equipment`. */
export const WEARS = Object.fromEntries([
  ...HUMANS.map(t => [t, 'hand armor']),
  ...list('allay copper_golem fox illusioner panda pillager vindicator wandering_trader witch villager').map(t => [t, 'hand']),
  ...list('donkey mule pig strider camel camel_husk').map(t => [t, 'saddle']),
  ...list('horse nautilus skeleton_horse zombie_horse zombie_nautilus').map(t => [t, 'body saddle']),
  ...list('happy_ghast llama trader_llama wolf').map(t => [t, 'body'])
].map(([t, slots]) => [t, list(slots)]))

/** What the models of older clients draw, where that is less than what the packet can hold. */
export const DRAWN = {
  ...WEARS,
  zombie_pigman: ['hand', 'armor'],
  vex: ['hand'],
  // An older horse has its saddle and armour in its data.
  horse: ['body', 'saddle']
}
// 1.21.5 is the first with a saddle for undead horses (`ModelLayers.ZOMBIE_HORSE_SADDLE`), and 1.21.11
// the first with armour (`UNDEAD_HORSE_ARMOR`).
export const draws = (type, slot, protocol) => {
  if (type === 'wolf') return protocol >= 766
  if (type === 'skeleton_horse' || type === 'zombie_horse') return protocol >= (slot === 'body' ? 774 : 770)
  return (DRAWN[type] ?? []).includes(slot)
}

/** The slot of `entity_equipment` and an item of the newest version for it. */
export const SLOTS = { hand: 0, armor: 5, body: 6, saddle: 7 }
export const WORN = {
  hand: () => 'iron_sword',
  armor: () => 'iron_helmet',
  saddle: () => 'saddle',
  body: type => /llama/.test(type) ? 'red_carpet' : /nautilus/.test(type) ? 'iron_nautilus_armor' : type === 'wolf' ? 'wolf_armor' : type === 'happy_ghast' ? 'red_harness' : 'iron_horse_armor'
}
