import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const script = path.join(import.meta.dirname, 'built-key.sh').replaceAll('\\', '/')

test('something built has another name as soon as one of its sources is another, and the same one otherwise', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'built-key-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8' })
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), text)
  }
  const commit = (file, text) => { write(file, text); git('add', '-A'); git('commit', '-qm', file) }
  const run = (what, by, calx = 'v1') => spawnSync('bash', [script, what, by, '.'], { cwd: root, encoding: 'utf8', env: { ...process.env, CALX_RELEASE: calx } })
  const names = (by = 'a', calx) => ['plugin', 'xlate'].map(what => {
    const { stdout, stderr, status } = run(what, by, calx)
    assert.equal(status, 0, stderr)
    assert.match(stdout.trim(), new RegExp(`^built-${what}-.+-[0-9a-f]{32}$`))
    return stdout.trim()
  })
  git('init', '-q')
  for (const file of ['engine/a.calx', 'engine/gen/b.bin', 'plugin/p.calx', 'tools/xlate/x.calx', 'LICENSE', 'docs/d.md']) write(file, file)
  commit('NOTICE', 'n')
  const first = names()

  const other = (now, before = first) => now.map((name, i) => name !== before[i])
  assert.deepEqual(other(names('b')), [true, true])
  assert.deepEqual(other(names('a', 'v2')), [true, true])
  commit('docs/d.md', 'more')
  assert.deepEqual(names(), first)
  for (const [file, changes] of [['engine/gen/b.bin', [true, true]], ['engine/new.calx', [true, true]], ['plugin/p.calx', [true, false]], ['tools/xlate/x.calx', [false, true]]]) {
    const before = names()
    commit(file, 'another')
    assert.deepEqual(other(names(), before), changes, file)
  }
  // The same sources again, in another commit.
  git('revert', '--no-edit', 'HEAD~3..HEAD')
  commit('engine/gen/b.bin', 'engine/gen/b.bin')
  assert.deepEqual(names(), first)

  write('engine/a.calx', 'not committed')
  assert.match(run('xlate', 'a').stderr, /aren't committed/)
  git('checkout', '-q', '.')
  git('rm', '-rq', 'tools')
  git('commit', '-qm', 'gone')
  assert.match(run('xlate', 'a').stderr, /no tools\/xlate/)
  assert.notEqual(run('other', 'a').status, 0)
})
