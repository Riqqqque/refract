// docs/BLOCK_LOOKS.md: which newer blocks each older game with a pack shows as they are, which it can't, and why.
import { WHY } from './match.js'

/** What `made.json` keeps of what blocks.js chose for one version. */
export function counts ({ missing, shown, left, spare, free }) {
  return {
    missing: missing.length,
    shown: shown.length,
    coats: left.filter(l => l.coat).length,
    left: Object.fromEntries(Object.keys(WHY).map(why => [why, left.filter(l => l.why === why && !l.coat).length]).filter(([, n]) => n)),
    spare: spare.length,
    used: spare.length - free.length
  }
}

// Blocks by the last word of their names, where enough end alike: `stairs: deepslate_tile, mud_brick`.
function names (blocks) {
  const kinds = new Map()
  for (const b of blocks) {
    const at = b.name.lastIndexOf('_')
    const [first, last] = [b.name.slice(0, Math.max(at, 0)), b.name.slice(at + 1)]
    kinds.set(last, [...kinds.get(last) ?? [], first])
  }
  const large = [...kinds].filter(([, all]) => all.length > 3).sort((a, b) => b[1].length - a[1].length)
  const rest = [...kinds].filter(([, all]) => all.length <= 3).flatMap(([last, all]) => all.map(first => first ? `${first}_${last}` : last)).sort()
  return [...large.map(([last, all]) => `**${last}** (${all.length}): ${all.sort().map(first => first || 'plain').join(', ')}`), ...rest.length ? [rest.join(', ')] : []].join('<br>')
}

// The heads of the first table's columns.
const SHORT = {
  same: 'Look right already',
  code: 'Drawn by code',
  nothing: 'Invisible',
  unread: 'Model not readable',
  shape: 'None of its shape',
  clear: 'None see-through',
  light: 'Gives light',
  quick: 'Break at a touch',
  room: 'All taken'
}

// By `by` of carriers.js, what a state says that shows nowhere.
const OF = {
  NoteBlock: 'A note block\'s instrument and signal, for each of its 25 notes',
  DoorBlock: 'A door with a signal, for doors',
  WeatheringCopperDoorBlock: 'A copper door with a signal, for doors',
  TrapDoorBlock: 'A trapdoor with a signal, for trapdoors',
  WeatheringCopperTrapDoorBlock: 'A copper trapdoor with a signal, for trapdoors',
  FenceGateBlock: 'A fence gate with a signal, for fence gates',
  TripWireBlock: 'What is on a tripwire, what it is tied to, and that it is cut',
  LeavesBlock: 'How far leaves are from a log, and that a player placed them',
  CherryLeavesBlock: 'How far cherry leaves are from a log, and that a player placed them',
  MangroveLeavesBlock: 'How far mangrove leaves are from a log, and that a player placed them',
  TintedParticleLeavesBlock: 'How far leaves are from a log, and that a player placed them',
  UntintedParticleLeavesBlock: 'How far cherry and pale oak leaves are from a log, and that a player placed them',
  BeehiveBlock: 'How much honey a hive or a nest has, but for a full one',
  WeightedPressurePlateBlock: 'How heavy what is on a gold or iron plate is',
  DaylightDetectorBlock: 'How strong a daylight detector\'s signal is',
  TargetBlock: 'How strong a target\'s signal is',
  LecternBlock: 'A lectern\'s signal',
  HopperBlock: 'That a signal holds a hopper',
  DispenserBlock: 'That a dispenser has a signal',
  DropperBlock: 'That a dropper has a signal',
  CrafterBlock: 'That a crafter has a signal, or works',
  SaplingBlock: 'That a sapling is about to grow',
  MangrovePropaguleBlock: 'That a planted propagule is about to grow, and its age',
  KelpBlock: 'The age of kelp',
  WeepingVines: 'The age of weeping vines',
  WeepingVinesBlock: 'The age of weeping vines',
  TwistingVines: 'The age of twisting vines',
  TwistingVinesBlock: 'The age of twisting vines',
  CaveVinesBlock: 'The age of cave vines',
  SugarCaneBlock: 'The age of sugar cane',
  CactusBlock: 'The age of a cactus',
  FireBlock: 'The age of a fire on the ground, for soul fire',
  FarmBlock: 'How wet farmland is, but for the wettest',
  FarmlandBlock: 'How wet farmland is, but for the wettest',
  CarrotBlock: 'The age of carrots, where two look the same',
  PotatoBlock: 'The age of potatoes, where two look the same',
  NetherWartBlock: 'The age of nether wart, where two look the same',
  ChorusFlowerBlock: 'The age of a chorus flower, but for a dead one',
  TntBlock: 'TNT that goes off when it is dug',
  CreakingHeartBlock: 'Whether a creaking heart grew by itself',
  SculkSensorBlock: 'How strong a sculk sensor\'s signal is, and that it rests',
  CalibratedSculkSensorBlock: 'How strong a calibrated sculk sensor\'s signal is, and that it rests',
  waxed: 'Copper with wax, which looks like copper without',
  infested: 'Stone with a silverfish in it',
  petrified: 'The oak slab from before 1.3',
  'two slabs': 'Two slabs on each other, where a whole block looks the same',
  'mushroom inside': 'A mushroom block with no skin on any side'
}

