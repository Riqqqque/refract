import assert from 'node:assert/strict'
import test from 'node:test'
import { colourOf, howMuch, lowest, percent, protocolsOf, rowsOf } from '../lib/how-much.js'
import { blocksPage, everyBlock } from '../lib/block-acts-page.js'
import { bots, familyRows, holds, page, share, shortTable, whatDiffers, withTable, wordsFor } from '../lib/compatibility-page.js'
import { chart } from '../lib/compatibility-chart.js'
import { PROTOCOLS } from '../lib/versions.js'

const acts = everyBlock()
const numbers = howMuch(acts)

test('every protocol is counted, and the two that nothing is translated to have everything', () => {
  assert.deepEqual([...numbers.keys()], PROTOCOLS)
  for (const id of [778, 779]) {
    const { use, ...looks } = numbers.get(id)
    for (const n of [...Object.values(looks), ...Object.values(use)]) assert.equal(n.count, n.of)
  }
  for (const [id, n] of numbers) {
    if (id < 778) for (const what of ['blocks', 'mobs']) assert.ok(n[what].count < n[what].of, `${what} on ${id}`)
    assert.equal(n.sounds === null, id === 47, `sounds on ${id}`)
  }
})

test('a share is rounded down and never gets a better colour than its number', () => {
  const of = count => ({ count, of: 1000 })
  assert.equal(percent(of(999)), 99)
  assert.deepEqual([1000, 900, 899, 750, 749, 500, 499, 0].map(n => colourOf(of(n))[0]), ['green', 'green', 'yellow', 'yellow', 'orange', 'orange', 'red', 'red'])
  assert.equal(share(null), 'not counted')
  assert.equal(share(of(899)), '🟨 89 %')
  assert.equal(lowest([of(900), of(500), of(700)]).count, 500)
  assert.equal(lowest([of(900), null]), null)
})

test('versions and tables of the other pages are read whole or not at all', () => {
  assert.deepEqual(protocolsOf('1.9 to 1.9.4'), [107, 108, 109, 110])
  assert.deepEqual(protocolsOf('1.16.5'), [754])
  assert.throws(() => protocolsOf('1.9 to 1.8'), /No such versions/)
  assert.throws(() => protocolsOf('1.7.10'), /No such versions/)
  const text = '# Page\n\n| A | B |\n|---|---|\n| 1 | x |\n\n| Client | Itself |\n|---|---:|\n| 1.8 | 71 |\n| 1.9 | 82 |\n\nEnd'
  assert.deepEqual(rowsOf(text, ['Client', 'Itself']), [{ Client: '1.8', Itself: '71' }, { Client: '1.9', Itself: '82' }])
  assert.throws(() => rowsOf(text, ['Client', 'Stand-in']), /No table with/)
})

test('what differs is told in the row of the newest version it goes for', () => {
  const facts = whatDiffers([
    { up_to: '26.3', from: '1.21.5', what: 'a is so', how: 'measured' },
    { up_to: '1.21.1', what: 'b is so', how: 'read in code', readme: true }
  ])
  assert.equal(wordsFor(facts, ['26.3']), 'a is so (1.21.5 to 26.3)')
  assert.equal(wordsFor(facts, ['1.21', '1.21.1']), 'b is so')
  assert.equal(wordsFor(facts, ['1.21', '1.21.1', '1.21.2', '1.21.3']), 'b is so (up to 1.21.1)')
  assert.equal(wordsFor(facts, ['1.8']), '')
  const wrong = change => () => whatDiffers([{ up_to: '1.21.1', what: 'b is so', how: 'measured', ...change }])
  assert.throws(wrong({ up_to: '1.21.99' }), /no version/)
  assert.throws(wrong({ from: '26.3' }), /newer than/)
  assert.throws(wrong({ how: 'heard' }), /what-differs/)
  assert.throws(wrong({ what: 'A sentence.' }), /part of a sentence/)
  assert.throws(wrong({ sure: 'yes' }), /what-differs/)
  assert.throws(() => whatDiffers([...facts].reverse().map(f => ({ up_to: f.last, what: f.what, how: f.how }))), /newest versions go first/)
})

test('a row says what the bots did, and nothing passes that did not', () => {
  assert.equal(bots({ join: true, play: true, online: true }), '✅')
  assert.equal(bots({ join: true, play: false }), 'play failed, online login not tried')
  assert.equal(bots(), 'join not tried, play not tried, online login not tried')
  const text = page({ 47: { join: true, play: true, online: true, client: false } }, numbers, whatDiffers())
  assert.equal(text.split('\n').filter(l => /^\| [\d.]+( to [\d.]+)? \| \d+ \|/.test(l)).length, PROTOCOLS.length)
  assert.match(text, /\| 1\.8 to 1\.8\.9 \| 47 \| ✅ \| failed \|/)
  assert.match(text, /\| 1\.12\.2 \| 340 \| join not tried, play not tried, online login not tried \| not played \|/)
})

