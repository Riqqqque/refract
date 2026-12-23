// Send Calcite's tags through the whole chain to every client that has tags, and look for what a
// real client needs of them: every tag its code names, and members of its own registries. From 1.17 on they also say what digs a
// block, and engine/dig_speed.calx has to count with the same.
import { digTable, TOOLS } from '../lib/dig-table.js'
import { splitFrames } from '../lib/framing.js'
import { parsePacket } from '../lib/protocol.js'
import { targetData } from '../lib/registry-audit.js'
import { capturedTags, missingTags, refusesMissingTags, requiredTags, tagGroups } from '../lib/required-tags.js'
import { translate } from '../lib/sweep.js'
import { loadVersion, PROTOCOLS, toProtocol } from '../lib/versions.js'

const [xlate, ...clients] = process.argv.slice(2)
if (!xlate) throw new Error('usage: tags.js path/to/xlate [clients ...]')
const input = capturedTags()
// Tags whose members are known by name whatever the numbering, and that a newer version renamed or dropped.
const MEMBERS = [
  ['block', 'carpets', 477, 758, 'white_carpet black_carpet'],
  ['item', 'music_discs', 477, 766, 'music_disc_13 music_disc_wait'],
  ['item', 'tall_flowers', 573, 768, 'sunflower lilac peony rose_bush'],
  ['block', 'bamboo_plantable_on', 477, 774, 'grass_block podzol sand gravel bamboo'],
  ['block', 'mushroom_grow_block', 751, 774, 'mycelium podzol crimson_nylium warped_nylium'],
  ['block', 'non_flammable_wood', 735, 760, 'crimson_planks warped_wall_sign'],
  ['block', 'replaceable_plants', 757, 762, 'fern vine glow_lichen hanging_roots'],
  // What a plant can stand on, and what is heard underfoot.
  ['block', 'mineable/pickaxe', 755, 764, 'stone acacia_door acacia_trapdoor'],
  ['block', 'dirt', 755, 774, 'dirt grass_block podzol mycelium moss_block'],
  ['block', 'dirt', 759, 774, 'mud muddy_mangrove_roots'],
  ['block', 'inside_step_sound_blocks', 755, 762, 'snow powder_snow'],
  ['block', 'inside_step_sound_blocks', 762, 762, 'white_carpet moss_carpet crimson_roots']
]
// Blocks that stand in for something newer, and would be dug at the wrong speed with its tags.
const STRANGERS = [
  ['block', 'mineable/pickaxe', 755, 764, 'redstone_lamp'],
  ['block', 'needs_stone_tool', 755, 764, 'redstone_lamp']
]
const digging = digTable()
for (const protocol of (clients.length ? clients.map(toProtocol) : PROTOCOLS).filter(p => p >= 393)) {
  const version = loadVersion(protocol)
  const frames = splitFrames(translate(xlate, protocol, input))
  if (frames.length !== 1) throw new Error(protocol + ': expected one packet, got ' + frames.length)
  const r = parsePacket(version, 'play', 'toClient', frames[0].payload)
  if (!r.consumed || r.name !== 'tags') throw new Error(protocol + ': ' + (r.error || 'not a tags packet'))
  const errors = missingTags(protocol, r.data).map(name => name + ' is missing' + (refusesMissingTags(protocol) ? ', and the client disconnects' : ''))
  const groups = tagGroups(r.data)
  const { ids, blockRows, itemRows } = targetData(version)
  for (const [registry, valid] of ids) {
    for (const [name, members] of groups.get(registry) ?? []) {
      for (const id of members) if (!valid.has(id)) errors.push(`${registry} ${name} has the unknown ID ${id}`)
    }
  }
  const byName = {
    block: new Map(blockRows.map(row => [row.name, row.id])), item: new Map(itemRows.map(row => [row.name, row.id]))
  }
  for (const [registry, tag, from, to, names] of MEMBERS) {
    if (protocol < from || protocol > to) continue
    const members = groups.get('minecraft:' + registry)?.get('minecraft:' + tag)
    if (!members) errors.push(`${registry} ${tag} is missing`)
    else for (const name of names.split(' ')) if (!members.includes(byName[registry].get(name))) errors.push(`${registry} ${tag} lacks ${name}`)
  }
  for (const [registry, tag, from, to, names] of STRANGERS) {
    if (protocol < from || protocol > to) continue
    const members = groups.get('minecraft:' + registry)?.get('minecraft:' + tag) ?? []
    for (const name of names.split(' ')) if (members.includes(byName[registry].get(name))) errors.push(`${registry} ${tag} has ${name}`)
  }
  // The first version with the tags for that is 1.17.
  const states = protocol >= 755 && digging.get([...digging.keys()].filter(p => p >= protocol).sort((a, b) => a - b)[0])
  const told = TOOLS.map(tool => new Set(groups.get('minecraft:block')?.get('minecraft:mineable/' + tool) ?? []))
  const otherwise = !states ? [] : blockRows.filter(({ id, minStateId }) => states[minStateId] && String(states[minStateId].tools) !== String(TOOLS.filter((_, i) => told[i].has(id))))
  if (otherwise.length) errors.push(`engine/gen/digging.bin has other tools for ${otherwise.slice(0, 6).map(b => b.name).join(', ')}: run tools/blocks/digging.mjs`)
  if (errors.length) {
    console.error(protocol, errors.length, JSON.stringify(errors.slice(0, 8)))
    process.exitCode = 1
  } else console.log(protocol, [...groups.values()].reduce((n, g) => n + g.size, 0), requiredTags(protocol) ? 'PASS, all its code names' : 'PASS')
}
