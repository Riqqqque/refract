import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { choose, entriesOf, read, rulesFrom, table } from './sounds.js'

const recording = (hash, kb) => ({ hash: hash.repeat(20), size: kb * 1024 })
const newest = {
  files: new Map([['stone1', recording('01', 5)], ['tuff1', recording('02', 5)], ['tuff2', recording('03', 5)], ['song', recording('04', 6000)], ['horn', recording('05', 40)]]),
  sounds: {
    'block.stone.step': { sounds: ['stone1'], subtitle: 'subtitles.block.generic.footsteps' },
    'block.tuff.step': { sounds: [{ name: 'minecraft:tuff1', volume: 0.5 }, 'tuff2'], subtitle: 'subtitles.block.generic.footsteps' },
    'music.new': { sounds: [{ name: 'song', stream: true }] },
    'item.horn': { sounds: [{ name: 'horn', weight: 3 }] },
    'entity.parrot.imitate.tuff': { sounds: [{ name: 'block.tuff.step', type: 'event', pitch: 1.8 }] }
  }
}

test('the first rule that fits says what a sound is worth', () => {
  const worthOf = rulesFrom('# a comment\n10 0.6 block.*.step\n1 0 block.tuff.* item.horn # rare\n')
  assert.deepEqual([worthOf('block.tuff.step').worth, worthOf('block.tuff.hit').worth, worthOf('item.horn').again, worthOf('music.new').worth], [10, 1, 0, 0])
  assert.equal(worthOf('blocks.tuff.step').worth, 0)
  assert.throws(() => rulesFrom('much 1 block.*'))
})

test('a sound that plays another has its recordings, as loud and as high as both say', () => {
  assert.deepEqual(entriesOf(newest, 'entity.parrot.imitate.tuff').map(e => [e.file, e.volume, e.pitch]), [['tuff1', 0.5, 1.8], ['tuff2', 1, 1.8]])
})

test('a recording comes along for what it is worth, a second one for less, and none the game has', () => {
  const lacked = ['block.tuff.step', 'music.new', 'item.horn']
  const worthOf = rulesFrom('10 0.5 block.*\n1000000 0 music.*\n1 0 item.*')
  // The song doesn't fit, and the horn isn't worth its 40 KB.
  assert.deepEqual([...choose(newest, new Map(), lacked, worthOf)], ['tuff1', 'tuff2'])
  assert.deepEqual([...choose(newest, new Map(), lacked, rulesFrom('10 0.2 block.*'))], ['tuff1'])
  assert.deepEqual([...choose(newest, new Map([[newest.files.get('tuff1').hash, 'old/tuff']]), lacked, worthOf)], ['tuff2'])
})

test('the table reads back', () => {
  const own = new Map([[newest.files.get('stone1').hash, 'older/stone']])
  const sounds = ['block.tuff.step', 'item.horn']
  const [pack] = read(table({ newest, packs: [{ protocols: [340, 393], own, there: new Set(['tuff1', 'horn']), sounds }, { protocols: [47], own, there: new Set(), sounds: [] }] }))
  assert.deepEqual([pack.protocols, pack.sounds, pack.files.map(f => f.file), pack.bytes], [[340, 393], sounds, ['horn', 'tuff1'], 45 * 1024])
})

test('no client has more to download than was said, and nobody takes the recordings along', () => {
  const packs = read()
  assert.ok(packs.length > 25)
  for (const { protocols, bytes, sounds } of packs) assert.ok(bytes < 5.1e6 && sounds.length > 20, `${protocols}: ${bytes}`)
  assert.equal(fs.readFileSync(new URL('../../engine/gen/sounds.bin', import.meta.url)).indexOf('OggS'), -1)
})
