// What a client shows for a stack, in its own registry and its own format for names and lore.
import { createRequire } from 'node:module'
import minecraftData from 'minecraft-data'
import { targetData } from '../registry-audit.js'
import { itemIndex, itemProblem } from '../accuracy.js'
import { loadVersion } from '../versions.js'
import { component, looks, plainText } from './text.js'
import { load } from '../../../../tools/registries/lists.mjs'

const nbt = createRequire(import.meta.url)('prismarine-nbt')
const registries = new Map()

export function itemRegistry (protocol) {
  if (!registries.has(protocol)) {
    const rows = targetData(loadVersion(protocol)).itemRows
    registries.set(protocol, { ...itemIndex(protocol, rows), rows: new Map(rows.map(r => [r.id, r])) })
  }
  return registries.get(protocol)
}

/** Whether the client's registry has the server item under its own name. */
export function isNative (protocol, name) {
  return itemRegistry(protocol).names.has(name)
}

// `LOOK_NOTE` in engine/types/substitute.calx: the wear times 16, and what was put on the stack.
const WORN_NOTE = 'Refract|worn'

const simple = tag => tag == null ? tag : (tag.type && 'value' in tag ? nbt.simplify(tag) : tag)

/** Whether a wire stack is empty, in any version's form. */
export function isEmpty (raw) {
  if (!raw || raw.present === false) return true
  const id = raw.itemId ?? raw.blockId
  return id == null || id === -1 || raw.itemCount === 0 || (id === 0 && raw.itemCount == null)
}

/**
 * Whether a click can say what these stacks are. Mojang's client sends a checksum for each component since 1.21.5, and the bots
 * know only that of `custom_data`. Up to 26.3 Refract sees to it (`types.hashed`). From 26.4 on the server compares them, and what it sends for a
 * wrong one can come after the stack was put down, so with one of these a bot asks for the whole window (no server has state -1).
 */
export const tellable = (protocol, stacks) => protocol < 778 || stacks.every(s => isEmpty(s) || !(s.components?.length || s.removeComponents?.length))

/**
 * A wire stack as the client reads it: `{ id, name, count, damage, customName, itemName, lore, badText }`.
 * `itemName` is the component 1.20.5 added: shown where there is no custom name, and not in italics.
 * `badText` lists names or lore in a format this version does not use, such as JSON shown as
 * plain text before 1.13. `real` is the wear Refract noted on a stack its pack gives a look by wear,
 * where `damage` is only near it.
 */
export function clientStack (protocol, raw) {
  if (isEmpty(raw)) return null
  const id = raw.itemId ?? raw.blockId
  const registry = itemRegistry(protocol)
  let name = registry.items.get(id) ?? null
  const variants = registry.rows.get(id)?.maxDurability == null
  if (protocol < 393 && variants) name = (minecraftData.legacy.pc.items[`${id}:${raw.itemDamage ?? 0}`] ?? name)?.replace(/^minecraft:/, '')
  const out = { id, name, count: raw.itemCount, damage: 0, customName: null, itemName: null, lore: [], badText: [] }
  if (protocol < 393) {
    if (variants) out.variant = raw.itemDamage ?? 0
    else out.damage = raw.itemDamage ?? 0
  }

  let title, lore
  if (protocol >= 766) {
    const patch = new Map((raw.components ?? []).map(c => [String(c.type).replace(/^minecraft:/, ''), c.data]))
    title = patch.get('custom_name')
    lore = patch.get('lore')
    out.damage = Number(patch.get('damage') ?? 0)
    if (title != null) out.customName = plainText(component(title))
    if (patch.has('item_name')) out.itemName = plainText(component(patch.get('item_name')))
    if (lore != null) out.lore = (Array.isArray(lore) ? lore : lore.lines ?? []).map(l => plainText(component(l)))
    return out
  }
  const tag = simple(raw.nbtData) ?? {}
  if (protocol >= 393) out.damage = tag.Damage ?? 0
  if (tag[WORN_NOTE] != null) out.real = tag[WORN_NOTE] >> 4
  title = tag.display?.Name
  lore = tag.display?.Lore ?? []
  const read = (value, json, what) => {
    const parsed = component(value)
    if (json && parsed === value) out.badText.push(`${what} is not JSON: ${value}`)
    if (!json && parsed !== value) out.badText.push(`${what} is JSON, which this version shows as it is: ${value}`)
    return plainText(json ? parsed : value)
  }
  if (title != null) out.customName = read(title, protocol >= 393, 'name')
  out.lore = lore.map((l, i) => read(l, protocol >= 477, `lore ${i + 1}`))
  return out
}