function said (by) {
  if (!OF[by]) throw new Error(`report.js doesn't know what ${by} is`)
  return OF[by]
}

/** The document. `packs` are [{ version, versions, chosen }], newest last, with what blocks.js chose. */
export function report (packs) {
  const coats = ({ left }) => left.filter(l => l.coat).map(l => l.block)
  const rest = ({ left }, why) => left.filter(l => l.why === why && !l.coat).map(l => l.block)
  const reasons = Object.keys(WHY).filter(why => packs.some(p => rest(p.chosen, why).length))
  const kinds = [...new Set(packs.flatMap(p => p.chosen.spare.map(s => said(s.by))))]
  const of = (list, kind) => list.filter(s => said(s.by) === kind).length
  const used = ({ spare, free }, kind) => of(spare, kind) ? `${of(spare, kind) - of(free, kind)} of ${of(spare, kind)}` : ''
  const total = kind => packs.reduce((n, p) => n + of(p.chosen.spare, kind), 0)
  const row = cells => `| ${cells.join(' | ')} |`
  return `<!-- GENERATED by tools/textures/build.js. Do not edit by hand. -->

# Newer blocks on older versions, as they are

An older game has no picture of a newer block. With \`newer_textures\` Refract gives it one, by a resource pack made of Minecraft's own
models and textures. The block then goes to the game as a *spare state*: a state of one of the game's own blocks that looks and acts
just like another state of it. The real block goes as that other one. [LEGACY_TEXTURES.md](dev/LEGACY_TEXTURES.md) tells how it works.

A game has only so many of those, so not every block can have its look. One gets it only if all its states can, and if it isn't worse
than its stand-in in what a player bumps into, sees by or waits for. Blocks that players meet most go first: what the ground is made of,
what stands on it or lies in it, and what is crafted. The rest go as the closest block the game has, as before.

A lichen, a sculk vein or a clump of resin can lie on any of six sides, and pale moss climbs on any of four: 64 looks and more. Where a
game has no room for them all, one that lies on several sides is drawn on one or two of them.

From 1.9 on a block no state is left for keeps its stand-in, and Refract [lays displays over it](dev/LEGACY_TEXTURES.md#displays-over-a-stand-in)
that look like the newer block, if they cover the stand-in whole. Up to 1.19.3, which has no displays, armor stands nobody sees do the same.
At most 1,024 displays or 512 stands are out at a time, for the nearest such blocks up to 32 blocks away. Farther off a player sees the stand-in.
A server can allow fewer, or none (\`newer_textures_displays\` in [the settings](../plugin/README.md#settings)).

This page says what Refract sends. What was seen in Mojang's own game is in
[LEGACY_TEXTURES.md](dev/LEGACY_TEXTURES.md#how-it-works).

## By version

${row(['Version', 'Not in that game', 'Shown as they are', 'By displays', ...reasons.map(why => SHORT[why]), 'Spare states used'])}
${row(Array(5 + reasons.length).fill('---'))}
${packs.map(({ versions, chosen: c }) => row([versions, c.missing.length, `**${c.shown.length}**`, coats(c).length ? `**${coats(c).length}**` : '', ...reasons.map(why => rest(c, why).length), `${c.spare.length - c.free.length} of ${c.spare.length}`])).join('\n')}

## Where the spare states come from

What tells the states of a row apart shows nowhere in the game. Each cell is how many of them are in use, of how many there are.

${row(['What', ...packs.map(p => p.versions)])}
${row(Array(1 + packs.length).fill('---'))}
${kinds.sort((a, b) => total(b) - total(a)).map(kind => row([kind, ...packs.map(p => used(p.chosen, kind))])).join('\n')}

${packs.map(({ versions, chosen: c }) => `## ${versions}

| | Blocks |
|---|---|
${[['Shown as they are', c.shown.filter(s => !s.fewer).map(s => s.block)], ['Shown on fewer sides than they are on', c.shown.filter(s => s.fewer).map(s => s.block)], ['Shown by displays over the stand-in', coats(c)], ...reasons.map(why => [WHY[why][0].toUpperCase() + WHY[why].slice(1), rest(c, why)]), ['Of these, shown by displays in most of their states', c.left.filter(l => l.some).map(l => l.block)]].filter(([, blocks]) => blocks.length).map(([why, blocks]) => row([`${why} (${blocks.length})`, names(blocks)])).join('\n')}`).join('\n\n')}
`
}
