import assert from 'node:assert/strict'
import test from 'node:test'
import { Known } from '../lib/strict-state.js'
import { registry } from '../lib/semantics.js'
import { menuNames } from '../lib/survival/menu.js'
import { loadVersion } from '../lib/versions.js'

const known = protocol => {
  const k = new Known(loadVersion(protocol))
  k.faults('login', { entityId: 1 })
  return k
}
const typeOf = (protocol, name) => [...registry('entity_type', protocol)].find(e => e[1] === name)[0]
const fine = (k, name, p) => assert.deepEqual(k.faults(name, p), [])
const wrong = (k, name, p, said) => { const faults = k.faults(name, p); assert.equal(faults.length, 1, name); assert.match(faults[0], said) }

test('a brewing stand has two numbers up to 26.2 and four since', () => {
  for (const [protocol, most] of [[477, 2], [776, 2], [777, 4]]) {
    const k = known(protocol)
    fine(k, 'open_window', { windowId: 3, inventoryType: menuNames(protocol).indexOf('brewing_stand') })
    for (let i = 0; i < 4; i++) (i < most ? fine : wrong)(k, 'craft_progress_bar', { windowId: 3, property: i, value: 1 }, /number \d of a window with 2 \(brewing_stand\)/)
    // The client looks at no number for a window it hasn't open.
    fine(k, 'craft_progress_bar', { windowId: 4, property: 9, value: 1 })
    fine(k, 'close_window', { windowId: 3 })
    fine(k, 'craft_progress_bar', { windowId: 3, property: 9, value: 1 })
  }
})

test('a smithing table has a number since 1.21.2, and a jukebox since it has a window', () => {
  for (const [protocol, kind, most] of [[766, 'smithing', 0], [767, 'smithing', 0], [768, 'smithing', 1], [778, 'jukebox', 1]]) {
    const k = known(protocol)
    fine(k, 'open_window', { windowId: 3, inventoryType: menuNames(protocol).indexOf(kind) })
    for (const i of [0, 1]) (i < most ? fine : wrong)(k, 'craft_progress_bar', { windowId: 3, property: i, value: 1 }, /number \d of a window with/)
  }
})

test('a window takes no more stacks than it has places', () => {
  const k = known(766)
  fine(k, 'open_window', { windowId: 3, inventoryType: 2 })
  fine(k, 'window_items', { windowId: 3, items: Array(63).fill({}) })
  wrong(k, 'window_items', { windowId: 3, items: Array(64).fill({}) }, /64 stacks for a window with 63/)
  fine(k, 'set_slot', { windowId: 3, slot: 62 })
  wrong(k, 'set_slot', { windowId: 3, slot: 63 }, /place 63/)
  fine(k, 'set_slot', { windowId: 0, slot: 45 })
  wrong(known(47), 'set_slot', { windowId: 0, slot: 45 }, /place 45 of a window with 45/)
})

test('an entity keeps a value of its own kind in each place', () => {
  for (const protocol of [47, 404, 762, 776]) {
    const k = known(protocol)
    const kinds = protocol >= 762 ? ['byte', 'float'] : [0, protocol === 47 ? 3 : 2]
    fine(k, 'entity_metadata', { entityId: 1, metadata: [{ key: 0, type: kinds[0], value: 0 }] })
    wrong(k, 'entity_metadata', { entityId: 1, metadata: [{ key: 0, type: kinds[1], value: 0 }] }, /value 0 of entity 1, a player/)
    wrong(k, 'entity_metadata', { entityId: 1, metadata: [{ key: 90, type: kinds[0], value: 0 }] }, /has none after/)
    fine(k, 'entity_metadata', { entityId: 7, metadata: [{ key: 90, type: kinds[0], value: 0 }] })
  }
})

test('a potion and a dropped item have their stack at either of two places on 1.9 to 1.9.4', () => {
  for (const [protocol, places] of [[107, [5, 6]], [110, [5, 6]], [210, [6]]]) {
    const k = known(protocol)
    fine(k, 'spawn_entity', { entityId: 5, type: 73 })
    fine(k, 'spawn_entity', { entityId: 6, type: 2 })
    for (const entityId of [5, 6]) {
      for (const key of places) {
        fine(k, 'entity_metadata', { entityId, metadata: [{ key, type: 5, value: {} }] })
        wrong(k, 'entity_metadata', { entityId, metadata: [{ key, type: 0, value: 0 }] }, /is its item/)
      }
      wrong(k, 'entity_metadata', { entityId, metadata: [{ key: 7, type: 5, value: {} }] }, /has none after/)
    }
  }
})

test('only what is alive swings, picks up and has attributes', () => {
  const k = known(766)
  fine(k, 'spawn_entity', { entityId: 5, type: typeOf(766, 'item_display') })
  fine(k, 'spawn_entity', { entityId: 6, type: typeOf(766, 'zombie') })
  for (const [name, p] of [['animation', { animation: 0 }], ['entity_update_attributes', { properties: [] }]]) {
    wrong(k, name, { entityId: 5, ...p }, /a item_display, which isn't alive/)
    for (const id of [1, 6, 99]) fine(k, name, { entityId: id, ...p })
  }
  wrong(k, 'collect', { collectedEntityId: 6, collectorEntityId: 5 }, /picked up/)
  wrong(k, 'animation', { entityId: 6, animation: 2 }, /out of bed/)
  // Gone with the world it was in.
  fine(k, 'respawn', {})
  fine(k, 'animation', { entityId: 5, animation: 0 })
})

test('teams, objectives, bars and waypoints change only while they are there', () => {
  for (const [protocol, mode] of [[404, ['add', 'remove', 'change', 'join', 'leave'].map((_, i) => i)], [776, ['add', 'remove', 'change', 'join', 'leave']]]) {
    const k = known(protocol)
    fine(k, 'teams', { team: 'a', mode: mode[0], players: ['Ann'] })
    fine(k, 'teams', { team: 'b', mode: mode[0], players: [] })
    fine(k, 'teams', { team: 'b', mode: mode[3], players: ['Ann'] })
    wrong(k, 'teams', { team: 'a', mode: mode[4], players: ['Ann'] }, /Ann leaves the team a and isn't on it/)
    fine(k, 'teams', { team: 'b', mode: mode[4], players: ['Ann'] })
    fine(k, 'teams', { team: 'b', mode: mode[1] })
    wrong(k, 'teams', { team: 'b', mode: mode[2] }, /the team b isn't there/)
    fine(k, 'scoreboard_objective', { name: 'o', action: 0 })
    wrong(k, 'scoreboard_objective', { name: 'o', action: 0 }, /a second time/)
    fine(k, 'scoreboard_objective', { name: 'o', action: 1 })
    wrong(k, 'scoreboard_objective', { name: 'o', action: 2 }, /isn't there/)
    fine(k, 'boss_bar', { entityUUID: 'u', action: 0 })
    fine(k, 'boss_bar', { entityUUID: 'u', action: 2 })
    fine(k, 'boss_bar', { entityUUID: 'u', action: 1 })
    wrong(k, 'boss_bar', { entityUUID: 'u', action: 2 }, /boss bar/)
  }
  const k = known(776)
  fine(k, 'tracked_waypoint', { operation: 'track', waypoint: { uuid: 'w' } })
  fine(k, 'tracked_waypoint', { operation: 'update', waypoint: { uuid: 'w' } })
  fine(k, 'tracked_waypoint', { operation: 'untrack', waypoint: { uuid: 'w' } })
  wrong(k, 'tracked_waypoint', { operation: 'update', waypoint: { uuid: 'w' } }, /waypoint/)
})
