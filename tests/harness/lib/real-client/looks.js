// What a newer block or item looks like to a player, in a few numbers: the mean color of each of three by three
// parts of the place it has in a picture. That is too coarse to see a texture in, and enough to tell a wrong one. The
// places are where something always looks the same: not the sky, not a mob, nothing that moves.

import fs from 'node:fs'
import path from 'node:path'
import { GUI_SCALE } from './client.js'
import { readPng, coarse, project } from './picture.js'
import { slotPoint } from './player.js'

const PARTS = 3
/** How much of a face is left out along each edge, so that the block beside it isn't taken for a part of it. */
const EDGE = 0.1
/** Of 255. Two visits of the same version have been 5 apart at most, and a copper axe and a copper pickaxe are 26 apart. */
const MOST = 7

/** A slot of the hotbar while the player is in the world, from 0. */
export const inHotbar = (i) => (size) => slotAt([size.width / 2 + (i - 4) * 20 * GUI_SCALE, size.height - 11 * GUI_SCALE])

/** A slot of an open window, as `slotPoint` names them. */
export const inWindow = (screen, slot) => (size) => slotAt(slotPoint(size, screen, slot))

/**
 * What is seen of the block at `spot` by a player at `from` who looks at `look`: its `front`, to the west, its `top`,
 * or the `floor` of its place. The lowest third of the front is left out, because the chat covers it.
 */
export const ofBlock = (spot, from, look, side) => (size) => {
  const to = project(from, look, size)
  const [x, y, z] = spot
  // From the left and from the top, as they are on the screen.
  const point = { front: (u, v) => [x, y + 1 - v * 2 / 3, z + u], top: (u, v) => [x + 1 - v, y + 1, z + u], floor: (u, v) => [x + 1 - v, y, z + u] }[side]
  const inside = (n) => EDGE + n * (1 - 2 * EDGE)
  return (picture) => parts((u, v) => to(point(inside(u), inside(v))), picture)
}

const slotAt = ([x, y]) => (picture) => coarse(picture, { x: x - 8 * GUI_SCALE, y: y - 8 * GUI_SCALE, w: 16 * GUI_SCALE, h: 16 * GUI_SCALE }, PARTS)

/** The means of the parts of a face that isn't upright on the screen, from 12 by 12 points in each. */
function parts (at, picture, points = 12) {
  const out = []
  for (let j = 0; j < PARTS; j++) {
    for (let i = 0; i < PARTS; i++) {
      const sum = [0, 0, 0]
      for (let n = 0; n < points * points; n++) {
        const [x, y] = at((i + (n % points + 0.5) / points) / PARTS, (j + (Math.floor(n / points) + 0.5) / points) / PARTS).map(Math.floor)
        for (let c = 0; c < 3; c++) sum[c] += picture.at[(y * picture.width + x) * 3 + c]
      }
      out.push(...sum.map(v => v / points / points))
    }
  }
  return out
}

const hex = (list) => Array.from({ length: list.length / 3 }, (_, i) => list.slice(i * 3, i * 3 + 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('')).join(' ')
const numbers = (text) => text.split(' ').flatMap(c => [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16)))

/** The looks in the pictures of a visit: `{ <picture>: { <place>: <a color for each part> } }`. `shots` are `{ label, file, places }`. */
export function looksOf (shots, dir) {
  return Object.fromEntries(shots.map(({ label, file, places }) => {
    const picture = readPng(fs.readFileSync(path.join(dir, file)))
    return [label, Object.fromEntries(Object.entries(places).map(([name, place]) => [name, hex(place(picture)(picture))]))]
  }))
}

const FILE = path.join(import.meta.dirname, '..', '..', 'looks.json')

/** The looks somebody has seen and found right: `{ <version>: <as looksOf gives them> }`. */
export const recordedLooks = () => fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {}

/** Keeps them, one place a line, the oldest version first. */
export function recordLooks (all) {
  const age = (v) => v.split('.').map(n => n.padStart(3, '0')).join('.')
  const versions = Object.keys(all).sort((a, b) => age(a) < age(b) ? -1 : 1)
  fs.writeFileSync(FILE, JSON.stringify(Object.fromEntries(versions.map(v => [v, all[v]])), null, 1) + '\n')
}

/**
 * Tells of one picture after the other whether the game has drawn all there is to see: it shows what was `recorded`, or, where
 * nothing was, the same as the picture before. An item that has just come into a slot moves for a moment.
 */
export function asDrawn (recorded, dir) {
  let before = {}
  const drawn = (shot) => {
    const looks = looksOf([shot], dir)
    const then = recorded?.[shot.label]
    const { wrong } = compareLooks(looks, then ? { [shot.label]: then } : before)
    before = looks
    return !wrong.length
  }
  /** Whether it was recorded how the picture with this label looks. */
  drawn.knows = (label) => Boolean(recorded?.[label])
  return drawn
}

/** How `looks` differ from the ones recorded: `{ places, most, wrong }`, `wrong` in words. */
export function compareLooks (looks, recorded) {
  const [wrong, all] = [[], []]
  for (const [label, places] of Object.entries(recorded)) {
    for (const [name, then] of Object.entries(places)) {
      const now = looks[label]?.[name]
      if (!now) { wrong.push(`no picture of ${label}, ${name}`); continue }
      const [a, b] = [numbers(now), numbers(then)]
      const off = Math.max(...a.map((v, i) => Math.abs(v - b[i])))
      all.push(off)
      if (!(off <= MOST)) wrong.push(`${label}, ${name}: ${off} off`)
    }
  }
  for (const [label, places] of Object.entries(looks)) {
    for (const name of Object.keys(places)) if (!recorded[label]?.[name]) wrong.push(`${label}, ${name} is new, so nothing to compare it with`)
  }
  return { places: all.length, most: Math.max(0, ...all), wrong }
}
