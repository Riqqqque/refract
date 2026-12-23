// Every item of the newest version through the whole chain to one client and back, as a player in creative
// mode sends a stack: what the client gets is read by that version's own packet schema and item list, and
// what comes back is compared with what the server sent.
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import minecraftData from 'minecraft-data'
import { encodeVarInt, frame, readVarInt, splitFrames } from './framing.js'
import { CASES } from './item-cases.js'
import { FACTS, heldBack, HELD, itemName, kind, places, use } from './item-kinds.js'
import { repoRoot } from './paths.js'
import { load, parse } from '../../../tools/registries/lists.mjs'
import { packetTable, parsePacket, protoFor, serializePacket, withoutPings } from './protocol.js'
import { capture } from './semantic-prelude.js'
import { clientStack, itemRegistry } from './survival/items.js'
import { loadVersion } from './versions.js'

const nbt = createRequire(import.meta.url)('prismarine-nbt')
const SERVER = 779
export const SLOT = 36
const server = loadVersion(SERVER)

/** Which protocols can show a translation key, and under what key: `engine/words/keys.txt`. */
const KEYS = new Map(fs.readFileSync(path.join(repoRoot(), 'engine/words/keys.txt'), 'utf8').trim().split('\n').map(line => {
  const [key, ...ranges] = line.split(' ')
  return [key, ranges.map(range => {
    const [span, other] = range.split('=')
    const [from, to] = span.split('-')
    return { from: Number(from), to: span.includes('-') ? Number(to || SERVER) : Number(from), key: other?.replace(/\(.*/, '') ?? key }
  })]
}))
/** The key `protocol`'s own language file has for the item's name, or null. */
export const knownKey = (name, protocol) => KEYS.get(FACTS[name].key)?.find(r => protocol >= r.from && protocol <= r.to)?.key ?? null

// What a block was called before another got its name, and until which protocol.
const WORDS_BEFORE = {
  ...Object.fromEntries(['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak'].map(wood => [`${wood}_log`, [340, `${wood}_wood`]])),
  carved_pumpkin: [340, 'pumpkin'],
  white_bed: [316, 'red_bed'],
  smooth_stone_slab: [404, 'stone_slab']
}
/** The client's own word for an item, in English. */
function word (name, protocol) {
  const [until, other] = WORDS_BEFORE[name] ?? [0]
  return ids.get(protocol <= until ? other : name)?.displayName ?? name
}

const ids = new Map(JSON.parse(fs.readFileSync(path.join(repoRoot(), 'data/supplement/pc/26.4.1/items.json'))).map(row => [row.name, row]))

/** `{ item, variant, components }` of every stack the sweep sends. `variants` limits it to some. */
export function stacks (variants) {
  const out = []
  for (const [variant, { on, components }] of Object.entries(CASES)) {
    if (variants && !variants.includes(variant)) continue
    for (const item of Object.keys(FACTS)) {
      if (item === 'air' || !(on === undefined || on(item, FACTS[item]))) continue
      const made = components(item, FACTS[item])
      for (const [i, list] of (Array.isArray(made[0]) ? made : [made]).entries()) out.push({ item, variant, nr: i, components: list, count: FACTS[item].stack ? 1 : 3 })
    }
  }
  return out
}

export const both = (way, payload) => frame(Buffer.concat([Buffer.from([way]), payload]))

const session = protocol => ['--server', String(SERVER), '--client', String(protocol), '--state', 'join', '--bound', 'both']
const input = packets => Buffer.concat(packets.map(([way, payload]) => both(way, payload)))

/** Puts what xlate wrote on standard output with the packets it came of, each `{ client, server, problems }`. */
function sort (stdout, out) {
  for (const { payload } of splitFrames(stdout)) {
    const nr = readVarInt(payload, 1)
    out[nr.value][payload[0] ? 'server' : 'client'].push(payload.subarray(1 + nr.size))
  }
}
/** The same for its problems, on standard error. */
function sortProblems (stderr, out) {
  for (const line of stderr.toString().split('\n').filter(l => l.startsWith('{'))) {
    const problem = JSON.parse(line)
    if (problem.packet < 0) throw new Error(line)
    out[problem.packet].problems.push(problem)
  }
}
const nothingYet = packets => packets.map(() => ({ client: [], server: [], problems: [] }))

/** Runs `packets`, `[way, payload]` with 0 for clientbound, through one session. Returns per packet what came of it. */
export function converse (xlate, protocol, packets) {
  const run = spawnSync(xlate, session(protocol), { input: input(packets), maxBuffer: 1 << 30 })
  if (run.error) throw run.error
  const out = nothingYet(packets)
  sort(run.stdout, out)
  sortProblems(run.stderr, out)
  return out
}

/**
 * The same for a conversation: sends `packets`, gives what came of them to `answer`, and sends the packets that returns in
 * the same session. Returns what came of each, `[first, second]`. `first` has its `problems` only at the end, as standard error may lag behind.
 */
export async function converseTwice (xlate, protocol, packets, answer) {
  // Every game gets a keep-alive, so when this one is through, so is all before it.
  const last = Buffer.concat([encodeVarInt(packetTable(server, 'play', 'toClient').byName.get('keep_alive')), Buffer.alloc(8, 1)])
  const asked = [...packets, [0, last]]
  const child = spawn(xlate, session(protocol), { stdio: 'pipe' })
  const [out, err] = [[], []]
  const ended = once(child, 'close')
  ended.catch(() => {})
  child.stderr.on('data', d => err.push(d))
  // Its own words say why it stopped, and not that nobody reads any more.
  child.stdin.on('error', () => {})
  let tail = Buffer.alloc(0)
  let quiet
  try {
    await new Promise((resolve, reject) => {
      const said = () => Buffer.concat(err).toString().trim().split('\n').at(-1)
      const wait = () => {
        clearTimeout(quiet)
        quiet = setTimeout(() => reject(new Error(`no keep-alive came through, and nothing else for a minute: ${said()}`)), 60000)
      }
      child.once('error', reject)
      child.once('close', () => reject(new Error(`xlate stopped before the answers: ${said()}`)))
      child.stdout.on('data', d => {
        out.push(d)
        tail = Buffer.concat([tail, d.subarray(-64)]).subarray(-64)
        if (ends(tail, asked.length - 1)) resolve()
        else wait()
      })
      wait()
      child.stdin.write(input(asked))
    })
    clearTimeout(quiet)
    const first = nothingYet(asked)
    const before = out.length
    sort(Buffer.concat(out), first)
    const answers = answer(first.slice(0, -1))
    const all = [...first, ...nothingYet(answers)]
    child.stdin.end(input(answers))
    await ended
    sort(Buffer.concat(out.slice(before)), all)
    sortProblems(Buffer.concat(err), all)
    return [all.slice(0, packets.length), all.slice(asked.length)]
  } finally {
    clearTimeout(quiet)
    child.kill()
  }
}
/** Whether `tail`, the last bytes there are, ends with a whole frame, of less than 64 bytes, that came of packet `number`. */
function ends (tail, number) {
  const label = Buffer.concat([Buffer.from([0]), encodeVarInt(number)])
  for (let at = 1; at < tail.length; at++) {
    if (tail[at - 1] === tail.length - at && tail.subarray(at, at + label.length).equals(label)) return true
  }
  return false
}

// The server's registries, which later packets' numbers point into, and the move to play on both sides.
export function joined (protocol) {
  const { out, configuration } = capture()
  const packets = out.slice(0, configuration).map(p => [0, p])
  const ends = packetTable(server, 'configuration', 'toClient').byName.get('finish_configuration')
  if (readVarInt(packets.at(-1)[1]).value !== ends) packets.push([0, encodeVarInt(ends)])
  if (protocol >= 764) packets.push([1, encodeVarInt(packetTable(loadVersion(protocol), 'configuration', 'toServer').byName.get('finish_configuration'))])
  const login = packetTable(server, 'play', 'toClient').byName.get('login')
  packets.push(...out.slice(configuration).filter(p => readVarInt(p).value === login).map(p => [0, p]))
  return packets
}

const plainNbt = value => {
  if (value && typeof value === 'object' && 'type' in value && 'value' in value && typeof value.type === 'string') return plainNbt(nbt.simplify(value))
  if (typeof value === 'bigint') return String(value)
  if (Array.isArray(value)) return value.map(plainNbt)
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, plainNbt(value[k])]))
  return value
}
const plain = value => JSON.stringify(plainNbt(value))
const codec = (version, way) => protoFor(version, 'play', way)

