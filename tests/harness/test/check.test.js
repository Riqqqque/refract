import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { repoRoot } from '../lib/paths.js'
import { takeTurn } from '../lib/queue.js'
import { graph, needs } from '../lib/reach.js'
import { bash, calxRelease, hasPassed, passedBefore, sumOf, tidy, unchanged, writeWhole } from '../lib/shared.js'

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'refract-check-'))

test('a check hangs on all it uses, and on nothing else', () => {
  const users = graph({
    'engine/calx.toml': null,
    'tools/xlate/calx.toml': null,
    'engine/wire.calx': '',
    'engine/other.calx': '',
    'engine/gen/looks.bin': null,
    'engine/pipeline.calx': 'import wire\nconst A: [u8; 3] = embed("gen/looks.bin")\n',
    'tools/xlate/xlate.calx': 'import refract.pipeline\n',
    'tests/harness/lib/versions.js': '',
    'tests/harness/bin/tags.js': "import '../lib/versions.js'\n",
    'tests/harness/test/text.test.js': "read('engine/pipeline.calx')\n"
  })
  assert.deepEqual([...needs('engine/pipeline.calx', users)].sort(), ['engine/gen/looks.bin', 'engine/pipeline.calx', 'engine/wire.calx'])
  // A sweep runs the translator, so it hangs on the whole engine. A test that reads a file's text hangs on that text.
  assert.deepEqual([...needs('tests/harness/bin/tags.js', users)].sort(), ['engine/gen/looks.bin', 'engine/pipeline.calx', 'engine/wire.calx', 'tests/harness/bin/tags.js', 'tests/harness/lib/versions.js', 'tools/xlate/xlate.calx'])
  assert.deepEqual([...needs('tests/harness/test/text.test.js', users)].sort(), ['engine/pipeline.calx', 'tests/harness/test/text.test.js'])
})

test('the sum changes with a content, a name and whatever else it is given, and not with the folder', () => {
  const [one, two, other] = [folder(), folder(), folder()]
  for (const dir of [one, two]) { fs.writeFileSync(path.join(dir, 'a'), '1'); fs.writeFileSync(path.join(dir, 'b'), '2') }
  fs.writeFileSync(path.join(other, 'a'), '1')
  fs.writeFileSync(path.join(other, 'b'), '3')
  const sum = sumOf(one, ['a', 'b'], ['x'])
  assert.equal(sumOf(two, ['b', 'a'], ['x']), sum)
  for (const unlike of [sumOf(other, ['a', 'b'], ['x']), sumOf(one, ['a', 'b'], ['y']), sumOf(one, ['a'], ['x']), sumOf(one, ['a', 'b', 'c'], ['x'])]) assert.notEqual(unlike, sum)
  // What somebody edits while the check runs must not count as passed.
  assert.equal(unchanged(one, ['a', 'b']), true)
  fs.writeFileSync(path.join(one, 'b'), '22')
  assert.deepEqual([unchanged(one, ['a', 'b']), unchanged(one, ['a'])], [false, true])
  for (const dir of [one, two, other]) fs.rmSync(dir, { recursive: true })
})

