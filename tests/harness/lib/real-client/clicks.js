// Clicks on newer blocks with Mojang's own client. To an older game each is a state of another block, with that one's
// outline: where they don't meet, the click goes past the block and digs what is behind it.
import fs from 'node:fs'
import { stateOf } from '../../../../tools/textures/data.js'
import { shownOn, stateText } from '../../../../tools/textures/shown.js'
import { toProtocol } from '../versions.js'
import { expect } from './player.js'

const AIMS = new URL('../../../../tools/textures/aims.json', import.meta.url)
// At most so many places of one block on one carrier.
const EACH = 4
// How far above the lowest layer a copy of what a click should leave is kept.
const ABOVE = 12
const WAYS = { w: [-1, 0], e: [1, 0], n: [0, -1], s: [0, 1] }
const OPPOSITE = { w: 'e', e: 'w', n: 's', s: 'n' }

/**
 * Where a plant stands in the middle of its block. The game moves plants a little to the side, by where in the world
 * they are, and the point to click would move with them.
 */
export const SPOT = [...Array(4096).keys()].map(i => [i % 64 - 32, i >> 6]).find(([x, z]) => off(x, z).every(n => Math.abs(n) < 0.02))

/** How far the game moves a plant at x and z to the east and to the south, in blocks. */
export function off (x, z) {
  const long = n => BigInt.asIntN(64, n)
  const mixed = BigInt.asIntN(32, BigInt(x) * 3129871n) ^ long(BigInt(z) * 116129781n)
  const seed = long(mixed * mixed * 42317861n + mixed * 11n) >> 16n
  return [0n, 8n].map(shift => (Number(seed >> shift & 15n) / 15 - 0.5) * 0.5)
}

/** What to click for the pack of `version`: [{ state, carrier, point, sides }], the point in blocks. */
export function targets (version, table = shownOn(toProtocol(version)), aims = JSON.parse(fs.readFileSync(AIMS, 'utf8'))) {
  const first = new Map()
  const known = new Map()
  for (const [id, carrier] of table.looks) {
    const [name, props] = stateOf(id)
    if (!aims[name] || props.waterlogged === 'true') continue
    let at = id - (first.get(name) ?? first.set(name, startOf(id, name)).get(name))
    const [, point, sides] = aims[name].find(([count]) => (at -= count) < 0)
    if (!point) continue
    const key = `${name} on ${stateOf(carrier)[0]}`
    if (!known.has(key)) known.set(key, new Map())
    const those = known.get(key)
    if (those.size < EACH && !those.has(`${point} ${sides}`)) those.set(`${point} ${sides}`, { state: stateText(id), carrier: stateText(carrier), point: point.map(n => n / 16), sides })
  }
  return [...known.values()].flatMap(those => [...those.values()])
}

function startOf (id, name) {
  while (id > 0 && stateOf(id - 1)[0] === name) id--
  return id
}

/** Which way the player looks from, and how high the block is above their feet: what it hangs on or lies on is behind it. */
export function place (sides) {
  const free = ['s', 'n', 'e', 'w'].filter(s => !sides.includes(s))
  const way = free.find(s => sides.includes(OPPOSITE[s])) ?? free[0] ?? 's'
  return { way: WAYS[way], up: sides.includes('d') ? 0 : sides.includes('u') ? 2 : 1 }
}

/** Clicks each once in creative mode, which breaks whatever the game takes it to be on. */
export async function clickAll (t, versions) {
  const all = versions.flatMap(v => targets(v))
  if (!all.length) throw new Error(`no pack for ${versions.join(', ')} has blocks to click`)
  t.command('gamerule minecraft:random_tick_speed 0')
  t.command(`gamemode creative ${t.name}`)
  t.command(`clear ${t.name}`)
  const [x, z] = SPOT
  const past = []
  let pictures = 0
  await t.check(`${all.length} blocks to click`, async notes => {
    for (const { state, carrier, point, sides } of all) {
      const { way: [dx, dz], up } = place(sides)
      const at = [x, up, z]
      // Stone all around it but on the player's side, so that a click past it breaks a stone.
      t.command(`fill ${t.at([x - 1, up - 1, z - 1])} ${t.at([x + 1, up + 1, z + 1])} minecraft:stone strict`)
      t.command(`fill ${t.at([x + (dx || -1), Math.max(0, up - 1), z + (dz || -1)])} ${t.at([x + (dx || 1), up + 1, z + (dz || 1)])} minecraft:air strict`)
      // What should be left. A click past it can take the block too, when it breaks what that hangs on.
      t.command(`setblock ${t.at(at)} minecraft:air strict`)
      const [from, to] = [[x - 1, up - 1, z - 1], [x + 1, up + 1, z + 1]].map(p => t.at(p))
      const left = t.at([x - 1, up + ABOVE, z - 1])
      t.command(`clone ${from} ${to} ${left}`)
      t.command(`setblock ${t.at(at)} minecraft:${state} strict`)
      await t.stand([x + 0.5 + dx * 2, 0, z + 0.5 + dz * 2], [x + point[0], up + point[1], z + point[2]])
      if (!await t.has(at, state)) { notes.changed = [notes.changed, state].filter(Boolean).join(' '); continue }
      await t.client.leftClick()
      const gone = await t.until(state, () => t.test(`blocks ${from} ${to} ${left} all`), 1200).then(() => true, () => false)
      if (gone) continue
      past.push(`${state} as ${carrier}`)
      if (pictures++ < 12) t.shot(`past ${state}`)
      t.command(`setblock ${t.at(at)} minecraft:air strict`)
    }
    t.command('kill @e[type=minecraft:item]')
    notes.hit = all.length - past.length
    expect(!past.length, `a click went past ${past.length}: ${past.join(', ')}`)
  })
  t.command(`fill ${t.at([x - 3, 0, z - 3])} ${t.at([x + 3, 3, z + 3])} minecraft:air`)
  t.command(`fill ${t.at([x - 1, ABOVE, z - 1])} ${t.at([x + 1, ABOVE + 4, z + 1])} minecraft:air`)
  t.command(`gamemode survival ${t.name}`)
}