// The components of a stack, as text by name.
function patch (stack) {
  return new Map([
    ...(stack.components ?? []).map(c => [c.type, plain(c.data?.hiddenComponents ? { ...c.data, hiddenComponents: c.data.hiddenComponents.toSorted((a, b) => a - b) } : c.data)]),
    ...(stack.removeComponents ?? []).map(c => [`!${c.type}`, ''])
  ])
}

const opened = new Map()
// A creative stack has each component as bytes with their length.
function open (stack) {
  if (!stack.itemCount) return stack
  const components = stack.components.map(({ type, data }) => {
    const key = type + data.toString('hex')
    if (!opened.has(key)) {
      const number = codec(server, 'toServer').createPacketBuffer('SlotComponentType', type)
      const got = codec(server, 'toClient').parsePacketBuffer('SlotComponent', Buffer.concat([number, data]))
      if (got.metadata.size !== number.length + data.length) throw new Error(`${type} has bytes left over`)
      opened.set(key, got.data)
    }
    return opened.get(key)
  })
  return { ...stack, components }
}

/** A client's stack as its creative packet has it from 1.21.5 on: each component as bytes, with their length. */
export function withLengths (version, stack) {
  return {
    ...stack,
    components: stack.components.map(({ type, data }) => {
      const whole = codec(version, 'toClient').createPacketBuffer('SlotComponent', { type, data })
      return { type, data: whole.subarray(readVarInt(whole).size) }
    })
  }
}

