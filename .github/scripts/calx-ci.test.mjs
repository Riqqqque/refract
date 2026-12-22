import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// What calx-ci.sh makes of the answers a stand-in for calx gives, one for each time the file is started.
const play = (...answers) => run(['test'], undefined, answers)

function run(mode, only, answers) {
  const root = mkdtempSync(join(tmpdir(), 'calx-ci-'))
  const write = (name, text) => { writeFileSync(join(root, name), text); chmodSync(join(root, name), 0o755) }
  try {
    for (const folder of ['bin', 'engine', 'plugin']) mkdirSync(join(root, folder))
    copyFileSync(fileURLToPath(new URL('calx-ci.sh', import.meta.url)), join(root, 'calx-ci.sh'))
    write('plugin/get-sdk.sh', 'exit 0\n')
    write('engine/a.calx', '@test\nfn a() {\n}\n')
    write('engine/b.calx', 'fn b() {\n}\n')
    write('there', '')
    answers.forEach((said, i) => write(`answer${i + 1}`, `${said}\n`))
    write('bin/calx', `#!/usr/bin/env bash
echo "$*" >> asked
[ "$1" = test ] || exit 0
echo >> started
answer="answer$(grep -c '' started)"
cat "$answer"
! grep -q '^FAIL' "$answer"
`)
    const git = (...args) => assert.equal(spawnSync('git', args, { cwd: root }).status, 0)
    git('init', '-q')
    git('add', 'engine', 'plugin')
    const env = { ...process.env, PATH: join(root, 'bin') + delimiter + process.env.PATH, GITHUB_STEP_SUMMARY: '' }
    if (only === undefined) delete env.ONLY
    else env.ONLY = only
    const { status, stdout } = spawnSync('bash', ['calx-ci.sh', ...mode], { cwd: root, env, encoding: 'utf8' })
    const lines = name => existsSync(join(root, name)) ? readFileSync(join(root, name), 'utf8').split('\n').slice(0, -1) : []
    return { green: status === 0, said: stdout, starts: lines('started').length, asked: lines('asked').filter(l => l !== '--version').sort() }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const running = program => `running ${program}`
const lost = `${running('gone')}\nFAIL  a: it couldn't start\nFAIL  b: it couldn't start\n0 passed, 2 failed`
const passed = `${running('there')}\nok    a\nok    b\n2 passed, 0 failed`

test('a file whose program was gone before any of its tests started is started once more, and the log says so', () => {
  const { green, said, starts } = play(lost, passed)
  assert.deepEqual([green, starts], [true, 2], said)
  assert.match(said, /::warning file=engine\/a\.calx::None of the tests .* started once more/)
  assert.match(said, /2 tests passed, 0 failed, in 1 files .* 1 started twice/)
})

test('the second time counts, whatever it says', () => {
  for (const second of [lost, `${running('there')}\nFAIL  a: 1 is not 2\nok    b\n1 passed, 1 failed`]) {
    const { green, said, starts } = play(lost, second, passed)
    assert.deepEqual([green, starts], [false, 2], said)
  }
})

test('a file is never started again when one of its tests had started or its program is still there', () => {
  for (const first of [
    `${running('there')}\nFAIL  a: 1 is not 2\nok    b\n1 passed, 1 failed`,
    `${running('gone')}\nFAIL  a: 1 is not 2\nFAIL  b: it couldn't start\n0 passed, 2 failed`,
    `${running('gone')}\nok    a\nFAIL  b: it couldn't start\n1 passed, 1 failed`,
    lost.replace('gone', 'there'),
    lost.replace(running('gone'), ''),
    'FAIL  engine/a.calx does not compile',
  ]) {
    const { green, said, starts } = play(first, passed)
    assert.deepEqual([green, starts], [false, 1], said)
  }
})

test('a file that passes is started once', () => {
  const { green, said, starts } = play(passed)
  assert.deepEqual([green, starts], [true, 1], said)
  assert.doesNotMatch(said, /::warning/)
})

test('with ONLY it looks at the files it names and no others', () => {
  const all = ['check engine/a.calx', 'check engine/b.calx']
  assert.deepEqual(run(['check'], undefined, []).asked, all)
  assert.deepEqual(run(['check'], 'all', []).asked, all)
  assert.deepEqual(run(['check'], 'engine/b.calx', []).asked, [all[1]])
  assert.deepEqual(run(['fmt'], 'engine/b.calx', []).asked, ['fmt --check engine/b.calx'])
  assert.deepEqual(run(['test'], 'engine/a.calx', [passed]).asked, ['test --verbose engine/a.calx'])
})

test('with ONLY each part has its own files, and one without any is green', () => {
  const parts = ['1/2', '2/2'].map(part => run(['test', part], 'engine/a.calx', [passed]))
  assert.deepEqual(parts.map(p => p.green), [true, true])
  assert.deepEqual(parts.map(p => p.starts).sort(), [0, 1])
  assert.match(parts.find(p => !p.starts).said, /none of the 1 files belongs to part/)
})

test('a list that is empty, or has a file that isn\'t there or has no tests, is red', () => {
  for (const [mode, only] of [['check', ''], ['check', 'engine/a.calx engine/gone.calx'], ['fmt', ' '], ['test', ''], ['test', 'engine/a.calx engine/b.calx']]) {
    const { green, said, asked } = run([mode], only, [passed])
    assert.deepEqual([green, asked], [false, []], said)
  }
})
