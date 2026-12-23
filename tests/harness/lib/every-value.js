// Every packet of the newest version with every value its game has for each field, one at a time: what a server
// could send a player in play. `tools/texts` holds what a client gets of it to the client's own game.
import { createPublicKey } from 'node:crypto'
import { createRequire } from 'node:module'
import { casesFor } from './semantic-cases.js'
import { meaningOf } from './semantic-fields.js'
import { names } from './semantic-sweep.js'
import { blockStates, registry } from './semantics.js'
import { packetTable } from './protocol.js'

const nbt = createRequire(import.meta.url)('prismarine-nbt')
const t = nbt
const id = s => t.string(`minecraft:${s}`)
const STATE = 'play'

/** Packets another sweep sends in full, or that only move the connection on. */
const ELSEWHERE = /^(map_chunk|update_light|declare_commands|tags|start_configuration|transfer|kick_disconnect|custom_payload|debug_\w+|store_cookie|cookie_request)$/
/** Shared types, each explored in the packet that comes first here and plain in the others. */
const SHARED = [
  ['set_slot', ['slot', 'Slot', 'ItemStackTemplate']],
  ['world_particles', ['Particle', 'particleData', 'particle']],
  ['entity_metadata', ['entityMetadata']],
  ['recipe_book_add', ['RecipeDisplay', 'SlotDisplay']]
]