/** `tag` with the fields of every compound the other way round. */
export function turned (tag) {
  if (tag?.type === 'compound') return { ...tag, value: turnedFields(tag.value) }
  if (tag?.type === 'list' && tag.value.type === 'compound') return { ...tag, value: { ...tag.value, value: tag.value.value.map(turnedFields) } }
  return tag
}
const turnedFields = fields => Object.fromEntries(Object.entries(fields).reverse().map(([key, value]) => [key, turned(value)]))

/**
 * The client's stack as its own creative packet has it. The game keeps the fields of a compound, and the
 * components, in an order of its own, so here they come the other way round. From 1.15 to 1.20.4 the game writes down how worn a
 * thing is as soon as it holds it (`ItemStack.setTag`), and from 1.21.5 each component goes with its length.
 */
export function echo (protocol, version, payload, header, stack) {
  const packet = item => serializePacket(version, 'play', 'toServer', 'set_creative_slot', { slot: SLOT, item })
  if (protocol >= 770) {
    return packet(withLengths(version, { ...stack, components: stack.components.toReversed().map(c => c.type === 'custom_data' ? { ...c, data: turned(c.data) } : c) }))
  }
  if (protocol >= 573 && protocol <= 765 && itemRegistry(protocol).rows.get(stack.itemId)?.maxDurability) {
    const tag = stack.nbtData?.value ? stack.nbtData : { type: 'compound', name: '', value: {} }
    if (!tag.value.Damage) return packet({ ...stack, nbtData: turned({ ...tag, value: { ...tag.value, Damage: { type: 'int', value: 0 } } }) })
  }
  if (protocol <= 765 && stack.nbtData?.value) return packet({ ...stack, nbtData: turned(stack.nbtData) })
  const id = encodeVarInt(packetTable(version, 'play', 'toServer').byName.get('set_creative_slot'))
  return Buffer.concat([id, Buffer.from([0, SLOT]), payload.subarray(header)])
}

