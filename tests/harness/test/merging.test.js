import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { newestFirst, withTable, withTableOf } from '../lib/compatibility-page.js'
import { settle } from '../lib/merging.js'
import { repoRoot } from '../lib/paths.js'

test('keeps both of two additions in the same place, those of main first', () => {
  const list = (...facts) => `[\n${facts.map(f => `  {"what": "${f}"}`).join(',\n')}\n]\n`
  const merged = settle('docs/a.json', list('rain falls'), list('rain falls', 'thunder follows lightning'), list('rain falls', 'boats float upwards'))
  assert.equal(merged.text, list('rain falls', 'boats float upwards', 'thunder follows lightning'))
  assert.deepEqual([merged.settled.length, merged.left], [1, 0])
  // One changed a line, and the other wrote one beside it.
  assert.equal(settle('a.md', 'one\ntwo\n', 'one\nfirst two\n', 'one\ntwo\nanother\n').text, 'one\nfirst two\nanother\n')
})

test('puts two names into the same long line of code', () => {
  const line = (...names) => `let all = Routes { ${names.map(n => `${n}: my_${n}`).join(', ')} }\n`
  const { text, left } = settle('a.calx', line('sounds', 'mounts', 'early'), line('sounds', 'mounts', 'moods', 'early'), line('sounds', 'hands', 'mounts', 'early'))
  assert.deepEqual([text, left], [line('sounds', 'hands', 'mounts', 'moods', 'early'), 0])
  assert.equal(settle('a.calx', line('sounds', 'early'), line('sounds', 'moods', 'early'), line('sounds', 'hands', 'early')).text, line('sounds', 'hands', 'moods', 'early'))
})

test('leaves to a person what could be wrong', () => {
  const open = (...given) => { const { text, settled, left } = settle(...given); assert.deepEqual([settled, left], [[], 1]); assert.match(text, /^<<<<<<< ours$/m) }
  // The same thing twice, as when the branch has an earlier state of what is in main by now.
  open('a.md', 'one\n', 'one\n| `signs` | Writes on a sign and reads it. |\n', 'one\n| `signs` | Writes on a sign, reads it and dyes it. |\n')
  open('a.calx', 'f(one)\n', 'f(one, moods)\n', 'f(one, other, moods)\n')
  // Two pieces of code in one place, and two ways to say it.
  open('a.js', 'one()\n', 'one()\ntwo()\n', 'one()\nthree()\n')
  open('a.md', 'It takes a minute.\n', 'It takes two minutes.\n', 'It takes an hour.\n')
  open('a.json', '{\n  "a": 1\n}\n', '{\n  "a": 2\n}\n', '{\n  "a": 3\n}\n')
})

test('takes the table of a page from main, and the facts by their versions', () => {
  const page = (table, said) => `${withTable(fs.readFileSync(path.join(repoRoot(), 'README.md'), 'utf8').replaceAll('\r\n', '\n'), table)}${said}`
  assert.equal(withTableOf(page('| ours |', 'my words'), page('| theirs |', '')), page('| theirs |', 'my words'))
  const facts = (...versions) => `[\n${versions.map(v => `  {"up_to": "${v}"}`).join(',\n')}\n]\n`
  assert.equal(newestFirst(facts('1.21.1', '1.8.9', '1.16.5')), facts('1.21.1', '1.16.5', '1.8.9'))
  const now = fs.readFileSync(path.join(repoRoot(), 'docs/what-differs.json'), 'utf8').replaceAll('\r\n', '\n')
  assert.equal(newestFirst(now), now)
})
