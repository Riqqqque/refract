#!/usr/bin/env node
// Checks what a change can have broken, and nothing else: the quickest first, and it stops at the first fault.
// docs/dev/TESTING.md, "While you work".
//
//   node tests/harness/bin/check.js                    # this branch against main, and what isn't committed yet
//   node tests/harness/bin/check.js --list             # what it would run
//   node tests/harness/bin/check.js --files engine/wire.calx
//   node tests/harness/bin/check.js --keep-going       # the rest too, after a fault
//   node tests/harness/bin/check.js --all              # everything `ci` runs on one system
//
// What has passed on the same contents, in this worktree or another, isn't run again. A sweep whose contents have changed first asks the
// translator what it asked the last time, and when it gets the same answers it has passed too. `--again` runs it all the same.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { asked, noting, remember, sameAnswers } from '../lib/again.js'
import { repoRoot } from '../lib/paths.js'
import { startProcess } from '../lib/proc.js'
import { takeTurn } from '../lib/queue.js'
import { ASKS_ALL, changedFiles, graph, KINDS, mergeBase, needs, reach, readSources } from '../lib/reach.js'
import { bash, calx, calxRelease, hasPassed, passedBefore, sumOf, tidy, unchanged } from '../lib/shared.js'
import { toProtocol } from '../lib/versions.js'

const { values } = parseArgs({
  options: {
    files: { type: 'string' },
    base: { type: 'string' },
    all: { type: 'boolean', default: false },
    list: { type: 'boolean', default: false },
    again: { type: 'boolean', default: false },
    // What it does by itself now.
    'every-version': { type: 'boolean', default: false },
    'keep-going': { type: 'boolean', default: false },
    jobs: { type: 'string' }
  }
})

// More than this many takes longer than half a minute, and waits for its turn on a machine that has a queue.
const SHORT = 80
// They take many times as long as the others, so they begin at once.
const SLOW = ['calx test engine/steps/stand_in_test.calx', 'calx test engine/steps/looks_test.calx', 'calx test engine/steps/dig_speed_test.calx', 'calx test engine/steps/player_action_test.calx']
const SAFE_ONLY = ['engine/refract.calx', 'plugin/refract_plugin.calx']
const PAGES = ['entities', 'sounds']

const root = repoRoot()
const began = Date.now()
const sources = readSources(root)
const users = (() => { try { return graph(sources) } catch (e) { console.error(e.message); process.exit(1) } })()
const changed = values.all ? ['.github/'] : values.files ? values.files.split(',').filter(Boolean) : changedFiles(root, values.base ?? mergeBase(root))
const answer = reach(changed, sources)
const release = calxRelease(root)
const { exe, env } = values.list ? { exe: 'calx' } : calx(root)
const settings = Object.keys(sources).filter(f => /(^|\/)(calx\.toml|package(-lock)?\.json)$/.test(f)).concat('plugin/get-sdk.sh')

/** How many ties lie between what changed and each file that hangs on it: the nearest fails first. */
function distance () {
  const far = new Map(changed.map(f => [f, 0]))
  for (const [file, n] of far) for (const user of users[file] ?? []) if (!far.has(user)) far.set(user, n + 1)
  return (file) => far.get(file) ?? Infinity
}
const far = distance()
const nearest = (files) => [...files].sort((a, b) => far(a) - far(b))

const node = (file, ...args) => ({ command: process.execPath, args: [file, ...args] })
const tally = (text) => { const m = /(\d+) passed, \d+ failed/.exec(text) ?? /^ℹ pass (\d+)$/m.exec(text); return m ? Number(m[1]) : null }

// --- What there is to run -----------------------------------------------------------------------------------------
const form = []
const tests = []
const sweeps = []
const hangsOn = new Map()
/** What a check hangs on, with the sum of it all, and the sum of the names alone, without the translator's own sources (lib/again.js). */
function filesOf (on) {
  if (!hangsOn.has(on)) {
    const files = new Set(ASKS_ALL.has(on) ? Object.keys(sources) : [...needs(on, users), ...settings])
    const names = [...needs(on, users, { translator: false })].sort()
    hangsOn.set(on, { files, sum: sumOf(root, files, [release, process.version, process.platform]), beside: sumOf(root, settings.filter(f => f.endsWith('.json')), [names, process.version, process.platform]) })
  }
  return hangsOn.get(on)
}
const add = (list, name, what, on) => {
  const { files, sum, beside } = filesOf(on)
  list.push({ name, ...what, files, key: sumOf(root, [], [sum, name, what.args]), ...what.xlate && { again: sumOf(root, [], [beside, name, what.args]) } })
}