// Names an older game's list has for something else: every bed is red before 1.12, which the list of
// numbers the harness reads doesn't know, nor that dragons had no head in 1.8, and a stone slab was today's
// smooth stone slab before 1.14.
const notYet = (item, protocol) => (protocol < 335 && item.endsWith('_bed')) || (protocol < 477 && item === 'stone_slab') ||
  (protocol === 47 && item === 'dragon_head')

// Before 1.13 there is one spawn egg, and its data says of what mob: a number on 1.8, a name after.
const mobOf = (protocol, stack) => protocol === 47
  ? minecraftData('1.8.8').entitiesArray.find(e => e.id === stack.itemDamage && e.type === 'mob')?.name
  : (stack.nbtData?.value ? nbt.simplify(stack.nbtData) : stack.nbtData)?.EntityTag?.id?.replace(/^minecraft:/, '')
function egg (protocol, stack) {
  const name = mobOf(protocol, stack)?.replace(/(?<=[a-z])(?=[A-Z])/g, '_').toLowerCase()
  return { pig_zombie: 'zombified_piglin', zombie_pigman: 'zombified_piglin', lava_slime: 'magma_cube', mushroom_cow: 'mooshroom', ozelot: 'ocelot', evocation_illager: 'evoker', vindication_illager: 'vindicator', entity_horse: 'horse' }[name]?.concat('_spawn_egg') ?? `${name}_spawn_egg`
}
const MOBS = load('entity_type')
/** Whether a stack is an egg of a mob the game doesn't have: 1.9 to 1.12.2 get a cod's under its name, and draw it without colors. */
export const strangeEgg = (protocol, stack, shown) => protocol < 393 && shown.id === 383 && !MOBS.get(protocol).list.includes(mobOf(protocol, stack))

const LISTS = parse(fs.readFileSync(path.join(repoRoot(), 'data/registries/item.txt'), 'utf8'))

/**
 * What lies in a box or a bundle, each as `{ place, stack }` for `clientStack`, or `{ place, unknown }` with a name the
 * game doesn't have. Up to 1.20.4 a stack holds others under their names, and before 1.13 under one with a variant.
 */
function contents (protocol, stack) {
  if (protocol >= 766) {
    // An empty place is an empty stack, or from 26.1 on nothing at all.
    const held = stack.components.find(c => c.type === 'container' || c.type === 'bundle_contents')?.data.contents ?? []
    return held.map((stack, place) => ({ place, stack })).filter(({ stack }) => stack?.itemCount)
  }
  const tag = nbt.simplify(stack.nbtData ?? nbt.comp({}))
  return (tag.BlockEntityTag?.Items ?? tag.Items ?? []).map(({ Slot, id, Count, Damage, tag }, i) => {
    const name = String(id).replace(/^minecraft:/, '')
    const place = Slot ?? i
    const { list } = LISTS.get(protocol)
    // Up to 1.12.2 a name the game doesn't know is read as a number (`Item.getByNameOrId`).
    const nr = protocol < 393 && /^\d+$/.test(name) ? Number(name) : list.indexOf(name)
    if (!list[nr]) return { place, unknown: id }
    const itemId = protocol < 393 ? nr : numbered(protocol).get(name)
    return { place, stack: { itemId, itemCount: Count, itemDamage: Damage, nbtData: tag } }
  })
}
const numbers = new Map()
function numbered (protocol) {
  if (!numbers.has(protocol)) numbers.set(protocol, new Map([...itemRegistry(protocol).items].map(([id, name]) => [name, id])))
  return numbers.get(protocol)
}

/** What a player calls the item `shown`, a client's stack, today. */
function todays (protocol, stack, shown) {
  if (protocol < 393 && shown.id === 383) return egg(protocol, stack)
  // 1.8 has one potion, and a bit of its data says that it's thrown.
  if (protocol === 47 && shown.id === 373 && stack.itemDamage & 16384) return 'splash_potion'
  return itemName(shown.name, protocol)
}

