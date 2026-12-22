import assert from 'node:assert/strict'
import test from 'node:test'
import { unread } from './tidy-caches.mjs'

let id = 0
const cache = (ref, key, minute) => ({ id: ++id, ref, key, size_in_bytes: 1, created_at: `2026-12-22T10:${minute}:00.5Z` })
const [main, pull] = ['refs/heads/main', 'refs/pull/7/merge']

test('of Calx\'s builds only the two newest of each system and kind on main stay', () => {
  const linux = ['10', '30', '20'].map(m => cache(main, `calx-build-Linux-tests_1_2-v1-${m}`, m))
  const others = ['Windows-tests_1_2', 'Linux-tests_2_2', 'Linux-xlate'].map(kind => cache(main, `calx-build-${kind}-v1-a`, '05'))
  const before = cache(main, 'calx-build-Linux-v1-a', '58')
  const branch = cache(pull, 'calx-build-Linux-tests_1_2-v1-new', '59')
  assert.deepEqual(unread([...linux, ...others, before, branch]), [linux[0], before, branch])
})

test('of the finished files each branch keeps the two newest of each kind', () => {
  const files = ref => ['10', '30', '20'].map(m => cache(ref, `built-plugin-ubuntu24-${m}${ref.length}`, m))
  const [ours, theirs] = [files(main), files(pull)]
  const xlate = cache(pull, 'built-xlate-ubuntu24-a', '05')
  assert.deepEqual(unread([...ours, ...theirs, xlate]), [ours[0], theirs[0]])
  // Main has this one too.
  assert.deepEqual(unread([ours[1], cache(pull, ours[1].key, '40')]).map(c => c.ref), [pull])
})

test('a branch\'s copy goes only when main has the same', () => {
  const same = [cache(main, 'calcite-linux-x64-a', '10'), cache(pull, 'calcite-linux-x64-a', '20')]
  const other = [cache(pull, 'calcite-linux-x64-b', '20'), cache(main, 'calx-Linux-v1', '01'), cache(main, 'node-cache-Linux', '01')]
  assert.deepEqual(unread([...other, ...same]), [same[1]])
  assert.deepEqual(unread([]), [])
})
