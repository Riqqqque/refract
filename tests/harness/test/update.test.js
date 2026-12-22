import assert from 'node:assert/strict'
import test from 'node:test'
import { packsAfterUpdate } from '../lib/textures.js'

const before = new Map([['same', 1], ['old', 1]])

test('an update keeps the packs that are still right, makes the rest and deletes the old ones', () => {
  assert.deepEqual(packsAfterUpdate(before, new Map([['same', 1], ['new', 2]]), ['same', 'new']), { before: 2, kept: 1, made: 1, gone: 1, problems: [] })
})

test('packs that are made again, missing or left behind are told', () => {
  const { problems } = packsAfterUpdate(before, new Map([['same', 2], ['old', 1]]), ['same', 'new'])
  assert.deepEqual(problems.map(p => p.replace(/^\d+ /, '')), ['packs that were there were made again: same', 'packs aren\'t there after the update: new', 'packs of the older version are still there: old'])
})

test('packs the older version was not done with may be made again', () => {
  assert.deepEqual(packsAfterUpdate(new Map([['same', 1]]), new Map([['same', 2]]), ['same'], false), { before: 1, kept: 0, made: 1, gone: 0, problems: [] })
})
