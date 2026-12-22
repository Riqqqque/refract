// Every entity of the newest game in rows in front of the player, as Mojang's own client draws them: the
// entity itself where the client has it, and its stand-in where it doesn't.

import { box, entityTypes, NEWEST } from '../entity-table.js'
import { entityFields } from '../semantics.js'
import { SEEN } from '../entity-looks.js'

/** What no picture is taken of, and why. */
export const LEFT_OUT = {
  player: 'no command makes one; `bin/multiplayer.js` has two of them',
  fishing_bobber: 'only a rod makes one',
  lightning_bolt: 'gone before the picture is taken',
  marker: 'the server tells nobody of it',
  interaction: 'nothing to see on any version'
}

const list = text => text.split(' ')
const item = id => `{id:"minecraft:${id}",count:1}`
// Data a kind needs to be there, to stay for the picture or to have a look at all.
const DATA = {
  area_effect_cloud: 'Radius:1.2f,Duration:1000,WaitTime:0',
  block_display: 'block_state:{id:"minecraft:oak_stairs"}',
  ender_dragon: 'DragonPhase:10',
  // Up from 2 seconds after it is made, for one second.
  evoker_fangs: 'Warmup:40',
  experience_orb: 'Value:100s',
  eye_of_ender: `Item:${item('ender_eye')}`,
  falling_block: 'BlockState:{id:"minecraft:sand"},Time:1',
  firework_rocket: `LifeTime:1000,ShotAtAngle:1b,FireworksItem:${item('firework_rocket')}`,
  glow_item_frame: `Facing:3b,Item:${item('clock')}`,
  item: `Item:${item('diamond_sword')},Age:-32768s,PickupDelay:32767s`,
  item_display: `item:${item('diamond_sword')}`,
  item_frame: `Facing:3b,Item:${item('clock')}`,
  lingering_potion: `Item:${item('lingering_potion')}`,
  ominous_item_spawner: `item:${item('arrow')},spawn_item_after_ticks:1000L`,
  painting: 'facing:0b,variant:"minecraft:kebab"',
  pufferfish: 'PuffState:2',
  splash_potion: `Item:${item('splash_potion')}`,
  text_display: 'text:"A text display"',
  tnt: 'fuse:32767s,explosion_power:0f'
}
// How wide and high a kind looks, where its box says something else.
const LOOKS = {
  area_effect_cloud: [2.4, 0.5],
  block_display: [1, 1],
  ender_dragon: [14, 6],
  end_crystal: [1.6, 2],
  experience_orb: [2, 0.5],
  glow_item_frame: [1, 1],
  item_display: [1, 1],
  item_frame: [1, 1],
  leash_knot: [1, 1],
  painting: [1, 1],
  phantom: [1.6, 0.6],
  text_display: [1.8, 0.5]
}
const HANGS = new Set(list('item_frame glow_item_frame painting'))
const THROWN = new Set(list('arrow breeze_wind_charge dragon_fireball egg ender_pearl experience_bottle eye_of_ender fireball firework_rocket ice_ball lingering_potion llama_spit ominous_item_spawner shulker_bullet small_fireball snowball spectral_arrow splash_potion trident wind_charge wither_skull block_display item_display text_display falling_block'))

const has = (type, field) => entityFields(type, NEWEST).some(f => `${f.class}.${f.name}` === field)
const isMob = type => has(type, 'Mob.mob_flags')
// The field is there, but the server never keeps an age for them.
const NEVER_YOUNG = new Set(list('camel_husk frog magma_cube parrot slime zombie_nautilus'))
const childhood = type => NEVER_YOUNG.has(type) ? undefined : Object.keys(SEEN.young).find(field => has(type, field))

/** One entity to show: its type, its own data, how wide and high it looks, and the block it needs. */
function one (type, data = '', { young = false } = {}) {
  const [w, h] = LOOKS[type] ?? box(type, NEWEST) ?? [1, 1]
  const small = young ? 0.6 : 1
  return { type, data: [DATA[type], data].filter(Boolean).join(','), mob: isMob(type), width: w * small, height: h * small }
}

/** What the words of a scene stand for: `all`, `babies`, or a type with data if you like. */
export function wanted (words) {
  return words.map(word => {
    if (word === 'all') {
      const types = entityTypes(NEWEST).filter(t => !LEFT_OUT[t]).sort()
      const [mobs, things] = [types.filter(isMob), types.filter(t => !isMob(t))]
      const vehicles = things.filter(t => /boat|raft|minecart/.test(t))
      return [
        { name: 'mobs', entities: mobs.map(t => one(t)) },
        { name: 'vehicles', entities: vehicles.map(t => one(t)) },
        { name: 'things', entities: things.filter(t => !vehicles.includes(t)).map(t => one(t)) }
      ]
    }
    if (word === 'babies') {
      const types = entityTypes(NEWEST).filter(t => !LEFT_OUT[t] && childhood(t)).sort()
      return [{ name: 'babies', entities: types.map(t => one(t, childhood(t) === 'AgeableMob.baby' ? 'Age:-24000' : 'IsBaby:1b', { young: true })) }]
    }
    const m = /^(?:minecraft:)?(\w+)(?:\{(.*)\})?$/s.exec(word)
    if (!m || !entityTypes(NEWEST).includes(m[1])) throw new Error(`the newest game has no entity ${word}`)
    return [{ name: 'asked', entities: [one(m[1], m[2])] }]
  }).flat().reduce((groups, g) => {
    // What was asked for one by one goes in pictures together.
    const last = groups.at(-1)
    if (g.name === 'asked' && last?.name === 'asked') last.entities.push(...g.entities)
    else groups.push(g)
    return groups
  }, [])
}

