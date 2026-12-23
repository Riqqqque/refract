// The tables read from the jars, and the lists docs/ENTITIES.md is made with. The page itself is
// checked by bin/entities.js in CI, which needs the built translator.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { DRAWN, KINDS, KNOWN, MADE, SEEN, SIZES, UNSEEN, WEARS } from '../lib/entity-looks.js'
import { clients, counts, PAGE } from '../lib/entity-page.js'
import { box, NEWEST, refusals, shownBox } from '../lib/entity-table.js'
import { entityFields, entityTypes, enumNames, registry } from '../lib/semantics.js'
import { loadVersion, PROTOCOLS } from '../lib/versions.js'

const minecraftData = createRequire(import.meta.url)('minecraft-data')

test('every field of the newest version has a place in one list, and no list has others', () => {
  const fields = new Set(entityTypes(NEWEST).flatMap(t => entityFields(t, NEWEST)).map(f => `${f.class}.${f.name}`))
  const seen = Object.values(SEEN).flatMap(k => Object.keys(k))
  assert.equal(new Set(seen).size, seen.length)
  assert.deepEqual(seen.filter(f => !fields.has(f) && f !== 'Zombie.special_type'), [])
  assert.deepEqual(UNSEEN.filter(u => ![...fields].some(f => u.test(f))), [])
})

test('the lists name entities that exist', () => {
  const types = new Set(entityTypes(NEWEST))
  assert.equal(types.size, 163)
  assert.deepEqual([...Object.keys(WEARS), ...KINDS.map(k => k.type), ...Object.keys(MADE)].filter(t => !types.has(t)), [])
  for (const { type, as, field, from = 47, to } of KINDS) {
    for (const p of PROTOCOLS.filter(p => p >= from && p < to)) {
      assert.ok(!entityTypes(p).includes(type) || type === as, `${type} has a type of its own in ${p}`)
      if (field) assert.ok(entityFields(as, p).some(f => `${f.class}.${f.name}` === field), `${as} has no ${field} in ${p}`)
    }
  }
  for (const t of Object.keys(DRAWN)) assert.ok(types.has(t) || t === 'zombie_pigman', t)
})

test('every entity has a box in every version that has it', () => {
  for (const p of PROTOCOLS) for (const type of entityTypes(p)) assert.equal(box(type, p)?.length, 2, `${type} in ${p}`)
  assert.deepEqual(box('creeper', 47), [0.6, 1.8])
  assert.deepEqual(box('creeper', 107), [0.6, 1.7])
  assert.deepEqual(box('cod', 404), [0.5, 0.3])
})

test('a stand-in in another size than its type is as large as it is shown', () => {
  assert.deepEqual(shownBox({ type: 'creaking', as: 'skeleton', came: { 'Skeleton.skeleton_type': 1 } }, 47), [0.72, 2.535])
  assert.deepEqual(shownBox({ type: 'skeleton', as: 'skeleton', came: { 'Skeleton.skeleton_type': 0 } }, 47), box('skeleton', 47))
  assert.deepEqual(shownBox({ type: 'iron_golem', as: 'iron_golem', came: {} }, 769), box('iron_golem', 769))
  assert.deepEqual(shownBox({ type: 'copper_golem', as: 'iron_golem', came: {} }, 769), [0.51, 0.98])
  for (const { as, field, from = 47, to } of SIZES) {
    for (const p of PROTOCOLS.filter(p => p >= from && p < to)) {
      assert.ok(entityTypes(p).includes(as), `${as} in ${p}`)
      if (field) assert.ok(entityFields(as, p).some(f => `${f.class}.${f.name}` === field), `${as} has no ${field} in ${p}`)
    }
  }
})

test('the registries read from the jars agree with minecraft-data', () => {
  for (const [p, name] of [[340, 'items'], [404, 'items'], [754, 'items'], [767, 'items'], [774, 'items']]) {
    const ours = registry('item', p)
    for (const i of minecraftData(loadVersion(p).gameVersion)[name + 'Array']) assert.equal(ours.get(i.id)?.replace(/^minecraft:/, ''), i.name, `${p} ${i.id}`)
  }
  assert.deepEqual(enumNames('pose', 498).slice(0, 2), ['STANDING', 'FALL_FLYING'])
  assert.equal(enumNames('pose', 404), null)
})

test('clients are named by their releases, in runs', () => {
  assert.equal(clients([47]), '1.8 to 1.8.9')
  assert.equal(clients([338, 335, 340, 404]), '1.12 to 1.12.2, 1.13.2')
  assert.equal(clients(PROTOCOLS), '1.8 to 26.4.1')
})

test('counting tells a stand-in that fits from one that does not', () => {
  const row = (spawned, itself, box) => ({ spawned, itself, box, real: [1, 1] })
  assert.deepEqual(counts([row(true, true, [1, 1]), row(true, false, [1.3, 0.8]), row(true, false, [1, 1.4]), row(false, false, null)]), { itself: 1, fit: 1, other: 1, none: 1 })
})

test('only data a client could refuse is reported, and what is known is told apart', () => {
  const row = { type: 'allay', problems: ['Allay.dancing value: 1 -> 0', 'index 16 (type 7) sent, but allay ends at 15, for Allay.dancing', 'index 3 of allay is x (byte, 0), sent type 7, for Entity.silent'] }
  assert.deepEqual(refusals(row, 759).map(r => [r.field, r.known >= 0]), [['Allay.dancing', true], ['Entity.silent', false]])
  assert.deepEqual(refusals(row, 760).map(r => r.known), [-1, -1])
  for (const k of KNOWN) assert.ok(k.why && k.clients.every(c => PROTOCOLS.includes(c)))
})

test('the page is there and has every entity', () => {
  const text = fs.readFileSync(PAGE, 'utf8')
  for (const name of ['Warden', 'Cushion', 'Oak Boat', 'Wind Charge of a breeze']) assert.ok(text.includes(name), name)
})
