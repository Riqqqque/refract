import test from 'node:test'
import assert from 'node:assert/strict'
import { itemReport, protocolsOf, saidOf, versions } from '../lib/item-report.js'
import { FACTS, heldBack, itemName, kind, places } from '../lib/item-kinds.js'
import { stacks, strangeEgg, wrongBar } from '../lib/item-sweep.js'

test('neighbouring protocols are one range of versions', () => {
  assert.equal(versions([47]), '1.8 to 1.8.9')
  assert.equal(versions([340, 47, 107, 108]), '1.8 to 1.9.1, 1.12.2')
  assert.equal(versions([779]), '26.4.1')
  for (const some of [[47], [47, 107, 108, 340], [47, 340, 779]]) assert.deepEqual(protocolsOf(versions(some)), some)
})

test('older names are read as today\'s', () => {
  for (const [old, protocol] of [['cooked_fished', 47], ['grass', 763], ['scute', 765]]) assert.notEqual(itemName(old, protocol), undefined)
  assert.equal(itemName('scute', 765), 'turtle_scute')
})

test('every item has a kind, and a block is told from an item', () => {
  for (const item of Object.keys(FACTS)) assert.ok(kind(item), item)
  assert.equal(places('stone'), true)
  assert.equal(places('stick'), false)
})

test('an old game holds back a block it thinks can\'t go there', () => {
  assert.equal(heldBack('lantern', 'torch', 340), 'a floor or a wall')
  assert.equal(heldBack('lantern', 'torch', 393), null, 'from 1.13 the server is always told')
  assert.equal(heldBack('lantern', 'glowstone_dust', 340), null, 'not a block')
  assert.equal(heldBack('cherry_sapling', 'birch_sapling', 47), null, 'the same needs')
  assert.equal(heldBack('barrel', 'cobblestone', 47), null)
})

test('a stand-in\'s durability bar is as long as the real one', () => {
  assert.equal(wrongBar('netherite_pickaxe', 1015, 'diamond_pickaxe', 780), null)
  assert.match(wrongBar('netherite_pickaxe', 2030, 'diamond_pickaxe', 2030), /^2031 uses shown as 1561$/, 'worn past what it is shown as')
  assert.ok(wrongBar('copper_pickaxe', 189, 'iron_pickaxe', 189), 'nearly broken, and shown with a quarter left')
  assert.ok(wrongBar('brush', 1, 'shears', 0), 'worn, and shown as new')
  assert.equal(wrongBar('wolf_armor', 5, 'iron_horse_armor', 5), null, 'shown as something that has no bar')
})

test('the sweep has every item once as it is, and no air', () => {
  const plain = stacks(['plain']).map(s => s.item)
  assert.equal(plain.length, Object.keys(FACTS).length - 1)
  assert.equal(new Set(plain).size, plain.length)
  assert.ok(!plain.includes('air'))
})

test('the report joins versions, and gives a reason or says open', () => {
  const report = protocol => ({ protocol, sent: 1, rows: [['bundle', { native: false, shown: 'leather' }]], faults: [{ class: 'stack', item: 'bundle', variant: 'plain', nr: 0, detail: '1 as 64' }] })
  const made = [{ item: 'bundle', variant: 'plain' }]
  assert.match(itemReport([report(47), report(107)], made, () => null), /\| `bundle` \| 1 as 64 \| `leather` \| 1\.8 to 1\.9 \| Open \|/)
  assert.match(itemReport([report(47)], made, () => 'Because.'), /\| Because\. \|/)
})

test('an egg of a mob the old game doesn\'t have is not one of its own', () => {
  const stack = id => ({ nbtData: { EntityTag: { id } } })
  assert.equal(strangeEgg(340, stack('minecraft:cod'), { id: 383 }), true)
  assert.equal(strangeEgg(340, stack('minecraft:zombie_pigman'), { id: 383 }), false)
  assert.equal(strangeEgg(110, stack('PigZombie'), { id: 383 }), false)
  assert.equal(strangeEgg(393, stack('minecraft:cod'), { id: 383 }), false, 'from 1.13 each mob has an egg of its own')
})

test('a page says the same of a version when it is made from a few of them', () => {
  const colors = ['white', 'red', 'blue', 'lime', 'pink']
  const made = [...colors.map(c => `${c}_bundle`), 'shield', 'mace'].map(item => ({ item, variant: 'plain' }))
  const fault = (item, name = 'stack', detail = '1 as 64') => ({ class: name, item, variant: 'plain', nr: 0, detail })
  // Of the bundles one is right in 1.9, so the page of all has them in two rows and names what a page of 1.8 alone counts.
  const report = (protocol, faults) => ({ protocol, sent: made.length, rows: made.map(({ item }) => [item, { native: false, shown: 'leather' }]), faults })
  const all = [
    report(47, [...colors.map(c => fault(`${c}_bundle`)), fault('shield', 'use', 'guard as nothing'), fault('mace', 'lost', 'lore')]),
    report(107, [...colors.slice(1).map(c => fault(`${c}_bundle`)), fault('shield', 'use', 'guard as nothing')]),
    report(340, [fault('mace', 'failed', 'no word')])
  ]
  const page = itemReport(all, made, () => null)
  const alone = some => itemReport(all.filter(r => some.includes(r.protocol)), made, () => 'Because.')
  for (const some of [[47], [107], [340], [47, 340]]) {
    const said = saidOf(page, some)
    assert.ok(said.size >= some.length)
    assert.deepEqual(new Map([...said].sort()), new Map([...saidOf(alone(some), some)].sort()))
  }
  assert.notDeepEqual(saidOf(page, [47]), saidOf(page, [107]))
  const worse = structuredClone(all)
  worse[1].faults.push(fault('white_bundle'))
  assert.notDeepEqual(saidOf(itemReport(worse, made, () => null), [107]), saidOf(page, [107]))
  assert.deepEqual(saidOf(itemReport(worse, made, () => null), [47]), saidOf(page, [47]))
})
