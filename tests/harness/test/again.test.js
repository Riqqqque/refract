import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { asked, noting, remember, sameAnswers } from '../lib/again.js'
import { plainArgs, turnsOf } from '../lib/calls.js'

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'refract-again-'))
// Node stands in for the translator: its arguments are this program and a word. It answers with what is in `answers.txt`, which is what
// a change in the engine changes, and with what it was given.
const translator = `const fs = require('node:fs')
const given = fs.readFileSync(0, 'utf8')
fs.appendFileSync(process.env.COUNT, '1')
process.stdout.write(process.argv[2] + ' ' + given + ' ' + fs.readFileSync(process.env.ANSWERS, 'utf8'))
process.stderr.write('beside')`
const check = `import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
fs.readFileSync('tests/list.json')
const [xlate, program, how] = process.argv.slice(2)
const one = spawnSync(xlate, [program, 'one'], { input: 'a' })
if (!one.stdout.toString().startsWith('one a')) process.exit(1)
const two = spawn(xlate, [program, 'two'], { stdio: 'pipe' })
let said = ''
two.stdout.on('data', d => { said += d })
two.stdin.write('b')
two.stdin.end('c')
two.on('close', () => { if (!said.startsWith('two bc')) process.exitCode = 1 })
if (how === 'other') (await import('node:child_process')).execFileSync(xlate, ['-e', '0'])
`

test('a check whose answers are the same has passed, and any other answer or file makes it run', async () => {
  const [root, shared, beside] = [folder(), folder(), folder()]
  const before = { ...process.env }
  const [answers, count, list] = [path.join(beside, 'answers.txt'), path.join(beside, 'count.txt'), path.join(root, 'tests', 'list.json')]
  Object.assign(process.env, { REFRACT_SHARED: shared, ANSWERS: answers, COUNT: count })
  try {
    fs.mkdirSync(path.join(root, 'tests'))
    fs.writeFileSync(answers, 'first')
    fs.writeFileSync(list, '[]')
    fs.writeFileSync(path.join(root, 'xlate.cjs'), translator)
    fs.writeFileSync(path.join(root, 'check.mjs'), check)
    const xlate = process.execPath
    const run = (key, how = 'usual') => {
      const its = noting(xlate, process.env)
      const ran = spawnSync(process.execPath, ['check.mjs', xlate, 'xlate.cjs', how], { cwd: root, env: { ...its.env, REFRACT_READS_ROOT: root }, encoding: 'utf8' })
      assert.equal(ran.status, 0, ran.stderr)
      const kept = remember(key, root, its.folder)
      fs.rmSync(its.folder, { recursive: true })
      return kept
    }
    const again = async (key) => { fs.writeFileSync(count, ''); const cwd = process.cwd(); process.chdir(root); try { return [await sameAnswers(key, root, xlate), fs.readFileSync(count, 'utf8').length] } finally { process.chdir(cwd) } }
    const [key, other] = ['a'.repeat(64), 'b'.repeat(64)]
    assert.deepEqual(await again(key), [false, 0])
    assert.equal(run(key), true)
    assert.deepEqual(await again(key), [true, 2])
    // Another answer of the translator.
    fs.writeFileSync(answers, 'second')
    assert.equal((await again(key))[0], false)
    // It ran and passed with that, so now both ways are known to be right, and a question is asked once for the two.
    assert.equal(run(key), true)
    assert.equal(asked(key, root).length, 2)
    assert.deepEqual(await again(key), [true, 2])
    fs.writeFileSync(answers, 'first')
    const [same, times] = await again(key)
    assert.equal(same, true)
    assert.ok(times <= 2, `${times} questions`)
    // Another file, or a file that is gone.
    fs.writeFileSync(list, '[1]')
    assert.deepEqual(await again(key), [false, 0])
    fs.rmSync(list)
    assert.deepEqual(await again(key), [false, 0])
    fs.writeFileSync(list, '[]')
    assert.equal((await again(key))[0], true)
    // One that starts the translator in a way that isn't written down is never taken for passed.
    assert.equal(run(other, 'other'), false)
    assert.deepEqual(await again(other), [false, 0])
  } finally {
    for (const name of ['REFRACT_SHARED', 'ANSWERS', 'COUNT']) if (before[name] === undefined) delete process.env[name]; else process.env[name] = before[name]
    for (const dir of [root, shared, beside]) fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('of what --times writes only the turns count, as the time is another every time', () => {
  assert.equal(turnsOf('12 3\n14 5\n'), turnsOf('99 3\n1 5\n'))
  assert.notEqual(turnsOf('12 3\n'), turnsOf('12 4\n'))
  assert.deepEqual(plainArgs(['--times', 'C:/a', 'x']), { args: ['--times', '<file>', 'x'], times: 'C:/a' })
  assert.deepEqual(plainArgs(['x']), { args: ['x'], times: null })
})