test('a family has the numbers of its lowest version, and passes only when every version did', () => {
  const passed = Object.fromEntries(PROTOCOLS.map(id => [id, { join: true, play: true, online: true, client: 'yes' }]))
  const facts = whatDiffers([
    { up_to: '26.3', what: 'a is so', how: 'measured', readme: true },
    { up_to: '1.21.1', what: 'b is so', how: 'measured' },
    { up_to: '1.16.5', what: 'c is so', how: 'measured', readme: true }
  ])
  const rows = familyRows(passed, numbers, facts)
  assert.equal(rows.length, 11)
  const row = name => rows.find(r => r.name === name)
  for (const r of rows) {
    assert.ok(r.plays)
    for (const what of ['blocks', 'items', 'mobs']) for (const id of r.ids) assert.ok(percent(r[what]) <= percent(numbers.get(id)[what]), `${what} on ${id}`)
  }
  assert.equal(row('1.8 to 1.8.9').sounds, null)
  assert.equal(row('26.4 to 26.4.1').use.count, row('26.4 to 26.4.1').use.of)
  const line = name => shortTable(rows).split('\n').find(l => l.startsWith(`| ${name} |`))
  assert.match(line('26.4 to 26.4.1'), /\| Nothing \|$/)
  assert.match(line('26.1 to 26.3'), /\| A is so \|$/)
  assert.match(line('1.19.4 to 1.21.1'), /\| The same \|$/)
  assert.match(line('1.14 to 1.16.5'), /\| The same, and c is so \|$/)
  assert.equal(familyRows({ ...passed, 47: { ...passed[47], client: false } }, numbers, facts).at(-1).plays, false)
  assert.equal(familyRows({ ...passed, 47: { ...passed[47], play: false } }, numbers, facts).at(-1).plays, false)
})

test('the picture has a number and a bar for every field, and says in words what it shows', () => {
  const rows = familyRows({}, numbers, whatDiffers())
  const svg = chart(rows, 51, 52)
  assert.match(svg, /51 of 52 protocols join and play/)
  assert.match(chart(rows, 52, 52), /Every version from 1\.8 to 26\.4\.1 joins and plays/)
  assert.equal(svg.match(/<title>\d+ %<\/title>/g).length, rows.length * 5 - 1)
  assert.equal(svg.match(/<title>\?<\/title>/g).length, 1) // the sounds of 1.8
  const said = svg.match(/<desc id="description">([^<]+)</)[1]
  for (const { name } of rows) assert.ok(said.includes(`${name}: blocks `), name)
  assert.match(said, /1\.8 to 1\.8\.9: .*sounds not counted, use \d+ %/)
  // Nothing is drawn past the right edge.
  for (const [, x, w] of svg.matchAll(/d="M([\d.]+) [\d.]+h([\d.]+)v/g)) assert.ok(Number(x) + Number(w) <= 880)
})

test('the short table takes only the place between its two marks', () => {
  const [start, end] = ['<!-- The table of versions is made by tests/harness/bin/compatibility.js. Do not edit it by hand. -->', '<!-- End of the table of versions. -->']
  const text = `Before\n\n${start}\n\nold\n\n${end}\n\nAfter\n`
  const made = withTable(text, 'new')
  assert.equal(made, text.replace('old', 'new'))
  assert.equal(withTable(made, 'new'), made)
  assert.throws(() => withTable('Before\n', 'new'), /two marks/)
  assert.throws(() => withTable(`${end}\n${start}`, 'new'), /two marks/)
})

test('how blocks act is told from the shapes of both games', () => {
  const on = (id, name) => acts.get(id).get(name)
  assert.deepEqual(on(47, 'lantern'), ['touch', 'open', 'outline']) // a torch
  assert.equal(on(498, 'lantern'), undefined) // 1.14's own
  assert.deepEqual(on(340, 'cobblestone_wall'), ['outline'])
  assert.equal(on(754, 'infested_stone'), undefined) // sent as plain stone, engine/textures/alike.calx
  for (const [id, found] of acts) for (const name of ['stone', 'oak_planks', 'air']) assert.ok(!found.has(name), `${name} on ${id}`)
  const text = blocksPage(acts)
  assert.match(text, /\| 1\.8 to 1\.13\.2 \| .*`lantern`/)
  assert.doesNotMatch(text, /undefined|NaN/)
})

test('a sentence about a block goes for just the versions the tables say', () => {
  const says = up => whatDiffers([{ up_to: up, what: 'a candle breaks at one click', how: 'measured', while: 'touch candle' }])
  assert.equal(holds(says('1.16.5'), acts).length, 1)
  assert.throws(() => holds(says('1.18.2'), acts), /up to 1\.18\.2, and by the tables it is up to 1\.16\.5/)
  assert.throws(() => holds(whatDiffers([{ up_to: '1.8.9', what: 'stone breaks at one click', how: 'measured', while: 'touch stone' }]), acts), /no version does that/)
})
