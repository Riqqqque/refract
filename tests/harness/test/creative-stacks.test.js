import assert from 'node:assert/strict'
import test from 'node:test'
import { creativeStacks, sentBack } from '../lib/creative-stacks.js'
import { everyValue, isSent } from '../lib/every-value.js'
import { channelPackets, clickPackets } from '../lib/channels.js'
import { parsePacket } from '../lib/protocol.js'
import { loadVersion } from '../lib/versions.js'

test('every stack a creative player can have in hand is written for each kind of game', () => {
  for (const protocol of [47, 107, 340, 404, 477, 754, 763, 765, 766, 768, 774]) {
    const stacks = creativeStacks(loadVersion(protocol))
    assert.deepEqual(stacks.filter(s => s.failed).map(s => `${s.at}: ${s.failed}`), [], `protocol ${protocol}`)
    assert.equal(stacks.length > 0, true)
  }
})

test('what a server sends comes back with a length for each component from 1.21.5 on, and the same each time', () => {
  const version = loadVersion(774)
  const sent = everyValue(version, { only: /^set_slot$/ }).cases.filter(c => /<(instrument|trim)>/.test(c.at)).slice(0, 40)
  const once = sentBack(version, sent).map(c => c.payload.toString('hex'))
  assert.deepEqual(sentBack(version, sent).map(c => c.payload.toString('hex')), once)
  const { item } = parsePacket(version, 'play', 'toServer', sentBack(version, sent)[0].payload).data
  assert.equal(Buffer.isBuffer(item.components[0].data), true)
})

test('what no player sends is left out', () => {
  assert.equal(isSent({ packet: 'pick_item', at: 'slot', pick: 4 }), false)
  assert.equal(isSent({ packet: 'pick_item', at: 'slot', pick: 12 }), true)
  assert.equal(isSent({ packet: 'set_creative_slot', at: 'item.components[].data<container>.contents[].itemId', pick: 0 }), false)
  assert.equal(isSent({ packet: 'set_creative_slot', at: 'item.components[].data<container>.contents[].itemId', pick: 5 }), true)
})

test('the old games have a channel for what later ones have a packet for', () => {
  const said = protocol => new Set(channelPackets(loadVersion(protocol)).map(c => c.at))
  assert.equal([...said(393)].some(name => /[^a-z0-9:_]/.test(name)), false)
  assert.equal(said(47).has('MC|AdvCdm') && !said(47).has('MC|Struct'), true)
  assert.equal(said(340).has('MC|AdvCmd') && said(340).has('MC|Struct'), true)
})

test('a game says who it is before it is in the world as soon as it can', () => {
  const states = packets => [...new Set(packets.map(c => c.state))]
  assert.deepEqual(states(channelPackets(loadVersion(763))), ['play'])
  assert.deepEqual(states(channelPackets(loadVersion(764))), ['configuration', 'play'])
  assert.deepEqual(states(clickPackets(loadVersion(770))), [])
  assert.deepEqual(states(clickPackets(loadVersion(771))), ['configuration', 'play'])
  // The number, the name, and one byte after its length: nothing.
  assert.equal(clickPackets(loadVersion(771))[0].payload.subarray(-2).toString('hex'), '0100')
})
