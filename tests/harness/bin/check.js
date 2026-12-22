#!/usr/bin/env node
// Checks what a change can have broken, and nothing else: the quickest first, and it stops at the first fault.
// docs/dev/TESTING.md, "While you work".
//
//   node tests/harness/bin/check.js                    # this branch against main, and what isn't committed yet
//   node tests/harness/bin/check.js --list             # what it would run
//   node tests/harness/bin/check.js --files engine/wire.calx
//   node tests/harness/bin/check.js --every-version    # the sweeps over all versions the change reaches, not one of each kind
//   node tests/harness/bin/check.js --keep-going       # the rest too, after a fault
//   node tests/harness/bin/check.js --all              # everything `ci` runs on one system
//
// What has passed on the same contents, in this worktree or another, isn't run again. `--again` runs it all the same.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { repoRoot } from '../lib/paths.js'
import { startProcess } from '../lib/proc.js'
import { takeTurn } from '../lib/queue.js'
import { ASKS_ALL, changedFiles, graph, mergeBase, needs, oneOfEach, reach, readSources } from '../lib/reach.js'
import { bash, calx, calxRelease, hasPassed, passedBefore, sumOf, tidy, unchanged } from '../lib/shared.js'
import { PROTOCOLS, toProtocol } from '../lib/versions.js'

const { values } = parseArgs({
  options: {
    files: { type: 'string' },
    base: { type: 'string' },
    all: { type: 'boolean', default: false },
    list: { type: 'boolean', default: false },
    again: { type: 'boolean', default: false },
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
const add = (list, name, what, on) => {
  const files = new Set(ASKS_ALL.has(on) ? Object.keys(sources) : [...needs(on, users), ...settings])
  list.push({ name, ...what, files, key: sumOf(root, files, [name, what.args, release, process.version, process.platform]) })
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

const reached = answer.sweepVersions.map(toProtocol).filter(p => p !== 779)
const some = values['every-version'] || values.all || reached.length <= 4 ? reached : oneOfEach(reached)
const xlate = path.join(root, 'build', 'check', process.platform === 'win32' ? 'xlate.exe' : 'xlate')
const build = { name: 'xlate', command: exe, args: ['build', '--no-line', '--release', '--fuel', 'tools/xlate/xlate.calx', '-o', xlate] }
for (const name of answer.sweeps.filter(s => s !== 'refract_datagen')) {
  const page = PAGES.includes(name)
  add(sweeps, `${name}.js${page ? ' --check' : ''}`, { ...node(`tests/harness/bin/${name}.js`, ...page ? ['--check'] : some.map(String)), xlate: true }, `tests/harness/bin/${name}.js`)
}
if (answer.itemTable) add(sweeps, 'item-table.js', { ...node('tests/harness/bin/item-table.js', '--check', ...some.length < PROTOCOLS.length - 1 ? some.map(String) : []), xlate: true }, 'tests/harness/bin/item-table.js')
if (answer.sweeps.includes('refract_datagen')) {
  add(sweeps, 'refract_datagen --check', { command: exe, args: ['run', '--no-line', 'tools/datagen/refract_datagen.calx', '--', '--minecraft-data', 'tests/harness/node_modules/minecraft-data/minecraft-data', '--check'] }, 'tools/datagen/refract_datagen.calx')
}

// --- Running it -----------------------------------------------------------------------------------------------------
const running = new Set()
/** Runs one program. It ends when this one does, however that comes. */
async function run ({ command, args, xlate: needsXlate }, instead) {
  const given = [...(instead ?? args)]
  // The sweeps take the translator first and what they are to do with it after that.
  if (needsXlate) given.splice(1, 0, xlate)
  const started = Date.now()
  const one = startProcess(command, given, { cwd: root, env })
  running.add(one)
  const { code } = await one.exited
  running.delete(one)
  return { ok: code === 0, text: one.lines.join('\n'), seconds: (Date.now() - started) / 1000 }
}

const failed = []
const count = { ran: 0, before: 0, tests: 0, undone: 0 }
const stopped = () => failed.length > 0 && !values['keep-going']
/** Runs `list`, `jobs` at a time. One that has to come `after` something waits for that. The first fault ends everything. */
async function runAll (list, jobs) {
  const waiting = [...list]
  await Promise.all(Array.from({ length: Math.min(jobs, waiting.length) }, async () => {
    while (waiting.length && !stopped()) {
      const one = waiting.shift()
      if (one.does) { await one.does(); continue }
      if (one.after && !await one.after()) { count.undone++; continue }
      const result = stopped() ? null : await run(one)
      // One that was ended because of another's fault says nothing.
      if (!result || (!result.ok && stopped())) { count.undone++; continue }
      if (result.ok) {
        count.ran++
        const passed = tally(result.text)
        count.tests += passed ?? 0
        if (one.key && unchanged(root, one.files)) hasPassed(one.key, { name: one.name, tests: passed, seconds: result.seconds })
        continue
      }
      const text = one.instead ? (await run(one, one.instead)).text : result.text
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
    for (const one of list.slice(0, 12)) console.log(`  ${one.name}${one.xlate && !one.name.includes('--check') ? ` on ${one.args.slice(1).join(' ')}` : ''}`)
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

// Half a gigabyte for each at a time, and four are left for the others on this machine.
const jobs = Number(values.jobs) || Math.max(2, Math.min(os.availableParallelism(), Math.floor((os.freemem() / 2 ** 30 - 4) / 0.5)))
let built = null
const isBuilt = () => (built ??= run(build).then(({ ok, text }) => { if (!ok && !stopped()) failed.push({ ...build, text }); return ok }))
const slow = toTest.filter(t => SLOW.includes(t.name))
const list = [
  ...toForm, ...toTest.slice(0, 6), ...slow, ...toSweep.some(s => s.xlate) ? [{ does: isBuilt }] : [], ...toTest.slice(6),
  ...toSweep.map(one => one.xlate ? { ...one, after: isBuilt } : one)
]
const todo = [...new Set(list)]
const turn = todo.length > SHORT ? await takeTurn() : null
await runAll(todo, jobs)
turn?.giveBack()
tidy()

// Of a program with many tests, those that passed say nothing here.
const telling = (text) => text.trim().split('\n').filter(line => !/^(ok {4}|✔ |ℹ )/.test(line)).slice(-50).join('\n')
for (const { name, text } of failed) console.log(`FAILED ${name}\n${telling(text)}\n`)
const parts = [`${count.ran} checks`, count.tests && `${count.tests} tests`, count.before && `${count.before} had passed on the same contents`, count.undone && `${count.undone} not run after the fault`]
if (sweeps.length && !failed.length && some.length < reached.length) parts.push(`the sweeps saw ${some.length} of the ${reached.length} versions it reaches, ci sees all`)
console.log(`${failed.length ? 'FAILED' : 'ok'} after ${Math.round((Date.now() - began) / 1000)} s: ${parts.filter(Boolean).join(', ')}`)
process.exitCode = failed.length ? 1 : 0