// What every client draws before a name of the stack's own and before a line of lore.
const SLANTED = { italic: true }
const LORE = { color: 'dark_purple', italic: true }

/** What the client draws a stack's name and lore from: letters with codes, or components. */
export function written (protocol, raw) {
  if (protocol >= 766) {
    const patch = new Map((raw.components ?? []).map(c => [String(c.type).replace(/^minecraft:/, ''), c.data]))
    const lore = patch.get('lore') ?? []
    return { name: component(patch.get('custom_name')), lore: (Array.isArray(lore) ? lore : lore.lines ?? []).map(component) }
  }
  const display = simple(raw.nbtData)?.display ?? {}
  return { name: protocol >= 393 ? component(display.Name) : display.Name, lore: (display.Lore ?? []).map(line => protocol >= 477 ? component(line) : line) }
}

/**
 * The color of a stack's own name, `plain` if it says none, or null without a name. The client colors a plain name by how
 * rare the item it was sent is, which from 1.20.5 on the stack may say itself.
 */
export function nameLook (protocol, raw) {
  const { name } = written(protocol, raw)
  const given = name ?? component((raw?.components ?? []).find(c => /^(minecraft:)?item_name$/.test(c.type))?.data)
  if (given == null) return null
  return looks(given)[0].look
}

// Where the name and the lore look otherwise than the server's, whose words they have.
function lookProblems (protocol, server, raw, above) {
  const [theirs, ours] = [written(protocol, raw), { name: server.components['minecraft:custom_name'], lore: server.components['minecraft:lore'] ?? [] }]
  const out = []
  const compare = (what, want, got, base) => {
    const [a, b] = [JSON.stringify(looks(want, base, protocol < 735)), JSON.stringify(looks(got, base))]
    if (a !== b) out.push(`the ${what} should look like ${a}, and is ${b}`)
  }
  if (ours.name != null) compare('name', ours.name, theirs.name, SLANTED)
  ours.lore.forEach((line, i) => compare(`lore ${i + 1}`, line, theirs.lore[above + i], LORE))
  for (const line of theirs.lore.slice(0, above)) {
    const seen = [...new Set(looks(line, LORE).map(l => l.look))].join(', ')
    if (seen !== (/curse/i.test(plainText(line)) ? 'red' : 'gray')) out.push(`the line ${JSON.stringify(plainText(line))} of an enchantment is ${seen}`)
  }
  return out
}

const ENCHANTMENTS = load('enchantment')
const ONE_LEVEL = 'aqua_affinity binding_curse channeling flame infinity mending multishot silk_touch vanishing_curse'.split(' ')
const NUMERALS = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']
const bare = name => name.replace(/^minecraft:/, '')
const title = name => bare(name).split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ').replace(/^(Binding|Vanishing) Curse$/, 'Curse of $1')

// Whether a game has an enchantment. From 1.21 on the server says which there are, and Refract leaves out what is too new.
function knows (protocol, name) {
  if (protocol >= 767) return name !== 'minecraft:lunge' || protocol >= 774
  const { list } = ENCHANTMENTS.get(protocol)
  return name.startsWith('minecraft:') && (list.includes(bare(name)) || (name === 'minecraft:sweeping_edge' && list.includes('sweeping')))
}

/**
 * The game's own enchantments on a server stack that the client's game lacks, as the lines Refract puts above the lore,
 * and whether the stack has to say by itself that it shines, as none of those on it is known.
 */