test('what has passed is remembered for two weeks, and only that is thrown away', () => {
  const before = process.env.REFRACT_SHARED
  const shared = process.env.REFRACT_SHARED = folder()
  try {
    const [old, fresh] = ['a'.repeat(64), 'b'.repeat(64)]
    assert.equal(passedBefore(old), null)
    for (const key of [old, fresh]) hasPassed(key, { name: key, tests: 3 })
    assert.equal(passedBefore(old).tests, 3)
    const at = path.join(shared, 'passed', 'aa')
    writeWhole(path.join(at, 'somebody-elses.txt'), 'x')
    const past = Date.now() / 1000 - 15 * 24 * 60 * 60
    for (const name of fs.readdirSync(at)) fs.utimesSync(path.join(at, name), past, past)
    // A Calcite and a compiler nobody uses any more go too, and not the folder with what Calx has compiled.
    const [gone, stays] = [[`calcite-${'a'.repeat(40)}`, 'calx-v0.1.0-nightly.202601010000'], [`calcite-${'b'.repeat(40)}`, 'calx-cache', 'calx-tests']]
    for (const name of [...gone, ...stays]) fs.mkdirSync(path.join(shared, name, 'bin'), { recursive: true })
    for (const name of [...gone, 'calx-cache', 'calx-tests']) fs.utimesSync(path.join(shared, name), past, past)
    tidy()
    assert.deepEqual([passedBefore(old), passedBefore(fresh).tests, fs.readdirSync(at)], [null, 3, ['somebody-elses.txt']])
    assert.deepEqual(fs.readdirSync(shared).filter(name => name.startsWith('cal')), stays)
    // Once a day is enough.
    fs.utimesSync(path.join(shared, 'passed', 'bb', `${fresh}.json`), past, past)
    tidy()
    assert.equal(passedBefore(fresh).tests, 3)
  } finally {
    if (before === undefined) delete process.env.REFRACT_SHARED; else process.env.REFRACT_SHARED = before
    fs.rmSync(shared, { recursive: true })
  }
})

test('a long job waits for its turn, and gives it back', async () => {
  const dir = folder()
  const [script, log] = ['queue.sh', 'log'].map(name => path.join(dir, name))
  fs.writeFileSync(script, 'echo "taken by $1" >> "$(dirname "$0")/log"\nshift\n"$@"\necho "given back" >> "$(dirname "$0")/log"\n')
  const before = process.env.REFRACT_QUEUE
  process.env.REFRACT_QUEUE = script
  try {
    const turn = await takeTurn('T9')
    assert.equal(fs.readFileSync(log, 'utf8'), 'taken by T9\n')
    turn.giveBack()
    for (let i = 0; i < 1000 && !fs.readFileSync(log, 'utf8').includes('back'); i++) await new Promise(resolve => setTimeout(resolve, 50))
    assert.equal(fs.readFileSync(log, 'utf8'), 'taken by T9\ngiven back\n')
    fs.writeFileSync(script, 'echo "no room yet" >&2; exit 75\n')
    await assert.rejects(takeTurn('T9'), /no room yet/)
    // Whoever doesn't need its turn any more leaves the line at once, whatever the queue is waiting for.
    fs.writeFileSync(script, 'sleep 45\n')
    const [leaving, since] = [new AbortController(), Date.now()]
    const waiting = takeTurn('T9', { signal: leaving.signal })
    setTimeout(() => leaving.abort(), 300)
    await assert.rejects(waiting, /left the line/)
    assert.ok(Date.now() - since < 40000)
  } finally {
    if (before === undefined) delete process.env.REFRACT_QUEUE; else process.env.REFRACT_QUEUE = before
    fs.rmSync(dir, { recursive: true })
  }
})

test('it uses the compiler ci uses', () => {
  assert.match(calxRelease(), /^v\d+\.\d+\.\d+-nightly\.\d{12}$/)
  assert.equal(spawnSync(bash(), ['-c', 'echo $((1 + 1))'], { encoding: 'utf8' }).stdout.trim(), '2')
  assert.ok(fs.existsSync(path.join(repoRoot(), '.github', 'scripts', 'install-calx.sh')))
})

test('the command says what it would run, the nearest first', () => {
  const said = spawnSync(process.execPath, [path.join(import.meta.dirname, '../bin/check.js'), '--list', '--again', '--files', 'engine/steps/s107_108/entry.calx'], { encoding: 'utf8' }).stdout.split('\n')
  const at = (line) => said.findIndex(l => l === `  ${line}`)
  assert.ok(at('calx fmt') > 0 && at('calx check --safe-only engine/refract.calx') > 0)
  assert.ok(at('calx test engine/steps/s107_108/entry.calx') < at('calx test engine/steps/s107_108/chain_test.calx'))
  assert.ok(at('tags.js 47') > 0 && at('sounds.js --check') > 0)
})
