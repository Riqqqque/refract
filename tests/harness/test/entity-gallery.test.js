import test from 'node:test'
import assert from 'node:assert/strict'
import { LEFT_OUT, pictures, placing, wanted } from '../lib/real-client/entities.js'
import { entityTypes, NEWEST } from '../lib/entity-table.js'

const at = ([x, y, z]) => `${x} ${y - 60} ${z}`
const ASIDE = Math.tan(35 * Math.PI / 180) * 16 / 9

test('every entity of the newest game is in one picture of the gallery, or left out for a reason', () => {
  const shown = wanted(['all']).flatMap(g => g.entities).map(e => e.type)
  assert.equal(new Set(shown).size, shown.length)
  assert.deepEqual([...shown, ...Object.keys(LEFT_OUT)].sort(), entityTypes(NEWEST).sort())
})

test('nobody of a picture stands in another or beside the picture', () => {
  for (const { name, entities, from } of wanted(['all', 'babies']).flatMap(pictures)) {
    entities.forEach((e, i) => {
      assert.ok(Math.abs(e.x - 0.5) + e.width / 2 <= ASIDE * from + 0.3, `${name}: ${e.type} is out of the picture`)
      const next = entities[i + 1]
      if (next) assert.ok(next.x - e.x >= (e.width + next.width) / 2, `${name}: ${e.type} and ${next.type} touch`)
    })
  }
})

test('a scene can ask for an entity with data, and not for one that is not there', () => {
  const [picture] = wanted(['salmon{type:"small"}', 'minecraft:camel']).flatMap(pictures)
  assert.deepEqual(picture.entities.map(e => e.type), ['salmon', 'camel'])
  assert.match(placing(picture.entities[0], at).at(-1), /^summon minecraft:salmon -?[\d.]+ -60 0\.5 \{.*NoAI:1b.*type:"small"\}$/)
  assert.throws(() => wanted(['unicorn']), /no entity unicorn/)
})

test('what hangs on a wall has one behind it', () => {
  const [picture] = wanted(['painting']).flatMap(pictures)
  const [wall, painting] = placing(picture.entities[0], at)
  assert.match(wall, /^setblock 0 -59 -1 /)
  assert.match(painting, /^summon minecraft:painting 0\.5 -59 0\.5 /)
})