if (answer.fmt.length) form.push({ name: 'calx fmt', command: exe, args: ['fmt', '--check', ...(answer.all ? ['engine', 'tools', ...answer.fmt.filter(f => f.startsWith('plugin/'))] : answer.fmt)] })
// `calx test` checks the whole program it builds, so what has tests is checked by that. The changed files go first, for a quick answer.
const checked = new Set([...answer.calx.filter(f => !answer.tests.includes(f)), ...answer.all ? [] : answer.fmt])
for (const file of nearest(checked)) add(form, `calx check ${file}`, { command: exe, args: ['check', file] }, file)
for (const file of SAFE_ONLY) if (answer.plugin) add(form, `calx check --safe-only ${file}`, { command: exe, args: ['check', '--safe-only', file] }, file)
// Without the marks of its lines a program's C is the same in every worktree, so one compiles it for all of them. The file and line of
// a failed assertion are there without them too. A test that fails is run once more with them, for the whole trace.
for (const file of nearest(answer.tests)) add(tests, `calx test ${file}`, { command: exe, args: ['test', '--no-line', file], instead: ['test', file] }, file)
for (const file of nearest(answer.node)) add(tests, `node --test ${file}`, node('--test', file), file)
if (answer.docs) add(tests, 'compatibility.js --check', node('tests/harness/bin/compatibility.js', '--check'), 'tests/harness/bin/compatibility.js')

// One of each kind of client first.
const reached = answer.sweepVersions.map(toProtocol).filter(p => p !== 779).sort((a, b) => KINDS.includes(b) - KINDS.includes(a) || a - b)
const xlate = path.join(root, 'build', 'check', process.platform === 'win32' ? 'xlate.exe' : 'xlate')
const build = { name: 'xlate', command: exe, args: ['build', '--no-line', '--release', '--fuel', 'tools/xlate/xlate.calx', '-o', xlate] }
const program = (name) => `tests/harness/bin/${name}.js`
const bare = answer.sweeps.filter(s => s !== 'refract_datagen')
for (const name of bare.filter(s => PAGES.includes(s))) add(sweeps, `${name}.js --check`, { ...node(program(name), '--check'), xlate: true }, program(name))
// Each version by itself, so that all processors have something to do, and so that one whose answers have changed doesn't make the others run.
for (const protocol of reached) for (const name of bare.filter(s => !PAGES.includes(s))) add(sweeps, `${name}.js ${protocol}`, { ...node(program(name), String(protocol)), xlate: true }, program(name))
if (answer.itemTable) {
  const table = program('item-table')
  // A version compares what the page says of it. When the page or what makes it has changed, all of it is made again.
  const own = needs(table, users, { translator: false })
  if (values.all || changed.some(f => own.has(f))) add(sweeps, 'item-table.js --check', { ...node(table, '--check', '--jobs', '8'), xlate: true }, table)
  else for (const protocol of reached) add(sweeps, `item-table.js ${protocol} --check`, { ...node(table, String(protocol), '--check'), xlate: true }, table)
}
if (answer.sweeps.includes('refract_datagen')) {
  add(sweeps, 'refract_datagen --check', { command: exe, args: ['run', '--no-line', 'tools/datagen/refract_datagen.calx', '--', '--minecraft-data', 'tests/harness/node_modules/minecraft-data/minecraft-data', '--check'] }, 'tools/datagen/refract_datagen.calx')
}

// --- Running it -----------------------------------------------------------------------------------------------------
const running = new Set()
const begun = []
let going = 0
/**
 * Waits until there is memory for one more. Four gigabytes are left for the others on this machine, and one that has just begun
 * hasn't taken its half yet. Two run in any case, or nothing would ever end.
 */
