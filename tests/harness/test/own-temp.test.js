import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { leftovers } from '../lib/own-temp.js'
import { limitedLog, startProcess } from '../lib/proc.js'

const folder = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-temp-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
const lib = (name) => pathToFileURL(path.join(import.meta.dirname, '../lib', name)).href
/** Runs a program that has a temporary folder of its own in `temp`. */
const program = (temp, script) => {
  const { REFRACT_TEMP: _, ...env } = process.env
  return spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', env: { ...env, TMPDIR: temp, TEMP: temp, TMP: temp } })
}
/** The number of a process that has ended. */
const ended = () => spawnSync(process.execPath, ['-e', '']).pid
const makeOld = (...files) => { for (const file of files) fs.utimesSync(file, Date.now() / 1000 - 7200, Date.now() / 1000 - 7200) }

test('what a program puts in its temporary folder goes when it ends, and so does what the programs it starts put there', t => {
  const temp = folder(t)
  const child = "require('fs').writeFileSync(require('path').join(require('os').tmpdir(), 'of-the-child'), 'x')"
  const { stdout, stderr } = program(temp, `
    import { spawnSync } from 'node:child_process'
    import fs from 'node:fs'
    import os from 'node:os'
    import { ownTemp } from ${JSON.stringify(lib('own-temp.js'))}
    const mine = ownTemp()
    fs.mkdtempSync(mine + '/world-')
    spawnSync(process.execPath, ['-e', ${JSON.stringify(child)}])
    console.log(JSON.stringify([os.tmpdir() === mine, ownTemp() === mine, fs.readdirSync(mine).length]))`)
  assert.equal(stdout.trim(), '[true,true,2]', stderr)
  assert.deepEqual(fs.readdirSync(temp), [])
})

test('the folder of a program that was cut off goes with the next one, and nothing else does', t => {
  const temp = folder(t)
  const [dead, young, busy, mine] = [ended(), ended(), ended(), process.pid].map(pid => `refract-run-${pid}-abcDEF`)
  const others = ['refract-calcite-abcdef', `refract-run-${ended()}`, `refract-notes-${ended()}-abcdef`]
  for (const name of [dead, young, busy, mine, ...others]) fs.mkdirSync(path.join(temp, name, 'world'), { recursive: true })
  // A server that nobody stopped still writes its log.
  fs.writeFileSync(path.join(temp, busy, 'log'), 'x')
  for (const name of [dead, busy, mine, ...others]) makeOld(path.join(temp, name, 'world'), path.join(temp, name))
  assert.deepEqual(leftovers(temp), [dead])
  assert.deepEqual(fs.readdirSync(temp).sort(), [young, busy, mine, ...others].sort())
  // The program itself does so as it starts.
  makeOld(path.join(temp, young, 'world'), path.join(temp, young))
  assert.equal(program(temp, `import { ownTemp } from ${JSON.stringify(lib('own-temp.js'))}; ownTemp()`).status, 0)
  assert.ok(!fs.existsSync(path.join(temp, young)) && fs.existsSync(path.join(temp, busy)))
})

test('on Windows a folder in use stays whole, whoever has it', { skip: process.platform !== 'win32' }, t => {
  const temp = folder(t)
  const name = `refract-run-${ended()}-abcDEF`
  fs.mkdirSync(path.join(temp, name))
  const file = path.join(temp, name, 'region')
  const fd = fs.openSync(file, 'w')
  makeOld(file, path.join(temp, name))
  try { assert.deepEqual([leftovers(temp), fs.readdirSync(path.join(temp, name))], [[], ['region']]) } finally { fs.closeSync(fd) }
  makeOld(file, path.join(temp, name))
  assert.deepEqual([leftovers(temp), fs.readdirSync(temp)], [[name], []])
})

test('a program that never ends its output is ended, and its log says why', async t => {
  const logFile = path.join(folder(t), 'log')
  const most = 1024 * 1024
  const running = startProcess(process.execPath, ['-e', "const more = () => process.stdout.write('the same line\\n'.repeat(5000), more); more()"], { logFile, label: 'talker', most })
  const { code, signal } = await running.exited
  assert.ok(code !== 0 || signal)
  assert.equal(running.lines.at(-1), `[harness] talker wrote more than ${most} bytes and was ended`)
  assert.ok(fs.statSync(logFile).size < most + 1000)
})

test('a program that says nothing any more is ended, and one that goes on talking is not', async () => {
  const start = (script) => startProcess(process.execPath, ['-e', script], { label: 'it', silent: 4000 })
  const [stuck, slow] = [start("console.log('began'); setInterval(() => {}, 1000)"), start("let n = 0; const more = setInterval(() => { console.log(++n); if (n === 10) clearInterval(more) }, 500)")]
  const [{ code }, { code: well }] = await Promise.all([stuck.exited, slow.exited])
  assert.notEqual(code, 0)
  assert.deepEqual(stuck.lines, ['began', '[harness] it said nothing for 4 s and was ended'])
  assert.deepEqual([well, slow.lines], [0, Array.from({ length: 10 }, (_, i) => String(i + 1))])
})

test('a file of tests ends when its tests have, also when one of them left something open, and says what failed', async t => {
  const dir = folder(t)
  const [open, shut] = ['open', 'shut'].map(name => path.join(dir, `${name}.test.mjs`))
  fs.writeFileSync(open, "import net from 'node:net'; import { test } from 'node:test'; test('it', async () => { await new Promise(done => net.createServer().listen(0, '127.0.0.1', done)); throw new Error('the reason') })")
  fs.writeFileSync(shut, "import { test } from 'node:test'; test('it', () => {})")
  const { NODE_TEST_CONTEXT: _, ...env } = process.env
  const run = (file) => new Promise(resolve => execFile(process.execPath, ['--import', lib('ends.js'), '--test', file], { env, timeout: 60000 }, (error, stdout) => resolve([error?.code ?? 0, stdout.includes('Error: the reason')])))
  assert.deepEqual(await Promise.all([open, shut].map(run)), [[1, true], [0, false]])
})

test('a trace takes no more than its limit, and says so once', t => {
  const file = path.join(folder(t), 'trace')
  const trace = limitedLog(file, 20)
  for (const text of ['first', 'second', 'the third is too long', 'fourth']) trace.line(text)
  trace.close()
  trace.line('fifth')
  trace.close()
  assert.equal(fs.readFileSync(file, 'utf8'), 'first\nsecond\n[harness] more than 20 bytes: the rest isn\'t written down\n')
})
