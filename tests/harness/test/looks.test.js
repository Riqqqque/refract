import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { asDrawn, compareLooks, inHotbar, looksOf } from '../lib/real-client/looks.js'
import { writePng } from '../lib/real-client/picture.js'
import { edgeOfHotbar, loading, makePlayer, meanOf, purple, uncovered } from '../lib/real-client/player.js'
import { tour } from '../lib/real-client/tour.js'

const size = { width: 1280, height: 720 }

/** The pictures the tour takes, with their places, without a game or a server. */
async function pictures () {
  const shots = []
  const nothing = async () => ''
  const t = {
    name: 'Nobody',
    server: { feet: 170, lines: [], command () {}, ask: nothing, waitFor: nothing },
    client: { say: nothing, leftClick: nothing, rightClick: nothing },
    display: { ...size, keyDown () {}, keyUp () {}, key () {}, buttonDown () {}, buttonUp () {}, pointer () {} },
    at: p => p.join(' '),
    shot () {},
    judge: async (label, places) => { shots.push({ label, file: `${label}.png`, places }) },
    // A part ends where it asks the server what came of it, which is after its pictures.
    check: async (name, part) => { try { await part({}) } catch {} },
    ...Object.fromEntries(['sleep', 'tell', 'stand', 'give', 'until', 'has', 'test', 'count', 'click', 'clickAt', 'sameInventory', 'leaveAndJoin', 'worldChanged', 'seesGame', 'seesWindow'].map(n => [n, nothing]))
  }
  await tour(t)
  return shots
}

/** A picture where every pixel has the color `paint` gives it. */
const picture = (paint) => {
  const at = Buffer.alloc(size.width * size.height * 3)
  for (let y = 0; y < size.height; y++) for (let x = 0; x < size.width; x++) at.set(paint(x, y), (y * size.width + x) * 3)
  return writePng({ ...size, at })
}

test('the places of the tour are on the screen, and one wrong item in a slot is found', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-looks-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const shots = await pictures()
  assert.deepEqual(shots.map(s => s.label), ['chat and a command', 'breaking pale_oak_log', 'breaking sulfur', 'breaking leaf_litter', 'three blocks placed', 'chest', 'crafting', 'a cow and a copper golem', 'played on'])
  const plain = picture(() => [120, 130, 140])
  for (const { file } of shots) fs.writeFileSync(path.join(dir, file), plain)
  const recorded = looksOf(shots, dir)
  assert.equal(Object.values(recorded).flatMap(p => Object.values(p)).length, 22)
  for (const places of Object.values(recorded)) for (const look of Object.values(places)) assert.equal(look, Array(9).fill('78828c').join(' '))
  assert.deepEqual(compareLooks(recorded, recorded), { places: 22, most: 0, wrong: [] })

  // The sword in the chest, a quarter of whose pixels have another color. The slots beside it stay as they are.
  const sword = shots.find(s => s.label === 'chest')
  fs.writeFileSync(path.join(dir, sword.file), picture((x, y) => x % 2 && y % 2 && x >= 516 && x < 548 && y >= 228 && y < 260 ? [40, 130, 140] : [120, 130, 140]))
  const { wrong } = compareLooks(looksOf(shots, dir), recorded)
  assert.equal(wrong.length, 1)
  assert.match(wrong[0], /^chest, sword: \d+ off$/)
})

test('a place that has gone or is new is told', () => {
  const recorded = { chest: { sword: 'ff0000', planks: '00ff00' } }
  assert.deepEqual(compareLooks({ chest: { sword: 'fe0103' } }, recorded).wrong, ['no picture of chest, planks'])
  assert.deepEqual(compareLooks({ chest: { sword: 'ff0000', planks: '00ff00', flowers: '000000' } }, recorded).wrong, ['chest, flowers is new, so nothing to compare it with'])
})

test('without a record a picture is done when it is like the one before, and with one when it shows that', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-looks-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const draw = (label, red) => {
    fs.writeFileSync(path.join(dir, 'shot.png'), picture(() => [red, 130, 140]))
    return { label, file: 'shot.png', places: { 'hotbar 1': inHotbar(0) } }
  }
  const fresh = asDrawn(undefined, dir)
  // The item is still on its way into the slot, then it lies there. The next picture starts over.
  assert.deepEqual([200, 160, 120, 120].map(red => fresh(draw('axe', red))), [false, false, false, true])
  assert.deepEqual([120, 120].map(red => fresh(draw('pickaxe', red))), [false, true])

  const known = asDrawn(looksOf([draw('axe', 120)], dir), dir)
  assert.deepEqual([200, 200, 120].map(red => known(draw('axe', red))), [false, false, true])
})