const all = (name, version) => [...registry(name, version.protocol).values()].map(n => n.replace(/^minecraft:/, ''))
const withProperties = version => {
  const out = new Map()
  for (const state of blockStates(version.protocol)) {
    const [, name, first] = /^([^[]+)(?:\[([^=]+)=)?/.exec(state)
    if (first && !out.has(name)) out.set(name, first)
  }
  return [...out]
}

/** What stands in a component that is written as NBT, by its name. The first is the plain one. */
const WRITTEN = {
  custom_name: () => [t.string('refract')],
  item_name: () => [t.string('refract')],
  lore: () => [t.string('refract')],
  sign_text_front: () => [t.string('refract')],
  sign_text_back: () => [t.string('refract')],
  custom_data: () => [t.comp({ a: t.int(1) }), t.comp({})],
  bucket_entity_data: () => [t.comp({ Health: t.float(3) }), t.comp({})],
  entity_data: () => [t.comp({ Health: t.float(3) }), t.comp({})],
  block_entity_data: () => [t.comp({ a: t.int(1) }), t.comp({})],
  intangible_projectile: () => [t.comp({})],
  map_decorations: v => all('map_decoration_type', v).map(type => t.comp({ '+': t.comp({ type: id(type), x: t.double(40), z: t.double(-8), rotation: t.float(180) }) })),
  debug_stick_state: v => withProperties(v).map(([block, property]) => t.comp({ [`minecraft:${block}`]: t.string(property) })),
  recipes: () => [t.list(t.string(['minecraft:stick', 'minecraft:sulfur_bricks']))],
  container_loot: () => [t.comp({ loot_table: id('chests/simple_dungeon'), seed: t.long([0, 5]) }), t.comp({ loot_table: id('chests/abandoned_camp') })],
  lock: v => [
    t.comp({ items: id('stick') }), t.comp({}), t.comp({ items: t.string('#minecraft:planks') }), t.comp({ count: t.comp({ min: t.int(2) }) }),
    ...['sulfur_bricks', 'copper_sword', 'pale_oak_log', 'leaf_litter', 'music_disc_lava_chicken'].map(item => t.comp({ items: id(item) })),
    t.comp({ items: t.list(t.string(['minecraft:stick', 'minecraft:copper_sword'])) }),
    t.comp({ components: t.comp({ 'minecraft:custom_name': t.string('Key') }) }),
    t.comp({ components: t.comp({ 'minecraft:rarity': t.string('epic') }) }),
    t.comp({ components: t.comp({ 'minecraft:damage': t.int(3) }) }),
    t.comp({ components: t.comp({ 'minecraft:swing_animation': t.comp({ type: t.string('stab'), duration: t.int(4) }) }) }),
    t.comp({ predicates: t.comp({ 'minecraft:damage': t.comp({ durability: t.int(3) }) }) }),
    t.comp({ predicates: t.comp({ 'minecraft:enchantments': t.list(t.comp([{ enchantments: id('lunge') }])) }) }),
    t.comp({ predicates: t.comp({ 'minecraft:custom_data': t.string('{a:1}') }) })
  ]
}

/** What stands in a string that names something, by where it is. */
const NAMED = [
  [/<damage_resistant>|bypassedBy|damageReductions/, ['minecraft:is_fire', 'minecraft:is_explosion', 'minecraft:bypasses_shield']],
  [/<provides_banner_patterns>/, ['minecraft:pattern_item/flower', 'minecraft:pattern_item/flow', 'minecraft:pattern_item/bordure_indented']],
  [/<tool>/, ['minecraft:mineable/pickaxe', 'minecraft:incorrect_for_copper_tool', 'minecraft:sword_instantly_mines', 'minecraft:incorrect_for_wooden_tool']],
  [/<repairable>/, ['minecraft:planks', 'minecraft:copper_tool_materials', 'minecraft:repairs_copper_armor', 'minecraft:repairs_wolf_armor']],
  [/<equippable>.*(entities|entit)/i, ['minecraft:undead', 'minecraft:can_wear_horse_armor', 'minecraft:can_wear_nautilus_armor', 'minecraft:can_equip_saddle']],
  [/<mob_visibility>/, ['minecraft:undead', 'minecraft:skeletons']],
  [/blockSet/, ['minecraft:planks', 'minecraft:logs']],
  [/<tag>|craftingRequirements|\.input\.name$/, ['minecraft:planks', 'minecraft:wool', 'minecraft:copper_tool_materials']]
]

/** The same for what a packet or a list entry has as NBT, by where it is. */
const WRITTEN_AT = [
  [/style$|styling$/, () => [t.comp({ color: t.string('red') }), t.comp({})]],
  [/^dialog/, () => [t.comp({ type: id('notice'), title: t.string('refract') })]],
  [/bees\[\]|entityData|nbtData/, () => [t.comp({ a: t.int(1) }), t.comp({})]]
]

/** What a server only sends some of, though the newest game reads more: packet, place and values, plain one first. */
const ONLY = [
  // The hotbar.
  ['held_item_slot', /^slot$/, () => [1, 0, 2, 3, 4, 5, 6, 7, 8]],
  // One thing in one place: the ingredients of a recipe with a shape have to fill it.
  ['recipe_book_add', /<crafting_shaped>\.(width|height)$/, () => [1]],
  // The columns of a horse's chest. The widest is a llama's.
  ['open_horse_window', /^nbSlots$/, () => [1, 0, 2, 3, 4, 5]],
  // `StonecutterRecipe`: its display is the stack it makes.
  ['declare_recipes', /^stoneCutterRecipes\[\]\.slotDisplay\.type$/, v => [[...registry('slot_display', v.protocol)].find(([, name]) => /item_stack$/.test(name))[0]]]
]

const long = n => 'Wide words '.repeat(n).slice(0, n)
/** What a player writes, by packet and place: plain, empty, as long as their game lets them, and in letters of more than a byte. */
const TYPED = [
  [/^(chat|chat_message|chat_preview)$/, /message$|query$/, p => ['hello', long(p < 315 ? 100 : 256), 'søt 😀 §', 'https://example.org/a?b=c']],
  [/^chat$/, /message$/, () => ['/help']],
  [/^chat_command/, /command$/, () => ['help', `me ${long(253)}`, 'me søt 😀']],
  [/^name_item$/, /name$/, p => ['Blade', '', long(p < 393 ? 30 : p < 755 ? 35 : 50), 'søt 😀']],
  [/^edit_book$/, /pages\[\]$/, () => ['One page', '', long(255), long(1023), 'a line\nand one more\n', 'søt 😀']],
  [/^edit_book$/, /title$/, () => ['Title', long(15), long(32), 'søt 😀']],
  [/^update_sign$/, /text\d$/, p => p < 107 ? ['"A line"', '""', '{"text":"A line"}', JSON.stringify(long(40)), '"søt 😀"'] : ['A line', '', long(40), 'søt 😀']],
  [/^tab_complete$/, /text$/, () => ['/gamemode ', '/', '', 'Ste', `/say ${long(200)}`]],
  [/^update_command_block/, /command$/, () => ['say hi', '', `/say ${long(32000)}`]],
  [/^settings$/, /locale$/, p => p < 315 ? ['en_US', 'nb_NO'] : ['en_us', 'nb_no', 'val_es', 'tlh_aa']],
  [/^resource_pack_receive$/, /hash$/, () => ['0'.repeat(40), '']],
  [/^update_structure_block$/, /name$/, () => ['minecraft:igloo/top', '', 'house']],
  [/^update_structure_block$/, /metadata$/, () => ['', 'chest']],
  [/^update_jigsaw_block$/, /jointType$/, () => ['aligned', 'rollable']],
  [/^set_game_rule$/, /value$/, () => ['true', 'false', '3']],
  [/^set_test_block$/, /message$/, () => ['', 'done']]
]
/** What a client sends once, or only as the answer to something no server of ours asks: another check has it. For the stacks see `creative-stacks.js`, for channels and clicks `channels.js`. */
const ONCE = /^(set_creative_slot|custom_payload|custom_click_action|keep_alive|finish_configuration|configuration_acknowledged|debug_\w+)$/

/** What an older game's server reads and no player of it sends: packet, place, and which of the values, or all. */
const NEVER = [
  // What is in the hotbar the game goes to by itself, and asks for nothing (`Inventory.pickSlot`).
  [/^pick_item$/, /./, pick => !(pick >= 9 && pick <= 35)],
  [/^pick_item$/, /^$/],
  // Air, and a lit furnace, which was never an item.
  [/^(set_creative_slot|window_click)$/, /^item\.blockId$/, pick => ['0', '62'].includes(String(pick))],
  [/^set_creative_slot$/, /<(pot_decorations|container)>.*(decorations\[\]|itemId)$/, pick => String(pick) === '0'],
  // The grid of a table has nine places, and the player's own things 36.
  [/^prepare_crafting_grid$/, /craftingSlot$/, pick => !(pick >= 1 && pick <= 9)],
  [/^prepare_crafting_grid$/, /playerSlot$/, pick => pick > 35],
  // A painting is one of the server's list. 26.4 reads no other, and no server sends one.
  [/^set_creative_slot$/, /<painting\/variant>(@|\.~)/, pick => pick !== 'id'],
  // A chest that only opens for an item with a component 26.4 has under another name.
  [/^set_creative_slot$/, /<lock>$/, pick => /swing_animation/.test(JSON.stringify(pick))]
]
/** Whether a player's game could send this case. */
export const isSent = ({ packet, at, pick }) => !NEVER.some(([name, where, which]) => name.test(packet) && where.test(at) && (!which || which(pick)))

/** The key a player's chat is signed with, which the game takes apart as it reads it. Nobody's, and the same in every run, so that the answers of a run hold for the next. */
const KEY = createPublicKey({ key: { kty: 'RSA', n: Buffer.alloc(256, 0xb5).toString('base64url'), e: 'AQAB' }, format: 'jwk' }).export({ type: 'spki', format: 'der' })

/** Every value to try at a place, plain one first, or null for the schema's own. */
export function valuesAt (version, packet, direction = 'toClient', state = STATE) {
  const values = (path, type) => {
    if (direction === 'toServer' && type === 'string') {
      const typed = TYPED.filter(([name, where]) => name.test(packet) && where.test(path)).flatMap(t => t[2](version.protocol))
      if (typed.length) return typed
    }
    const only = ONLY.find(([name, where]) => name === packet && where.test(path))
    if (only) return only[2](version)
    if (type === 'buffer') return /publicKey(\.keyBytes)?$/.test(path) ? [KEY] : null
    const component = /<([a-z_/]+)>[^<]*$/.exec(path)?.[1]
    const at = /[nN]bt$/.test(type) && WRITTEN_AT.find(([where]) => where.test(path))
    if (at) return at[1]()
    if (type === 'anonymousNbt' || type === 'anonOptionalNbt') return WRITTEN[component]?.(version) ?? (type === 'anonymousNbt' ? [t.string('refract')] : null)
    if (type === 'array') return null
    if (type === 'string') return NAMED.find(([at]) => at.test(path))?.[1] ?? null
    // Number 0 is air among items. A stack in another can't be of it, and no recipe makes it.
    const air = !/\bresult\b/.test(path)
    const meaning = meaningOf(version.protocol, state, direction, packet, path)
    const list = meaning && !/^(=|checked|opaque|server)/.test(meaning) ? names(version, meaning) : null
    if (list?.kind === 'bits') return [...list.all.map(([i]) => 2 ** i), 0]
    if (list) {
      // Blocks, items and sounds have sweeps of their own, so some of each, the newest among them.
      const every = Math.max(1, Math.floor(list.all.length / 120))
      const some = list.all.filter((_, i) => i % every === 0 || i === list.all.length - 1).map(e => e[0])
      return meaning !== 'reg:item' ? some : [1, ...some.filter(i => i !== 1 && (i || air))]
    }
    // Nobody wrote down what this number is. If it has a list, the newest game says where that ends.
    if (['varint', 'i8', 'u8'].includes(type) || type === 'holder') return [1, ...(air ? [0] : []), ...Array.from({ length: 78 }, (_, i) => i + 2)]
    return null
  }
  // Asked for each place again in every case of a packet.
  const known = new Map()
  return (path, type) => {
    const at = `${type} ${path}`
    if (!known.has(at)) known.set(at, values(path, type))
    return known.get(at)
  }
}

/** `[{ packet, at, pick, payload }]`: every packet there is a case for, of those a server sends or of those a client does. */
export function everyValue (version, { only = null, limit = 30000, direction = 'toClient', state = STATE } = {}) {
  const table = packetTable(version, state, direction)
  const elsewhere = direction === 'toClient' ? ELSEWHERE : ONCE
  const out = []
  const unmade = []
  for (const packet of table.byName.keys()) {
    if (only ? !only.test(packet) : elsewhere.test(packet)) continue
    const plain = new Set(SHARED.filter(([owner]) => owner !== packet).flatMap(e => e[1]))
    const { cases, failures, cut } = casesFor(version, state, direction, packet, valuesAt(version, packet, direction, state), { plain, limit })
    for (const c of cases) out.push({ state, packet, at: c.at, pick: c.pick, payload: c.payload, data: c.data })
    for (const [where, why] of failures) unmade.push({ packet, where, why })
    if (cut) unmade.push({ packet, where: `${cut} more`, why: 'over the limit' })
  }
  return { cases: out, unmade }
}
