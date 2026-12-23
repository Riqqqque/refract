// What every client hears where today's server leaves a sound to the game (`engine/unheard.calx`): lightning, gear that breaks, and what is picked up. It must
// be what the game plays, as that client hears it when it comes by itself, once, and only where its game doesn't make it itself. What the
// player's own hands do (`engine/own_hands.calx`, `engine/played.calx`) needs a server that answers, so here only the numbers are checked; the stage `own-sounds` does the rest.

import fs from 'node:fs'
import path from 'node:path'
import { load } from '../../../tools/registries/lists.mjs'
import { encodeVarInt, frame } from './framing.js'
import { repoRoot } from './paths.js'
import { packetTable, parsePacket } from './protocol.js'
import { NEWEST, packOf, soundsOf, through } from './sound-table.js'
import { played } from './survival/stages/sounds.js'
import { loadVersion, PROTOCOLS } from './versions.js'
import { eachClient } from './workers.js'

/** The first versions that thunder by themselves (1.17), that know when gear breaks (1.14) and that hear what is picked up (1.9), read in their own jars. */
const THUNDERS = 755
const BREAKS = 477
const PICKS = 107
const [COW, BOLT, ORB, GONE, STICK, PLAYER] = [5, 6, 7, 8, 9, 10]
/** A status of a cow, and whether something of its gear breaks. */
const STATUSES = [[2, false], [47, true], [48, true], [49, true], [50, true], [51, true], [52, true], [60, false], [65, true], [68, true]]

const number = (write, size) => n => { const b = Buffer.alloc(size); b[write](n); return b }
const [i32, f32, f64] = [number('writeInt32BE', 4), number('writeFloatBE', 4), number('writeDoubleBE', 8)]

/** What `unheard.calx` calls what by its number. */
const UNHEARD = {
  THUNDER: ['sound', 'entity.lightning_bolt.thunder'], IMPACT: ['sound', 'entity.lightning_bolt.impact'], GEAR_BREAKS: ['sound', 'entity.item.break'], SHIELD_BREAKS: ['sound', 'item.shield.break'], POP: ['sound', 'entity.item.pickup'],
  RING: ['sound', 'entity.experience_orb.pickup'], BOLT: ['entity_type', 'lightning_bolt'], ORB: ['entity_type', 'experience_orb'], SHIELD: ['item', 'shield']
}

/** The engine's own numbers that the newest game has something else for: a list of texts. */
export function numbers (text = fs.readFileSync(path.join(repoRoot(), 'engine', 'unheard.calx'), 'utf8'), names = UNHEARD) {
  return Object.entries(names).flatMap(([constant, [kind, name]]) => {
    const is = load(kind).get(NEWEST).list[Number(new RegExp(`const ${constant}: i32 = (\\d+)`).exec(text)[1])]
    return is === name ? [] : [`${constant} is ${is}, not ${name}`]
  })
}

/** What `played.calx` calls what by its number. */
const PLAYED = {
  LIGHT: ['sound', 'item.flintandsteel.use'], TNT: ['sound', 'entity.tnt.primed'], SHEAR: ['sound', 'block.beehive.shear'], FIRST_ARMOR: ['sound', 'item.armor.equip_chain'], LAST_ARMOR: ['sound', 'item.armor.equip_turtle'],
  SADDLED: ['sound', 'entity.pig.saddle'], THORNS: ['sound', 'enchant.thorns.hit'], WAXED: ['sound', 'item.honeycomb.wax_on'], BURP: ['sound', 'entity.player.burp'], FLINT_AND_STEEL: ['item', 'flint_and_steel'], SHEARS: ['item', 'shears'],
  SADDLE: ['item', 'saddle'], ELYTRA: ['item', 'elytra'], TURTLE_HELMET: ['item', 'turtle_helmet'], FIRST_PIECE: ['item', 'leather_helmet'], LAST_PIECE: ['item', 'netherite_boots']
}
const PIECES = ['helmet', 'chestplate', 'leggings', 'boots']

/** The numbers in `played.calx` that the newest game has something else for, and what it has wrong of what can be worn and eaten: a list of texts. */
export function shared (text = fs.readFileSync(path.join(repoRoot(), 'engine', 'played.calx'), 'utf8')) {
  const items = load('item').get(NEWEST).list
  const [first, last] = [items.indexOf('leather_helmet'), items.indexOf('netherite_boots')]
  const out = items.slice(first, last + 1).flatMap((name, i) => name.endsWith(`_${PIECES[i % 4]}`) ? [] : [`${name} isn't a ${PIECES[i % 4]}`])
  const foods = JSON.parse(fs.readFileSync(path.join(loadVersion(NEWEST).dataDir, 'foods.json'), 'utf8')).map(f => f.id).sort((a, b) => a - b)
  const eaten = /FOODS: \[i32; \d+\] = \[([^\]]*)\]/.exec(text)[1].match(/\d+/g).map(Number)
  if (eaten.join() !== foods.join()) out.push(`these can be eaten: ${foods.join(', ')}`)
  return [...numbers(text, PLAYED), ...out]
}

/** What kind of block belongs to each sound a hand makes of one, by the names of its states. */
const TURNED = { 'block.stone_button.click_on': /_button$/, 'block.comparator.click': /^comparator$/, 'item.hoe.till': /^farmland$/, 'item.shovel.flatten': /^dirt_path$/, 'item.axe.strip': /^stripped_/ }

/**
 * What is wrong with what `own_hands.calx` says blocks turn into under a hand: a list of texts. Every state of these blocks has to be in one of its
 * rows, and no other block's, and each number of a sound has to be the one of its name.
 */
