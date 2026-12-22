import test from 'node:test'
import assert from 'node:assert/strict'
import { givenTwice } from '../lib/entity-ids.js'
import { serializePacket } from '../lib/protocol.js'
import { loadVersion } from '../lib/versions.js'

test('an entity that takes the place of another one is seen, and one that comes after another is gone is not', () => {
  for (const p of [47, 755, 779]) {
    const version = loadVersion(p)
    const ask = givenTwice(version)
    const uuid = p === 47 ? {} : { objectUUID: '00000000-0000-0000-0000-000000000001' }
    const speed = { x: 1, y: 0, z: 0 }
    const spawn = id => ask(serializePacket(version, 'play', 'toClient', 'spawn_entity', { entityId: id, ...uuid, type: 2, x: 0, y: 0, z: 0, velocity: speed, velocityX: 0, velocityY: 0, velocityZ: 0, pitch: 0, yaw: 0, headPitch: 0, objectData: p === 47 ? { intField: 1, velocityX: 0, velocityY: 0, velocityZ: 0 } : 0 }))
    const gone = id => ask(serializePacket(version, 'play', 'toClient', p === 755 ? 'destroy_entity' : 'entity_destroy', p === 755 ? { entityId: id } : { entityIds: [id] }))
    assert.deepEqual([spawn(5), spawn(-6), spawn(5), gone(5), spawn(5), gone(-6), spawn(-6)], [null, null, 5, null, null, null, null], String(p))
  }
})
