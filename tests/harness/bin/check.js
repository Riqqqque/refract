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
import { ASKS_ALL, changedFiles, graph, mergeBase, needs, oneOfEach, QUICK, reach, readSources } from '../lib/reach.js'
import { bash, calcite, calx, calxRelease, forAllTests, hasPassed, linkingLess, passedBefore, sumOf, tidy, unchanged } from '../lib/shared.js'
import { cameOf, testProgram } from '../lib/test-program.js'
import { toProtocol } from '../lib/versions.js'

const { values } = parseArgs({
  options: {
    files: { type: 'string' },
    base: { type: 'string' },
    all: { type: 'boolean', default: false },
    list: { type: 'boolean', default: false },
    again: { type: 'boolean', default: false },
    // The sweeps of every version the change reaches.
    'every-version': { type: 'boolean', default: false },
    'keep-going': { type: 'boolean', default: false },
    // Begins nothing more after so many seconds, for whoever leaves the rest to ci.
    seconds: { type: 'string' },
    // Mojang's games, for their own code to read what the engine makes: "What the games themselves read".
    games: { type: 'string', default: process.env.REFRACT_GAMES },
    jobs: { type: 'string' }
  }
})

// More than this many takes longer than half a minute, and waits for its turn on a machine that has a queue.
const SHORT = 80
// They take many times as long as the others, so they begin at once.
const SLOW = ['calx test engine/steps/stand_in_test.calx', 'calx test engine/steps/looks_test.calx', 'calx test engine/steps/dig_speed_test.calx', 'calx test engine/steps/player_action_test.calx']
// With more tests of the engine than this it is worth writing one program for them.
const MANY = 6
/** A program with more sources than this holds the whole engine: they have some 340, and the next largest 88. */
const WHOLE = 200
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
  list.push({ name, ...what, files, key: sumOf(root, [], [sum, name, what.args]), ...what.xlate && !what.others && { again: sumOf(root, [], [beside, name, what.args]) } })
}

if (answer.fmt.length) form.push({ name: 'calx fmt', command: exe, args: ['fmt', '--check', ...(answer.all ? ['engine', 'tools', ...answer.fmt.filter(f => f.startsWith('plugin/'))] : answer.fmt)] })
// `calx test` checks the whole program it builds, so what has tests is checked by that. The changed files go first, for a quick answer.
const checked = new Set([...answer.calx.filter(f => !answer.tests.includes(f)), ...answer.all ? [] : answer.fmt])
for (const file of nearest(checked)) add(form, `calx check ${file}`, { command: exe, args: ['check', file] }, file)
for (const file of SAFE_ONLY) if (answer.plugin) add(form, `calx check --safe-only ${file}`, { command: exe, args: ['check', '--safe-only', file] }, file)
// Without the marks of its lines a program's C is the same in every worktree, so one compiles it for all of them. The file and line of
// a failed assertion are there without them too. A test that fails is run once more with them, for the whole trace.
for (const file of nearest(answer.tests)) add(tests, `calx test ${file}`, { command: exe, args: ['test', '--no-line', file], env: linkingLess(env), instead: ['test', file], ...file.startsWith('engine/') && { test: file } }, file)
for (const file of nearest(answer.node)) add(tests, `node --test ${file}`, node('--test', file), file)
if (answer.docs) add(tests, 'compatibility.js --check', node('tests/harness/bin/compatibility.js', '--check'), 'tests/harness/bin/compatibility.js')