/** What is wrong with what a player reads on a box with `held` in it: each `[item, detail]`. `rows` is what they have in the hand. */
function wrongInside (protocol, stack, held, rows) {
  const out = []
  const got = new Map(contents(protocol, stack).map(x => [x.place, x]))
  for (const [place, real] of held.entries()) {
    if (!real) continue
    const [item, own] = [names779.get(real.itemId), real.components.find(c => c.type === 'custom_name')?.data]
    const { stack, unknown } = got.get(place) ?? {}
    if (!stack) {
      out.push([item, unknown ? `as ${unknown}, which that game doesn't have` : 'is gone'])
      continue
    }
    const shown = clientStack(protocol, stack)
    if (shown.count !== real.itemCount) out.push([item, `${real.itemCount} as ${shown.count}`])
    for (const text of shown.badText) out.push([item, text])
    const hand = rows.get(item)
    if (!hand) continue
    const [today, name] = [todays(protocol, stack, shown), shown.customName ?? shown.itemName]
    if (today !== hand.shown) out.push([item, `${today} in a box, ${hand.shown} in the hand`])
    if (name !== (own ? nbt.simplify(own).text ?? nbt.simplify(own) : hand.name)) out.push([item, `called ${name} in a box, ${hand.name} in the hand`])
  }
  return out
}

// Stand-ins of one kind for another that are as near as that game gets.
const NEAR = {
  hanging_sign: ['sign'], spear: ['sword'], weapon: ['sword'], shelf: ['block'], leaves: ['block'],
  boat: ['boat'], 'music disc': ['music disc']
}

/** A game without a spyglass zooms all the same, because Refract has it do so (`engine/spyglass.calx`). */
const looksThrough = (item, protocol) => item === 'spyglass' && protocol < 755

/**
 * Why `shown` isn't the same sort of thing as `item` to the player's own game: a list of `[class, detail]`.
 * `limit` is how many go in a slot if the stack says so itself.
 */
export function differences (item, shown, protocol, limit) {
  const out = []
  const [real, fake] = [kind(item), kind(shown)]
  if (real !== fake && !NEAR[real]?.includes(fake)) out.push(['kind', `${real} as ${fake}`])
  if (FACTS[item].digs !== FACTS[shown].digs && places(item) && places(shown)) out.push(['made of', `${FACTS[item].digs ?? 'nothing special'} as ${FACTS[shown].digs ?? 'nothing special'}`])
  if (places(item) !== places(shown)) out.push(['places', places(item) ? 'a block as an item' : 'an item as a block'])
  const needs = heldBack(item, shown, protocol)
  if (needs) out.push(['held back', `needs ${needs}`])
  const [does, seems] = [use(item, protocol), use(shown, protocol)]
  if (does !== seems && !looksThrough(item, protocol)) {
    if (HELD.has(seems) && !HELD.has(does)) out.push(['use', `${seems} for nothing (${does ?? 'no use'})`])
    else if (HELD.has(does) && !HELD.has(seems)) out.push(['use', `can't ${does}`])
    else out.push(['use', `${does ?? 'nothing'} as ${seems ?? 'nothing'}`])
  }
  const [most, allowed] = [FACTS[item].stack ?? 64, limit ?? FACTS[shown].stack ?? 64]
  if (most !== allowed) out.push(['stack', `${most} as ${allowed}`])
  if (Boolean(FACTS[item].wears) !== Boolean(FACTS[shown].wears)) out.push(['wear', FACTS[item].wears ? 'no durability bar' : 'wears for nothing'])
  return out
}

const WORDS = [...KEYS].filter(([key]) => key.startsWith('attribute.name.')).flatMap(([, ranges]) => ranges)
// Only horses jumped by an attribute then, so today's key has none of these before it.
WORDS.push({ from: 47, to: 578, key: 'attribute.name.horse.jumpStrength' })
/** Up to 1.15.2: why the client's game takes no notice of a modifier on the stack, or has no word for it (`ItemStack.getAttributeModifiers`). */
function unreadModifiers (protocol, stack) {
  if (protocol > 578 || !stack.nbtData?.value) return []
  return (nbt.simplify(stack.nbtData).AttributeModifiers ?? []).flatMap(({ AttributeName, UUIDMost, UUIDLeast }) => [
    ...(UUIDMost && UUIDLeast ? [] : ['a modifier without an id']),
    ...(WORDS.some(w => w.key === `attribute.name.${AttributeName}` && protocol >= w.from && protocol <= w.to) ? [] : [`no word for ${AttributeName}`])
  ])
}