export function turned (text = fs.readFileSync(path.join(repoRoot(), 'engine', 'own_hands.calx'), 'utf8')) {
  const rows = [...text.matchAll(/^ {4}\((\d+), (\d+), \d, (\d+), "([a-z0-9_.]+)",/gm)].map(([, first, last, number, name]) => ({ first: Number(first), last: Number(last), number: Number(number), name }))
  const blocks = JSON.parse(fs.readFileSync(path.join(loadVersion(NEWEST).dataDir, 'blocks.json'), 'utf8'))
  const out = rows.filter(r => soundsOf(NEWEST)[r.number] !== r.name).map(r => `${r.name} is ${soundsOf(NEWEST).indexOf(r.name)}, not ${r.number}`)
  for (const [sound, kind] of Object.entries(TURNED)) {
    const mine = rows.filter(r => r.name === sound)
    for (const { name, minStateId, maxStateId } of blocks) {
      const within = mine.some(r => r.first <= minStateId && maxStateId <= r.last); const touches = mine.some(r => r.first <= maxStateId && minStateId <= r.last)
      if (kind.test(name) ? !within : touches) out.push(`${sound}: ${name} (${minStateId} to ${maxStateId}) is ${kind.test(name) ? 'left out' : 'in a row of it'}`)
    }
  }
  return out
}

/** What is wrong for every client: a list of texts. */
export const unheardFaults = async (xlate, protocols = PROTOCOLS.slice(0, -1)) =>
  [...numbers(), ...shared(), ...turned(), ...[...(await eachClient(import.meta.url, 'clientUnheard', xlate, protocols)).values()].flat()]

export async function clientUnheard (xlate, protocol) {
  const ids = packetTable(loadVersion(NEWEST), 'play', 'toClient').byName
  const version = loadVersion(protocol); const sounds = soundsOf(NEWEST); const types = load('entity_type').get(NEWEST).list
  const packet = (name, ...parts) => frame(Buffer.concat([Buffer.from([0]), encodeVarInt(ids.get(name)), ...parts]))
  const spawn = (id, type) => packet('spawn_entity', encodeVarInt(id), Buffer.alloc(16, id), encodeVarInt(types.indexOf(type)), ...[1.5, 64, -3.25].map(f64), Buffer.alloc(5))
  const silent = says => packet('entity_metadata', encodeVarInt(BOLT), Buffer.from([4, 8, says ? 1 : 0, 0xff]))
  const alone = name => packet('sound_effect', encodeVarInt(sounds.indexOf(name) + 1), encodeVarInt(3), Buffer.alloc(12), f32(1), f32(1), Buffer.alloc(8))
  // How much an orb is worth, a varint, which the server always says.
  const worth = id => packet('entity_metadata', encodeVarInt(id), Buffer.from([8, 1, 3, 0xff]))
  const between = packet('bundle_delimiter')
  const take = id => packet('collect', ...[id, PLAYER, 1].map(encodeVarInt))
  const picked = sound => protocol < PICKS ? [sound] : []
  const cases = [
    { what: 'lightning', packets: [between, spawn(BOLT, 'lightning_bolt'), between], sounds: protocol < THUNDERS ? ['entity.lightning_bolt.thunder', 'entity.lightning_bolt.impact'] : [] },
    { what: 'lightning with something to say', packets: [between, spawn(BOLT, 'lightning_bolt'), silent(false), between], sounds: protocol < THUNDERS ? ['entity.lightning_bolt.thunder', 'entity.lightning_bolt.impact'] : [] },
    { what: 'silent lightning', packets: [between, spawn(BOLT, 'lightning_bolt'), silent(true), between], sounds: [] },
    { what: 'a cow', packets: [between, spawn(COW, 'cow'), between], sounds: [] },
    { what: 'things that lie about', packets: [spawn(ORB, 'experience_orb'), worth(ORB), spawn(GONE, 'experience_orb'), worth(GONE), packet('entity_destroy', Buffer.from([1, GONE])), spawn(STICK, 'item')], sounds: [] },
    { what: 'experience that is picked up', packets: [take(ORB)], sounds: picked('entity.experience_orb.pickup') },
    { what: 'an item that is picked up', packets: [take(STICK)], sounds: picked('entity.item.pickup') },
    ...STATUSES.map(([status, gear]) => ({ what: `status ${status}`, packets: [packet('entity_status', i32(COW), Buffer.from([status]))], sounds: gear && protocol < BREAKS ? ['entity.item.break'] : [] }))
  ]
  const names = ['entity.lightning_bolt.thunder', 'entity.lightning_bolt.impact', 'entity.item.break', 'entity.item.pickup', 'entity.experience_orb.pickup']
  const packets = [...cases.flatMap((c, i) => c.packets.map(p => [i, p])), ...names.map((name, i) => [cases.length + i, alone(name)])]
  const out = []
  for (const more of packOf(protocol) ? [[], ['--sounds']] : [[]]) {
    const got = Array.from({ length: cases.length + names.length }, () => [])
    for (const { up, from, payload } of await through(xlate, protocol, Buffer.concat(packets.map(([, p]) => p)), ...more)) {
      if (up) continue
      const { name, data, error } = parsePacket(version, 'play', 'toClient', payload)
      if (error) throw new Error(`${cases[packets[from][0]]?.what}: ${error}`)
      const sound = played(soundsOf(protocol), name, data, protocol)
      if (sound !== null) got[packets[from][0]].push(sound)
    }
    for (const [i, { what, sounds }] of cases.entries()) {
      const want = sounds.flatMap(name => got[cases.length + names.indexOf(name)])
      if (got[i].join() !== want.join() || want.length !== sounds.length) out.push(`${protocol} ${what}${more.length ? ' with the pack' : ''}: ${got[i].join(', ') || 'nothing'}, not ${want.join(', ') || 'nothing'}`)
    }
  }
  return out
}
