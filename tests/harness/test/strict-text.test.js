import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { CASES, oldForm, tag } from '../lib/text-cases.js'
import { faults, plain, textFaults } from '../lib/strict-text.js'
import { missing } from '../lib/text-places.js'

const refused = JSON.parse(fs.readFileSync(new URL('../../../tools/texts/refused.json', import.meta.url)))
const ASKED = [765, 766, 767, 768, 769, 770, 771, 772, 773, 774, 775, 776, 777, 778, 779]

for (const protocol of ASKED) {
  test(`the strict reader refuses what the game of protocol ${protocol} refuses`, () => {
    for (const [name, text] of CASES) {
      const found = faults(plain(tag(protocol < 770 ? oldForm(text) : text)), protocol)
      assert.equal(found.length > 0, Boolean(refused[name]?.includes(protocol)), `${name}: ${found.join('; ') || 'nothing wrong found'}`)
    }
  })
}

test('the sweep knows every packet of the newest version that can hold a text', () => {
  assert.deepEqual(missing(), [])
})

test('a long among the arguments of a text is a number', () => {
  const text = { type: 'compound', value: { translate: { type: 'string', value: 'commands.time.query' }, with: { type: 'list', value: { type: 'long', value: [[0, 52]] } } } }
  assert.deepEqual(plain(text), { translate: 'commands.time.query', with: [52] })
  assert.deepEqual(faults(plain(text), 765), [])
})

test('how darkness dims the light is no text', () => {
  const factorCodec = { type: 'compound', value: { padding_duration: { type: 'int', value: 22 }, factor_start: { type: 'float', value: 0 } } }
  assert.deepEqual(textFaults(765, 'play', 'entity_effect', { entityId: 1, effectId: 32, factorCodec }), [])
})