// Of many versions one of each kind, by the rule `ci` has for a change of steps alone. Others have machines for the rest, and here ten threads share one.
const every = answer.sweepVersions.map(toProtocol).filter(p => p !== 779)
const reached = every.length <= QUICK || values.all || values['every-version'] ? every : oneOfEach(every)
const xlate = path.join(root, 'build', 'check', process.platform === 'win32' ? 'xlate.exe' : 'xlate')
// Without optimizing the program as a whole when it links. That took 57 seconds of processors after a change in `wire.calx` and 11 after one
// in a step, and this takes 3 and 2. The answers and the loop turns are the same, and the sweeps take a tenth longer.
const build = { name: 'xlate', command: exe, args: ['build', '--no-line', '--release', '--fuel', 'tools/xlate/xlate.calx', '-o', xlate], env: { ...env, CALX_LTO: '0' } }
const program = (name) => `tests/harness/bin/${name}.js`
const bare = answer.sweeps.filter(s => s !== 'refract_datagen')
for (const name of bare.filter(s => PAGES.includes(s))) add(sweeps, `${name}.js --check`, { ...node(program(name), '--check'), xlate: true }, program(name))
// Each version by itself, so that all processors have something to do, and so that one whose answers have changed doesn't make the others run.
for (const protocol of reached) for (const name of bare.filter(s => !PAGES.includes(s))) add(sweeps, `${name}.js ${protocol}`, { ...node(program(name), String(protocol)), xlate: true }, program(name))
if (answer.itemTable) {
  const table = program('item-table')
  // A version compares what the page says of it, and all of them together the whole page.
  if (values.all || values['every-version']) add(sweeps, 'item-table.js --check', { ...node(table, '--check', '--jobs', '8'), xlate: true }, table)
  else for (const protocol of reached) add(sweeps, `item-table.js ${protocol} --check`, { ...node(table, String(protocol), '--check'), xlate: true }, table)
}
// Its verdict comes from the games and from what a server sends as well, and lib/again.js knows of neither.
const games = values.games && bare.length && reached.length ? program('every-value') : null
if (games) add(sweeps, `every-value.js with ${reached.length} games`, { ...node(games, ...reached.map(String), '--games', path.resolve(values.games), '--jobs', '4'), xlate: true, others: true }, games)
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
async function run ({ command, args, xlate: needsXlate, env: own = env }, { instead, its = instead ? env : own } = {}) {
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
const count = { ran: 0, before: 0, same: 0, tests: 0, undone: 0, late: 0 }
const late = () => values.seconds !== undefined && Date.now() - began > Number(values.seconds) * 1000
const stopped = () => failed.length > 0 && !values['keep-going']
/** Something others wait for: `after` waits until it is over and gives how it went, and `ready` says whether it is. */
function gate () {
  const one = { over: false, ready: () => one.over }
  const went = new Promise(resolve => { one.open = (well) => { one.over = true; resolve(well) } })
  one.after = () => went
  return one
}
/** Runs `list`, `jobs` at a time, and first what waits for nothing. The first fault ends everything. */
async function runAll (list, jobs) {
  const waiting = [...list]
  await Promise.all(Array.from({ length: Math.min(jobs, waiting.length) }, async () => {
    while (waiting.length && !stopped() && !late()) {
      const at = waiting.findIndex(w => w.waits?.ready() ?? true)
      if (at < 0) { await Promise.race(waiting.map(w => w.waits.after())); continue }
      const one = waiting.splice(at, 1)[0]
      if (one.passed) continue
      if (one.does) { await one.does(); continue }
      if (one.waits && !await one.waits.after()) { count.undone++; continue }
      if (one.waits && late()) { count.late++; continue }
      const result = stopped() ? null : await (one.again ? sweep(one) : run(one))
      one.ended?.()
      // One that was ended because of another's fault says nothing.
      if (!result || (!result.ok && stopped())) { count.undone++; continue }
      if (result.ok) {
        if (result.same) count.same++; else count.ran++
        if (one.failedThere) console.log(`${one.name} failed in one program with the others and passes by itself, as in ci`)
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
  const undone = waiting.filter(one => !one.passed).length
  if (stopped()) count.undone += undone; else count.late += undone
}

/** Runs the tests of `list` as one program. What passes there is done, and the rest is run file by file, as `ci` does, which says why. */
async function runTogether (list) {
  const oneByOne = (why) => { if (!stopped()) console.log(`The tests of the engine don't run as one program, so they run one by one:\n${why.trim().split('\n').slice(0, 12).join('\n')}`) }
  let made
  try { made = testProgram(root, path.join(root, 'build', 'check', 'tests')) } catch (e) { return oneByOne(e.message) }
  const { program, names } = made
  const mine = new Map(list.map(one => [one.test, names.get(one.test)]))
  const { text, seconds } = await run({ command: exe, args: ['test', '--no-line', program, ...[...mine.values()].map(n => n.pick)], env: forAllTests(env) })
  const came = cameOf(text, mine)
  if ([...came.values()].every(failed => failed)) return oneByOne(text)
  for (const one of list) {
    const [failed, { tests }] = [came.get(one.test), mine.get(one.test)]
    if (failed) Object.assign(one, { args: ['test', one.test, ...failed], env, instead: undefined, failedThere: true })
    // What was edited meanwhile runs by itself.
    if (failed || !unchanged(root, one.files)) continue
    one.passed = true
    count.ran++
    count.tests += tests.length
    hasPassed(one.key, { name: one.name, tests: tests.length, seconds: seconds / list.length })
  }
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

if (toSweep.some(s => s.others)) env.REFRACT_CALCITE = await calcite({ log: console.log })
const jobs = Number(values.jobs) || Math.max(2, os.availableParallelism())
const [built, compiled] = [gate(), gate()]
const builds = () => run(build).then(({ ok, text }) => { if (!ok && !stopped()) failed.push({ ...build, text }); built.open(ok) })
// The nearest few by themselves, as what is wrong is mostly there. All others in one program, but for `--all`, which does as `ci` does.
const near = toTest.slice(0, 3)
const engine = values.all ? [] : toTest.slice(3).filter(t => t.test)
const together = engine.length > MANY ? gate() : null
if (together) for (const one of engine) one.waits = together
const slow = together ? [] : toTest.filter(t => SLOW.includes(t.name))
// Thirty tests hold the whole engine, and no other more than a quarter of it. Half of what is compiled for one is the same for all of
// them, and when they start at once each makes it for itself. So one goes first.
const whole = [...slow, ...toTest].filter(t => !t.waits && t.command === exe && [...t.files].filter(f => f.endsWith('.calx')).length > WHOLE)
if (whole.length) whole[0].ended = () => compiled.open(true)
for (const one of whole) if (one !== whole[0]) one.waits = compiled
const sweeping = toSweep.map(one => one.xlate ? { ...one, waits: built } : one)
const rest = toTest.slice(near.length)
const list = [
  ...toForm, ...near, ...slow, ...together ? [{ does: () => runTogether(engine).finally(() => together.open(true)) }] : [], ...toSweep.some(s => s.xlate) ? [{ does: builds }] : [],
  // With little time, some of both.
  ...values.seconds ? Array.from({ length: Math.max(rest.length, sweeping.length) }, (_, i) => [rest[i], sweeping[i]]).flat().filter(Boolean) : [...rest, ...sweeping]
]
const todo = [...new Set(list)]
// Whoever waits through a pipe sees nothing else before the end.
const told = setInterval(() => {
  const done = count.ran + count.same
  console.log(`${done} of ${todo.length} after ${Math.round((Date.now() - began) / 1000)} s${running.size ? `, ${running.size} at a time` : ''}`)
}, 30000)
// Whoever has little time doesn't stand in line either.
const turn = !values.seconds && todo.filter(one => !(together && engine.includes(one)) && !(one.again && asked(one.again, root).length)).length > SHORT ? await takeTurn(undefined, { log: console.log }) : null
await runAll(todo, jobs)
clearInterval(told)
turn?.giveBack()
tidy()

// Of a program with many tests, those that passed say nothing here.
const telling = (text) => text.trim().split('\n').filter(line => !/^(ok {4}|✔ |ℹ )/.test(line)).slice(-50).join('\n')
for (const { name, text } of failed) console.log(`FAILED ${name}\n${telling(text)}\n`)
const parts = [`${count.ran} checks`, count.tests && `${count.tests} tests`, count.before && `${count.before} had passed on the same contents`, count.same && `${count.same} sweeps got the answers they had passed with`, count.undone && `${count.undone} not run after the fault`, count.late && `${count.late} not begun in ${values.seconds} s, which ci runs`]
const others = every.length - reached.length
console.log(`${failed.length ? 'FAILED' : 'ok'} after ${Math.round((Date.now() - began) / 1000)} s: ${parts.filter(Boolean).join(', ')}${others && answer.sweeps.length ? `. The sweeps of ${others} more versions are left to ${answer.sweepSome.length ? 'main, after the merge' : 'ci'} (--every-version runs them here)` : ''}`)
process.exitCode = failed.length ? 1 : 0