/** How many of its 13 pixels the bar has left: `ItemStack.getBarWidth`, the same in every version. */
const bar = (damage, lasts) => Math.round(13 - damage * 13 / lasts)

/** What is wrong with how worn `shown` looks with `seen` damage, for an `item` with `damage`, or null. */
export function wrongBar (item, damage, shown, seen) {
  const [real, fake] = [FACTS[item].wears, FACTS[shown]?.wears]
  if (!real || !fake) return null
  const worn = damage > 0
  if (worn === seen > 0 && seen < fake && Math.abs(bar(damage, real) - bar(seen, fake)) <= 1) return null
  return `${real} uses shown as ${fake}`
}

/** Reads what `protocol` gets for each of `cases`, `came`, and puts down the `rows`, the stacks to send `back`, and the `faults` of each case. */
function look (protocol, version, cases, came, { rows, back, faults: of }) {
  const names = itemRegistry(protocol)
  // Items whose durability is known to look wrong. Once is enough.
  const wear = new Set()
  for (const [i, c] of cases.entries()) {
    const client = withoutPings(version, came[i].client)
    const faults = of[i]
    const fault = (kind, detail) => {
      faults.push({ item: c.item, variant: c.variant, nr: c.nr, class: kind, detail })
      if (kind === 'wear') wear.add(c.item)
    }
    const payload = client[0]
    const read = payload && parsePacket(version, 'play', 'toClient', payload)
    if (client.length !== 1 || !read.consumed || read.name !== 'set_slot') {
      fault('unreadable', client.length !== 1 ? `${client.length} packets` : read.error ?? read.name)
      continue
    }
    const stack = read.data.item
    const shown = clientStack(protocol, stack)
    if (!shown?.name || shown.name === 'air') {
      fault('unknown', `item ${stack.itemId ?? stack.blockId}`)
      continue
    }
    if (shown.count !== c.count) fault('count', `${c.count} as ${shown.count}`)
    for (const text of shown.badText) fault('text', text)
    for (const text of unreadModifiers(protocol, stack)) fault('unread', text)
    const today = todays(protocol, stack, shown)
    const native = (today === c.item && !strangeEgg(protocol, stack, shown)) || (names.names.has(c.item) && !notYet(c.item, protocol))
    if (c.variant === 'worn' && !native && !stack.components?.some(x => x.type === 'max_damage')) {
      const wrong = wrongBar(c.item, c.components[0].data, today, shown.damage)
      if (wrong && !wear.has(c.item)) {
        faults.push({ item: c.item, variant: 'plain', nr: 0, class: 'wear', detail: wrong })
        wear.add(c.item)
      }
    }
    // Boxes came in 1.11 and bundles in 1.17. Their stand-ins before that don't say what is in them.
    const held = c.components.find(x => x.type === 'container' || x.type === 'bundle_contents')?.data.contents
    if (held && protocol >= 315 && /(shulker_box|bundle)$/.test(today)) {
      for (const [item, detail] of wrongInside(protocol, stack, held, rows)) faults.push({ item, variant: c.variant, nr: c.nr, class: 'inside', detail })
    }
    if (c.variant === 'plain') {
      rows.set(c.item, { shown: today, native, name: shown.customName ?? shown.itemName })
      if (native && today !== c.item) fault('replaced', `has it, but gets ${today}`)
      if (!native) {
        const limit = stack.components?.find(x => x.type === 'max_stack_size')?.data
        for (const [kind, detail] of differences(c.item, today, protocol, limit)) fault(kind, detail)
        const english = ids.get(c.item).displayName
        const name = shown.customName ?? shown.itemName
        const key = knownKey(c.item, protocol)
        // Without a name of ours the client shows its own word for what it sees.
        if (!name) {
          if (word(today, protocol) !== english) fault('name', `${english} is called ${word(today, protocol)}`)
        } else if (key && !name.includes(`<${key}>`)) fault('language', `${key} is known`)
        else if (!key && name !== english) fault('name', `${english} is called ${name}`)
      }
    }
    const header = packetTable(version, 'play', 'toClient').byName.get('set_slot') > 127 ? 2 : 1
    back.push([i, echo(protocol, version, payload, header + (protocol >= 756 ? 4 : 3), stack)])
  }
}

