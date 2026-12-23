import assert from 'node:assert/strict'
import test from 'node:test'
import { playedBy } from './nightly-due.mjs'

const now = Date.parse('2026-12-24T03:47:00Z')
const run = (id, sha, at, conclusion = 'success') => ({ id, head_sha: sha, created_at: at, conclusion })
const by = (...runs) => playedBy(runs, { id: 100, sha: 'new', now })?.id ?? null

test('a night the first time of the clock was dropped for is played', () => {
  assert.equal(by(), null)
  assert.equal(by(run(1, 'old', '2026-12-23T03:47:00Z')), null)
  // Somebody stopped it.
  assert.equal(by(run(1, 'new', '2026-12-24T01:23:00Z', 'cancelled')), null)
})

test('a night that is played, or being played, is not played twice', () => {
  // `main` may have gone on in between.
  assert.equal(by(run(1, 'old', '2026-12-24T01:23:00Z', null)), 1)
  // A red one is somebody's to look at, and the same again says nothing new.
  assert.equal(by(run(1, 'new', '2026-12-22T01:23:00Z', 'failure')), 1)
})

test('of two that begin in the same moment one plays', () => {
  const both = [run(101, 'new', '2026-12-24T03:47:00Z', null), run(100, 'new', '2026-12-24T03:47:00Z', null)]
  assert.equal(playedBy(both, { id: 100, sha: 'new', now }), null)
  assert.equal(playedBy(both, { id: 101, sha: 'new', now })?.id, 100)
})