test('a picture is taken again while the game has not drawn what was recorded, and a wrong one stays wrong', async () => {
  const taken = []
  const player = (drawnAfter, lateMs) => makePlayer({
    client: { name: 'Nobody' }, server: { feet: 170 }, display: { shot: file => taken.push(file) }, shotsDir: 'shots', report: { shots: [] },
    fits: () => taken.length >= drawnAfter, lateMs
  })
  // On a busy machine three pictures can take longer than a second.
  const late = player(3, 60000)
  await late.judge('chest', { sword: () => {} })
  assert.equal(taken.length, 3)
  assert.equal(new Set(taken).size, 1)
  assert.deepEqual([late.judged.length, late.toSee.length], [1, 0])

  taken.length = 0
  const wrong = player(Infinity, 1000)
  await wrong.judge('chest', { sword: () => {} }, { moves: true })
  assert.ok(taken.length > 1 && wrong.judged[0].lateMs > 1000)
  assert.deepEqual([wrong.judged.length, wrong.toSee.length], [1, 1])
})

test('an operator\'s game says when it has got to a command, and any other gets the time it may need', async () => {
  const player = (says) => {
    const lines = []
    const waitFor = async (re, ms, from) => { if (!lines.slice(from).some(l => re.test(l))) throw new Error('silence') }
    const commands = []
    const client = { name: 'Nobody', lines, waitFor }
    const server = { feet: 0, lines: [], command: (c) => { commands.push(c); if (says) lines.push(`[12:00:00] [Render thread/INFO]: [System] [CHAT] [Server: Teleported Nobody to 0.5`) } }
    return { commands, t: makePlayer({ client, server, display: {}, shotsDir: 'shots', report: { shots: [], checks: [] }, log: () => {} }) }
  }
  const lasts = async (t) => { const began = Date.now(); await t.stand([0.5, 0, 0.5], [2, 0, 0]); return Date.now() - began }
  const told = player(true)
  told.t.operator = true
  assert.ok(await lasts(told.t) < 300)
  assert.match(told.commands[0], /^tp Nobody /)
  assert.ok(await lasts(player(true).t) >= 490)
})

test('many questions to the server get their answers in order', async () => {
  const lines = ['[Server thread/INFO]: Test passed']
  const server = { feet: 0, lines, command: (c) => { setTimeout(() => lines.push(/hotbar\.[02] /.test(c) ? 'Test passed, count: 1' : 'Test failed'), 20) } }
  const t = makePlayer({ client: { name: 'Nobody', lines: [] }, server, display: {}, shotsDir: 'shots', report: { shots: [] } })
  assert.deepEqual(await t.tests([0, 1, 2].map(n => `items entity Nobody hotbar.${n} *`)), [true, false, true])
})

test('a window, a menu or a loading screen over the game is seen by the edge of the hotbar', async () => {
  const row = (a, b) => String.fromCharCode(a, a, a, a, a, a, b, b, b, b, b, b)
  const [plays, darker, loads] = [row(71, 0).repeat(36), row(40, 0).repeat(36), String.fromCharCode(33, 23, 16).repeat(4 * 36)]
  assert.deepEqual(edgeOfHotbar(size), { x: 818, y: 680, w: 4, h: 36 })
  assert.deepEqual([plays, darker, loads, plays.slice(12) + row(71, 12)].map(uncovered), [true, false, false, false])

  const screens = [loads, loads, plays, plays, darker]
  let lost = null
  const player = makePlayer({
    client: { name: 'Nobody', lines: [] },
    server: { feet: 170 },
    display: { ...size, part: () => screens.length > 1 ? screens.shift() : screens[0] },
    report: { shots: [] },
    lost: () => lost
  })
  assert.equal(await player.seesGame(), true)
  assert.equal(screens.length, 2)
  assert.equal(await player.seesWindow(), true)
  // Nothing comes: it says so when the time is up, and at once when the player is out of the game.
  assert.equal(await player.seesGame(60), false)
  lost = 'thrown out'
  const began = Date.now()
  assert.equal(await player.seesGame(5000), false)
  assert.ok(Date.now() - began < 1000)
})

test('the loading screen over a menu and a portal are told by their colour', () => {
  assert.deepEqual(meanOf(String.fromCharCode(10, 20, 30, 20, 40, 60)), [15, 30, 45])
  // As it is, half gone, and white on 1.14 and 1.15. Then the menu's dirt, and a menu in front of the world.
  assert.deepEqual([[239, 50, 61], [134, 38, 38], [255, 255, 255], [30, 22, 16], [130, 160, 200]].map(loading), [true, true, true, false, false])
  // Three places in a portal, then the sky, the grass, and obsidian.
  assert.deepEqual([[83, 16, 160], [120, 60, 200], [45, 20, 95], [120, 167, 255], [90, 120, 60], [15, 15, 24]].map(purple), [true, true, true, false, false, false])
})