// Half of what the client sees up and down, and left and right, for each block of distance: 70 degrees on a
// picture of 16 by 9.
const UP = Math.tan(35 * Math.PI / 180)
const ASIDE = UP * 16 / 9
const slot = e => e.width + (e.width > 1.2 ? 1.1 : 0.7)

const row = entities => entities.reduce((sum, e) => sum + slot(e), 0)

/** How near the player can stand and still see the highest of them whole. */
const near = (name, entities) => Math.max(name === 'vehicles' ? 5 : 3.2, 1.5 + 1.15 * Math.max(...entities.map(e => e.height)))

/** The pictures of a group: the small ones first, as many beside each other as stay easy to see. */
export function pictures ({ name, entities }) {
  const bySize = name === 'asked' ? entities : [...entities].sort((a, b) => Math.ceil(a.height * 1.5) - Math.ceil(b.height * 1.5) || Math.ceil(a.width) - Math.ceil(b.width))
  const rows = []
  for (const e of bySize) {
    const last = rows.at(-1)
    if (last && row([...last, e]) <= 2 * ASIDE * near(name, [...last, e]) * 0.92) last.push(e)
    else rows.push([e])
  }
  return rows.map((these, i) => {
    let x = -row(these) / 2
    const placed = these.map(e => {
      const middle = x + slot(e) / 2
      x += slot(e)
      // What hangs on a block or stands in one is in the middle of a block.
      return { ...e, x: (HANGS.has(e.type) || e.type === 'leash_knot' || e.type === 'experience_orb' ? Math.floor(middle) : middle - 0.5) + 0.5 }
    })
    return {
      name: rows.length > 1 ? `${name} ${i + 1}` : name,
      entities: placed,
      from: Math.max(near(name, these), row(these) / (2 * ASIDE) + 0.5),
      look: Math.max(...these.map(e => e.height)) / 2
    }
  })
}

/** The commands that put an entity of a picture there, with positions by `at`, which wants a block's. */
export function placing (e, at) {
  const cell = (dx, dy, dz) => at([Math.floor(e.x) + dx, dy, dz])
  const y = HANGS.has(e.type) ? 1 : THROWN.has(e.type) ? 0.7 : 0
  const [, feet] = at([0, 0, 0]).split(' ').map(Number)
  const blocks = HANGS.has(e.type)
    ? [`setblock ${cell(0, 1, -1)} minecraft:smooth_stone`]
    : e.type === 'leash_knot'
      ? [`setblock ${cell(0, 0, 0)} minecraft:oak_fence`]
      // It flies to the player, who is nearer than 8 blocks, so it is shut in.
      : e.type === 'experience_orb' ? [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0]].map(p => `setblock ${cell(...p)} minecraft:barrier`) : []
  const still = e.mob ? 'NoAI:1b,PersistenceRequired:1b' : 'Motion:[0d,0d,0d],acceleration_power:0d'
  const data = ['Silent:1b,Invulnerable:1b,NoGravity:1b,Rotation:[30f,0f]', still, e.data].filter(Boolean).join(',')
  return [...blocks, `summon minecraft:${e.type} ${Math.round(e.x * 100) / 100} ${feet + y} 0.5 {${data}}`]
}

/** Shows what `words` ask for, picture by picture. */
export async function showEntities (t, words) {
  t.command('difficulty normal')
  // At night, as half of the undead burn by day. Night vision alone tints everything blue, so the floor shines.
  t.command('gamerule spawn_mobs false')
  t.command('gamerule advance_time false')
  t.command('time set midnight')
  t.command(`effect give ${t.name} minecraft:night_vision infinite 0 true`)
  const floor = `fill ${t.at([-12, -1, -3])} ${t.at([12, -1, 2])}`
  t.command(`${floor} minecraft:sea_lantern`)
  t.display.key('F1')
  for (const picture of wanted(words).flatMap(pictures)) {
    const names = picture.entities.map(e => e.type)
    await t.check(`${picture.name}: ${names.join(', ')}`, async () => {
      // Out of sight first, so that nobody is seen dying.
      t.command('tp @e[type=!minecraft:player] 0 -400 0')
      t.command('kill @e[type=!minecraft:player]')
      t.command(`fill ${t.at([-9, 0, -1])} ${t.at([9, 2, 1])} minecraft:air`)
      await t.stand([0.5, 0, 0.5 + picture.from], [0.5, picture.look, 0.5])
      for (const e of picture.entities) for (const command of placing(e, t.at)) t.command(command)
      await t.sleep(2400)
      t.shot(picture.name)
      const gone = []
      for (const type of new Set(names)) if (!await t.test(`entity @e[type=minecraft:${type}]`)) gone.push(type)
      if (gone.length) throw new Error(`the server has no ${gone.join(', ')}`)
    })
  }
  t.command('kill @e[type=!minecraft:player]')
  t.command(`${floor} minecraft:grass_block`)
  t.command(`effect clear ${t.name} minecraft:night_vision`)
  t.display.key('F1')
}
