// Every block a resource pack of Refract shows, as Mojang's own client draws it: on stairs up a slope that
// the player looks straight at, so that each block shows its front and its top. The same slope on the
// newest game shows what they should look like, and `bin/compare-gallery.js` lays the two side by side.

import { shownOn, stateText } from '../../../../tools/textures/shown.js'
import { stateOf } from '../../../../tools/textures/data.js'
import { toProtocol } from '../versions.js'

export const COLUMNS = 9
export const ROWS = 7
export const PICTURE = COLUMNS * ROWS

/** Where the player stands, on a barrier, and the point looked at. */
export const FROM = [0.5, 9, 2.5]
export const LOOK = [0.5, 3.5, -3.5]

/** Where the `n`th block of a picture is, relative to the middle of the scene: from the left, bottom row first. */
export function spot (n) {
  const row = Math.floor(n / COLUMNS)
  return [(n % COLUMNS - (COLUMNS - 1) / 2) * 2, row, -1 - row]
}

/**
 * States with displays over them: every form blocks have, shared out among those that have the same, as stairs do. At most a page of each kind, and each
 * block once at least.
 */
export function coated (coats) {
  return [...Map.groupBy(coats, c => c.pattern).values()].flatMap(blocks => {
    const forms = new Map()
    for (const [i, models] of blocks[0].states.entries()) {
      const key = models.join()
      if (key && (!forms.has(key) || !dry(blocks[0].first + forms.get(key)))) forms.set(key, i)
    }
    const all = [...forms.values()]
    const count = Math.max(blocks.length, Math.min(all.length, PICTURE))
    return Array.from({ length: count }, (_, n) => blocks[n % blocks.length].first + all[Math.floor(n * Math.max(1, all.length / count)) % all.length])
  })
}
const dry = id => stateOf(id)[1].waterlogged !== 'true'

/**
 * The pictures of the pack for `version`: lists of block states as a command has them. First each look
 * the pack has, then what has displays over it, then the real blocks that lent a state for one, in that very state.
 */
export function pictures (version) {
  const { looks, coats } = shownOn(toProtocol(version))
  const firsts = new Map()
  for (const [id, carrier] of looks) if (!firsts.has(carrier)) firsts.set(carrier, id)
  const lenders = new Map()
  for (const carrier of firsts.keys()) lenders.set(stateOf(carrier)[0], carrier)
  return [['looks', [...firsts.values()]], ['coats', coated(coats)], ['lenders', [...lenders.values()]]].flatMap(([kind, ids]) => {
    const states = ids.map(stateText)
    return Array.from({ length: Math.ceil(states.length / PICTURE) }, (_, i) => ({ name: `${kind} ${i + 1}`, states: states.slice(i * PICTURE, (i + 1) * PICTURE) }))
  })
}

/** Which of the packs named in a scene the game `version` shows: its own, or all of them if it has none there. */
export const galleryOf = (wanted, version) => [wanted].flat().includes(version) ? [version] : [wanted].flat()

/** Builds each picture of the packs for `versions` and takes it, or only those of the kind `pages`. */
export async function showGallery (t, versions, pages) {
  const wide = COLUMNS + 2
  const all = versions.flatMap(version => {
    const found = pictures(version).filter(p => !pages || p.name.startsWith(pages))
    if (!found.length) throw new Error(`the pack for ${version} has no blocks`)
    return found.map(p => ({ ...p, name: `${version} ${p.name}` }))
  })
  for (let row = 0; row < ROWS + 2; row++) {
    t.command(`fill ${t.at([-wide, row - 1, -1 - row])} ${t.at([wide, row - 1, -ROWS - 3])} minecraft:light_gray_concrete`)
  }
  // Among the lenders are saplings, and a grown tree hides every picture after it.
  t.command('gamerule minecraft:random_tick_speed 0')
  t.command(`setblock ${t.at([0, 8, 2])} minecraft:barrier`)
  await t.stand(FROM, LOOK)
  t.display.key('F1')
  for (const { name, states } of all) {
    await t.check(`${name}: ${states.length} blocks`, async notes => {
      // The newest game shows every pack's pages, and would see the sun go down.
      t.command('time set noon')
      // A sheep may have walked in, and a cactus with no sand under it drops itself.
      t.command('kill @e[type=!minecraft:player]')
      for (let i = 0; i < PICTURE; i++) t.command(`setblock ${t.at(spot(i))} minecraft:air strict`)
      for (const [i, state] of states.entries()) t.command(`setblock ${t.at(spot(i))} minecraft:${state} strict`)
      await t.sleep(2500)
      const gone = []
      for (const [i, state] of states.entries()) if (!await t.has(spot(i), state)) gone.push([i, state])
      if (gone.length === states.length) throw new Error(`the server kept none of ${states.join(' ')}`)
      // Some work by themselves: a creaking heart sleeps by day, a vault closes with nobody to pay. They are put again
      // right before the picture.
      for (const [i, state] of gone) t.command(`setblock ${t.at(spot(i))} minecraft:${state} strict`)
      await t.sleep(500)
      t.shot(name)
      if (gone.length) notes.changed = [...new Set(gone.map(([, state]) => state.split('[')[0]))].join(' ')
    })
  }
  t.display.key('F1')
}
