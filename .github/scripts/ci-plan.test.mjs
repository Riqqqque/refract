import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { isNodeTest, reach, readSources, SWEEPS as KNOWN } from '../../tests/harness/lib/reach.js'
import { dealt, inWords, NODE_TESTS, plan, SWEEPS, understood } from './ci-plan.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const sources = readSources(root)
const nothing = { all: false, why: [], calx: [], fmt: [], tests: [], versions: [], sweeps: [], sweepSome: [], sweepWhole: [], itemTable: false, plugin: false, harness: false, node: [], docs: false, packs: false }
const jobs = ['check', 'test', 'plugin', 'sweeps', 'items', 'harness']

// What the program itself prints, given the text of reach.js or no file at all. Whoever asks for several asks for them all at once.
async function printed(text, ...more) {
  const folder = mkdtempSync(join(tmpdir(), 'ci-plan-'))
  try {
    const args = [fileURLToPath(new URL('ci-plan.mjs', import.meta.url))]
    if (text !== undefined) writeFileSync(args[1] = join(folder, 'reach.json'), text)
    args.push(...more)
    const { failed, stdout, stderr } = await new Promise(resolve => execFile(process.execPath, args, { env: { ...process.env, GITHUB_STEP_SUMMARY: '' } }, (failed, stdout, stderr) => resolve({ failed, stdout, stderr })))
    assert.equal(failed, null, stderr)
    return { stderr, ...Object.fromEntries(stdout.trimEnd().split('\n').map(line => [line.slice(0, line.indexOf('=')), JSON.parse(line.slice(line.indexOf('=') + 1))])) }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

test('without an answer, or with one it can\'t use, everything runs', async () => {
  const { stderr, ...whole } = await printed()
  assert.deepEqual([whole.calx, whole.fmt, whole.tests, whole.node, whole.docs, whole.packs], [['all'], ['all'], ['all'], NODE_TESTS, true, true])
  assert.deepEqual(jobs.map(job => whole[job].length), [2, 5, 2, 2, 3, 2])
  const wrong = [
    '', 'reach.js failed', '{}', 'null',
    ...[{ sweeps: ['new'] }, { sweepWhole: ['new'] }, { sweepSome: ['1.8.9'] }, { versions: ['1.8.9; x'] }, { versions: undefined }, { calx: undefined }, { calx: ['a b'] }, { calx: ['../a'] }, { calx: ['-x'] }, { calx: ['$(x)'] }, { fmt: ['engine/a.calx'] }, { node: ['a.js'] }, { harness: true }, { docs: 'no' }]
      .map(part => JSON.stringify({ ...nothing, ...part }))
  ]
  await Promise.all(wrong.map(async (text) => {
    const { stderr, ...jobs } = await printed(text)
    assert.deepEqual(jobs, whole, text)
    assert.match(stderr, /^::warning::What the change reaches is not known/, text)
  }))
  // The same when reach.js itself says so.
  assert.deepEqual(plan(understood(reach(['.github/workflows/ci.yml'], sources))), whole)
})

test('main leaves out what was green and is the same, and looks at every version of the rest', async () => {
  const since = '0123456789abcdef0123456789abcdef01234567'
  const step = JSON.stringify(reach(['engine/steps/s774_775/entry.calx'], sources))
  const [there, here, everything, unread] = await Promise.all([printed(step), printed(step, '--since', since), printed(), printed('reach.js failed', '--since', since)])
  const some = (jobs) => jobs.sweeps.some(m => / 1\.8\.9 /.test(m.commands))
  assert.deepEqual([some(there), some(here)], [true, false])
  assert.deepEqual(here.sweeps.flatMap(m => m.names.split(', ')).sort(), there.sweeps.flatMap(m => m.names.split(', ')).sort())
  assert.deepEqual([here.items, here.tests, here.node], [everything.items, [...there.together, ...there.tests], there.node])
  // Each file is a program of its own there, as at night.
  assert.deepEqual([here.together, here.test, everything.together], [[], everything.test, []])
  assert.match(inWords(plan(understood(nothing)), nothing, since).join('\n'), new RegExp(`changed since ${since}, .* The nightly runs everything`))
  // What can't be read runs everything here too.
  assert.deepEqual({ ...unread, stderr: '' }, { ...everything, stderr: '' })
  assert.match(unread.stderr, /^::warning::/)
})

test('a change that reaches nothing starts no job', () => {
  const none = plan(understood(nothing))
  assert.deepEqual(jobs.map(job => none[job]), jobs.map(() => []))
  assert.match(inWords(none, nothing)[0], /nothing, as the change reaches no check/)
})

test('a change in one step runs what uses the step', () => {
  const reached = understood(reach(['engine/steps/s107_108/entry.calx'], sources))
  const some = plan(reached)
  assert.deepEqual(some.fmt, ['engine/steps/s107_108/entry.calx'])
  assert.ok(some.together.length > 8 && some.together.length < 100)
  // Every file is in one of the two lists, and one machine of each system takes both.
  assert.deepEqual([...some.together, ...some.tests].sort(), [...reached.tests].sort())
  assert.ok(some.together.every(f => f.startsWith('engine/')) && !some.tests.some(f => f.startsWith('engine/')))
  assert.deepEqual(some.test.map(m => [m.os, m.part]), [['ubuntu-latest', '1/1'], ['windows-latest', '1/1']])
  assert.deepEqual(some.sweeps.flatMap(m => m.names.split(', ')).sort(), [...reached.sweeps].sort())
  assert.match(inWords(some, reached).join('\n'), /\*\*Not reached, so not run:\*\* .*the sweep refract_datagen/)
})

test('a few files of tests need one machine of each system', () => {
  const few = plan({ ...nothing, calx: ['engine/a.calx'], tests: ['engine/a.calx'] })
  assert.deepEqual([few.together, few.tests], [[], ['engine/a.calx']])
  assert.deepEqual(few.test, [{ os: 'ubuntu-latest', part: '1/1', builds: '1/2' }, { os: 'windows-latest', part: '1/1', builds: '1/3' }])
})

test('each sweep is dealt to one machine, with as few machines as take no longer', () => {
  for (let n = 0; n <= Object.keys(SWEEPS).length; n++) {
    const names = Object.keys(SWEEPS).slice(0, n)
    const machines = dealt(names)
    assert.deepEqual(machines.flatMap(m => m.names.split(', ')).sort(), [...names].sort())
    assert.deepEqual(machines.map(m => m.commands.split('\n').length), machines.map(m => m.names.split(', ').length))
  }
  assert.deepEqual([[], ['tags'], ['statistics', 'texts', 'entities', 'sounds'], Object.keys(SWEEPS)].map(names => dealt(names).length), [0, 1, 1, 2])
  assert.deepEqual(Object.keys(SWEEPS).sort(), [...KNOWN, 'refract_datagen'].sort())
})

test('the sweeps of a step look at the versions it reaches, and one machine does it', () => {
  const commands = jobs => Object.fromEntries(jobs.sweeps.flatMap(m => m.commands.split('\n')).map(c => [/(\w[\w-]*)\.(js|calx)/.exec(c)[1], c]))
  const old = plan(understood(reach(['engine/steps/s107_108/entry.calx'], sources)))
  assert.deepEqual([old.sweeps.length, old.items], [1, [{ number: 1, part: '2 versions', last: true, versions: '1.8.9 1.9' }]])
  assert.match(commands(old).texts, /texts\.js "\$RUNNER_TEMP\/xlate" 1\.8\.9 1\.9$/)
  // It compares a page about all of them.
  assert.match(commands(old).entities, /--check$/)

  // A step near the server's own version reaches nearly all, so one of each kind stands for them, and the run says so.
  const reached = understood(reach(['engine/steps/s777_778/entry.calx'], sources))
  const near = plan(reached)
  assert.ok(reached.versions.length > 45 && reached.sweepSome.length < 15)
  assert.deepEqual([reached.sweepSome[0], reached.sweepSome.at(-1)], ['1.8.9', reached.versions.at(-1)])
  assert.match(inWords(near, reached).join('\n'), new RegExp(`They stand for the ${reached.versions.length} this change reaches, up to ${RegExp.escape(reached.versions.at(-1))}`))

  // A sweep that is another program now, and what every version uses, has to see them all.
  const changed = plan(understood(reach(['engine/steps/s107_108/entry.calx', 'tests/harness/bin/texts.js', 'docs/ITEMS.md'], sources)))
  assert.match(commands(changed).texts, /xlate"$/)
  assert.match(commands(changed).tags, / 1\.8\.9 1\.9$/)
  assert.equal(changed.items.length, 3)
  for (const file of ['engine/wire.calx', 'engine/mappings/mappings.bin', 'tools/xlate/xlate.calx']) {
    const { sweepSome } = reach([file, 'engine/steps/s107_108/entry.calx'], sources)
    assert.deepEqual(sweepSome, [], file)
  }
})

test('the patterns find each file of Node tests that reach.js knows', () => {
  assert.deepEqual(globSync(NODE_TESTS, { cwd: root }).map(f => f.replaceAll('\\', '/')).sort(), Object.keys(sources).filter(isNodeTest).sort())
})

test('ci passes on every output and uses it', () => {
  const workflow = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8')
  for (const name of Object.keys(plan(nothing))) {
    assert.ok(workflow.includes(`      ${name}: \${{ steps.plan.outputs.${name} }}`), `the job reach doesn't pass on ${name}`)
    assert.ok(workflow.includes(`needs.reach.outputs.${name}`), `no job uses ${name}`)
  }
  for (const job of jobs) assert.match(workflow, new RegExp(`\\n  ${job}:\\n    name: .*\\n    needs: reach\\n    if: needs\\.reach\\.outputs\\.${job} != '\\[\\]'\\n`))
})

test('what the night shares out between machines is played whole', () => {
  const text = name => readFileSync(join(root, `.github/workflows/${name}.yml`), 'utf8')
  const given = [...text('nightly').matchAll(/([a-z0-9-]+\.js)[^;\n]* --part (\d+)\/(\d+)/g)].map(([, program, part, parts]) => [program, Number(part), Number(parts)])
  assert.ok(given.length)
  for (const [program, , parts] of given) assert.deepEqual(given.filter(g => g[0] === program), Array.from({ length: parts }, (_, i) => [program, i + 1, parts]))

  const reads = text('reads')
  const parts = JSON.parse(/^ +part: (\[.*\])$/m.exec(reads)[1])
  // The job's name, every value on its way down, and every value on its way up.
  assert.deepEqual([...reads.matchAll(/matrix\.part \}\}\/(\d+)/g)].map(m => Number(m[1])), [parts.length, parts.length, parts.length])
  assert.deepEqual(parts, parts.map((_, i) => i + 1))
})