/**
 * Sends `cases` to `protocol` and back. Returns `{ protocol, sent, rows, faults }`: `rows` has per item
 * what the client gets for the plain stack, `faults` every difference as `{ item, variant, class, detail }`.
 */
export async function sweep (xlate, protocol, cases) {
  const version = loadVersion(protocol)
  const packet = packetTable(server, 'play', 'toClient').byName.get('set_slot')
  const down = cases.map(({ item, count, components }) => {
    const stack = { itemCount: count, itemId: ids.get(item).id, addedComponentCount: components.length, removedComponentCount: 0, components, removeComponents: [] }
    return [0, Buffer.concat([encodeVarInt(packet), Buffer.from([0, 0, 0, SLOT]), codec(server, 'toClient').createPacketBuffer('Slot', stack)])]
  })
  const before = joined(protocol)
  const rows = new Map()
  const back = []
  // What is wrong on the way down, with each case, and on the way up.
  const shown = cases.map(() => [])
  const [first, second] = await converseTwice(xlate, protocol, [...before, ...down], came => {
    look(protocol, version, cases, came.slice(before.length), { rows, back, faults: shown })
    return back.map(([, payload]) => [1, payload])
  })
  const failed = first.slice(0, before.length).flatMap(p => p.problems).find(p => p.kind === 'handler_failed')
  if (failed) throw new Error(`the player doesn't get in: ${failed.step}: ${failed.message}`)
  const faults = cases.flatMap(({ item, variant, nr }, i) => [
    ...first[before.length + i].problems.filter(p => p.kind !== 'unhandled').map(p => ({ item, variant, nr, class: 'failed', detail: `${p.step}: ${p.message}` })),
    ...shown[i]
  ])
  for (const [j, [i]] of back.entries()) {
    const c = cases[i]
    const { server: got, problems } = second[j]
    const fault = (kind, detail) => faults.push({ item: c.item, variant: c.variant, nr: c.nr, class: kind, detail })
    for (const p of problems) fault('failed', `${p.step} going up: ${p.message}`)
    const read = got[0] && parsePacket(server, 'play', 'toServer', got[0])
    if (got.length !== 1 || !read.consumed || read.name !== 'set_creative_slot') {
      fault('lost', got.length !== 1 ? `${got.length} packets go up` : read.error ?? read.name)
      continue
    }
    const stack = open(read.data.item)
    const name = names779.get(stack.itemId)
    if (name !== c.item) fault('other item', `comes back as ${name ?? 'nothing'}`)
    if (stack.itemCount !== c.count) fault('other count', `${c.count} comes back as ${stack.itemCount}`)
    const [had, has] = [patch({ components: c.components }), patch(stack)]
    // Not worn at all is what a thing that wears is without saying so.
    if (FACTS[c.item].wears && !had.has('damage') && has.get('damage') === '0') has.delete('damage')
    for (const [type, value] of had) {
      if (!has.has(type)) fault('lost', type)
      else if (has.get(type) !== value) fault('changed', `${type}: ${value.slice(0, 160)} -> ${has.get(type).slice(0, 160)}`)
    }
    for (const [type, value] of has) if (!had.has(type)) fault('added', `${type}: ${value.slice(0, 160)}`)
  }
  return { protocol, sent: cases.length, rows, faults }
}
const names779 = new Map([...ids.values()].map(row => [row.id, row.name]))
export const numericNames = minecraftData.legacy.pc.items