async function room () {
  for (;;) {
    while (begun.length && Date.now() - begun[0] > 3000) begun.shift()
    if (values.jobs || going < 2 || os.freemem() / 2 ** 30 - 4 > 0.5 * (begun.length + 1)) break
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  going++
  begun.push(Date.now())
}
/** Runs one program. It ends when this one does, however that comes. */
async function run ({ command, args, xlate: needsXlate }, { instead, its = env } = {}) {
  const given = [...(instead ?? args)]
  // The sweeps take the translator first and what they are to do with it after that.
  if (needsXlate) given.splice(1, 0, xlate)
  await room()
  const started = Date.now()
  const one = startProcess(command, given, { cwd: root, env: its })
  running.add(one)
  const { code } = await one.exited
  running.delete(one)
  going--
  return { ok: code === 0, text: one.lines.join('\n'), seconds: (Date.now() - started) / 1000 }
}

/** A sweep, unless the translator answers what it did when the sweep last passed. */
async function sweep (one) {
  const started = Date.now()
  if (!values.again && await sameAnswers(one.again, root, xlate)) return { ok: true, same: true, text: '', seconds: (Date.now() - started) / 1000 }
  if (stopped()) return { ok: false, text: '' }
  const { folder, env: its } = noting(xlate, env)
  try {
    const result = await run(one, { its })
    if (result.ok && unchanged(root, one.files)) remember(one.again, root, folder)
    return result
  } finally { fs.rmSync(folder, { recursive: true, force: true }) }
}

const failed = []
const count = { ran: 0, before: 0, same: 0, tests: 0, undone: 0 }
const stopped = () => failed.length > 0 && !values['keep-going']
/** Runs `list`, `jobs` at a time. One that has to come `after` something waits for that. The first fault ends everything. */
async function runAll (list, jobs) {
  const waiting = [...list]
  await Promise.all(Array.from({ length: Math.min(jobs, waiting.length) }, async () => {
    while (waiting.length && !stopped()) {
      const one = waiting.shift()
      if (one.does) { await one.does(); continue }
      if (one.after && !await one.after()) { count.undone++; continue }
      const result = stopped() ? null : await (one.again ? sweep(one) : run(one))
      // One that was ended because of another's fault says nothing.
      if (!result || (!result.ok && stopped())) { count.undone++; continue }
      if (result.ok) {
        if (result.same) count.same++; else count.ran++
        const passed = tally(result.text)
        count.tests += passed ?? 0
        if (one.key && unchanged(root, one.files)) hasPassed(one.key, { name: one.name, tests: passed, seconds: result.seconds })
        continue
      }
      const text = one.instead ? (await run(one, { instead: one.instead })).text : result.text
      if (stopped()) continue
      failed.push({ ...one, text })
      if (stopped()) for (const other of running) other.kill()
    }
  }))
  count.undone += waiting.length
}

/** Takes away what has passed on these contents before. */
const left = (list) => values.again ? list : list.filter(one => {
  const before = one.key && passedBefore(one.key)
  if (before) { count.before++; count.tests += before.tests ?? 0 }
  return !before
})

const [toForm, toTest, toSweep] = [form, tests, sweeps].map(left)
if (values.list) {
  for (const why of answer.why) console.log(why)
  for (const list of [toForm, toTest, toSweep]) {
    for (const one of list.slice(0, 12)) console.log(`  ${one.name}`)
    if (list.length > 12) console.log(`  and ${list.length - 12} more of the kind`)
  }
  console.log(`${toForm.length + toTest.length + toSweep.length} to run, ${count.before} have passed on these contents before`)
  process.exit(0)
}

// Whoever works at this machine goes first. What this starts gets the same priority.
os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL)
if (answer.fmt.some(f => f.startsWith('plugin/')) || answer.plugin) {
  const sdk = await run({ command: bash(), args: ['plugin/get-sdk.sh'] })
  if (!sdk.ok) { console.error(sdk.text); process.exit(1) }
}
if (!fs.existsSync(path.join(root, 'tests', 'harness', 'node_modules')) && (answer.node.length || sweeps.length)) {
  const npm = await run({ command: process.platform === 'win32' ? 'cmd' : 'npm', args: [...process.platform === 'win32' ? ['/c', 'npm'] : [], 'ci', '--prefix', 'tests/harness', '--no-audit', '--no-fund'] })
  if (!npm.ok) { console.error(npm.text); process.exit(1) }
}

const jobs = Number(values.jobs) || Math.max(2, os.availableParallelism())
let built = null
const isBuilt = () => (built ??= run(build).then(({ ok, text }) => { if (!ok && !stopped()) failed.push({ ...build, text }); return ok }))
const slow = toTest.filter(t => SLOW.includes(t.name))
const list = [
  ...toForm, ...toTest.slice(0, 6), ...slow, ...toSweep.some(s => s.xlate) ? [{ does: isBuilt }] : [], ...toTest.slice(6),
  ...toSweep.map(one => one.xlate ? { ...one, after: isBuilt } : one)
]
const todo = [...new Set(list)]
// Whoever waits through a pipe sees nothing else before the end.
const told = setInterval(() => {
  const done = count.ran + count.same
  console.log(`${done} of ${todo.length} after ${Math.round((Date.now() - began) / 1000)} s${running.size ? `, ${running.size} at a time` : ', waiting for a turn'}`)
}, 30000)
const turn = todo.filter(one => !one.again || !asked(one.again, root).length).length > SHORT ? await takeTurn() : null
await runAll(todo, jobs)
clearInterval(told)
turn?.giveBack()
tidy()

// Of a program with many tests, those that passed say nothing here.
const telling = (text) => text.trim().split('\n').filter(line => !/^(ok {4}|✔ |ℹ )/.test(line)).slice(-50).join('\n')
for (const { name, text } of failed) console.log(`FAILED ${name}\n${telling(text)}\n`)
const parts = [`${count.ran} checks`, count.tests && `${count.tests} tests`, count.before && `${count.before} had passed on the same contents`, count.same && `${count.same} sweeps got the answers they had passed with`, count.undone && `${count.undone} not run after the fault`]
console.log(`${failed.length ? 'FAILED' : 'ok'} after ${Math.round((Date.now() - began) / 1000)} s: ${parts.filter(Boolean).join(', ')}`)
process.exitCode = failed.length ? 1 : 0