export function unseen (protocol, server) {
  const c = server.components
  const on = (key, hidden) => Object.entries(c[key]?.levels ?? c[key] ?? {}).filter(([name]) => !hidden || !knows(protocol, name))
  const line = ([name, level]) => title(name) + (Number(level) === 1 && ONE_LEVEL.includes(bare(name)) ? '' : ` ${NUMERALS[level] ?? level}`)
  const all = on('minecraft:enchantments', false)
  return {
    lines: ['minecraft:stored_enchantments', 'minecraft:enchantments'].flatMap(key => on(key, true).map(line).sort()),
    shines: all.length > 0 && all.every(([name]) => !knows(protocol, name)) && c['minecraft:enchantment_glint_override'] == null
  }
}

/** Whether a client draws the glint on a stack whose enchantments it doesn't know. */
export function glints (protocol, raw) {
  if (protocol >= 766) return (raw.components ?? []).some(c => /^(minecraft:)?enchantment_glint_override$/.test(c.type) && c.data === true)
  const tag = simple(raw.nbtData) ?? {}
  // 1.8 draws it for an empty list as well.
  return protocol >= 393 ? tag.Enchantments?.length > 0 : protocol === 47 ? tag.ench != null : tag.ench?.length > 0
}

/** The words of a line where the client looks up what an enchantment and its level are called. */
export const spoken = line => line.replace(/<enchantment\.minecraft\.(\w+)>/g, (_, name) => title(name)).replace(/<enchantment\.level\.(\d+)>/g, (_, n) => NUMERALS[n] ?? n)

/** The names and lore a server stack asks for. */
export function serverText (stack) {
  const c = stack.components
  return {
    customName: c['minecraft:custom_name'] == null ? null : plainText(c['minecraft:custom_name']),
    lore: (c['minecraft:lore'] ?? []).map(plainText)
  }
}

export const describe = s => s ? `${s.count} ${s.name}${s.variant ? `:${s.variant}` : ''}${s.customName ?? s.itemName ? ` "${s.customName ?? s.itemName}"` : ''}` : 'nothing'

/**
 * How the client's stack differs from the server's, as a list of sentences; empty when it is the
 * item, count, damage, name and lore this version should show. A substitute may carry a name of
 * its own, since the engine may label it with the real item's.
 */
export function stackProblems (protocol, server, raw) {
  const client = clientStack(protocol, raw)
  if (!server && !client) return []
  if (!server || !client) return [`server has ${server ? describe({ ...server, ...serverText(server) }) : 'nothing'}, client shows ${describe(client)}`]
  const out = []
  if (client.count !== server.count) out.push(`server count ${server.count}, client count ${client.count}`)
  const wrong = itemProblem(protocol, server, { ...raw, itemCount: server.count }, itemRegistry(protocol))
  if (wrong) out.push(`server item ${server.name}: ${wrong}`)
  const damage = server.components['minecraft:damage'] ?? 0
  if (isNative(protocol, server.name)) {
    const { real = client.damage } = client
    if (damage !== real) out.push(`server damage ${damage}, client damage ${real}`)
    // The bar is 13 pixels wide, and no more than one of them may be wrong.
    const most = itemRegistry(protocol).rows.get(client.id)?.maxDurability
    if (Math.abs(client.damage - real) * 13 > most) out.push(`the wear is ${real} of ${most}, and the bar shows ${client.damage}`)
  }
  const text = serverText(server)
  const { lines, shines } = unseen(protocol, server)
  const above = client.lore.splice(0, lines.length).map(spoken)
  if ([...above].sort().join('\n') !== [...lines].sort().join('\n')) out.push(`the enchantments this version lacks should be the lines ${JSON.stringify(lines)}, and are ${JSON.stringify(above)}`)
  if (shines && !glints(protocol, raw)) out.push('the server\'s stack is enchanted, and this one has no glint')
  if (text.customName !== client.customName && (text.customName || isNative(protocol, server.name))) {
    out.push(`server name ${JSON.stringify(text.customName)}, client name ${JSON.stringify(client.customName)}`)
  }
  if ((text.lore.length || isNative(protocol, server.name)) && text.lore.join('\n') !== client.lore.join('\n')) {
    out.push(`server lore ${JSON.stringify(text.lore)}, client lore ${JSON.stringify(client.lore)}`)
  }
  if (!out.length && !client.badText.length) out.push(...lookProblems(protocol, server, raw, lines.length))
  return out.concat(client.badText)
}
