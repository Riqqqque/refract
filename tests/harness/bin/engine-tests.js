#!/usr/bin/env node
// Runs tests of the engine out of the one program that has them all (lib/test-program.js). After an edit only what has changed is
// compiled, so a test answers in some seconds, where `calx test` builds a program of its own for each file.
//
//   node tests/harness/bin/engine-tests.js                                          # all of them
//   node tests/harness/bin/engine-tests.js engine/steps/looks_test.calx engine/wire.calx
//   node tests/harness/bin/engine-tests.js engine/steps/looks_test.calx a_mob_that  # with a piece of a test's name
//
// It says what failed and where. For the calls that led there: `calx test <file> <name>`. It exits 1 when a test fails, never ends or
// never ran. QUIET is how many seconds it may say nothing, 180 without it. `ci` calls it with --confirm for a pull request: what fails
// runs once more by itself then, and that counts (docs/dev/CI.md, "The engine's tests as one program").
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { repoRoot } from '../lib/paths.js'
import { startProcess } from '../lib/proc.js'
import { calx, forAllTests } from '../lib/shared.js'
import { chosen, runAll, testProgram } from '../lib/test-program.js'

const { values: { confirm }, positionals } = parseArgs({ options: { confirm: { type: 'boolean' } }, allowPositionals: true })
// Compiling everything takes about a minute on GitHub, and no test takes half a minute.
const quiet = Number(process.env.QUIET || 180) * 1000
const root = repoRoot()
const began = Date.now()
if (!process.env.CI) os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL)
const { exe, env } = calx(root)
// `ci` has what main built, elsewhere.
if (process.env.CALX_CACHE) env.CALX_CACHE = process.env.CALX_CACHE

const into = path.join(root, 'build', 'check', 'tests')
const { program, names } = testProgram(root, into)
const files = positionals.filter(arg => arg.endsWith('.calx')).map(file => path.relative(root, path.resolve(file)).replaceAll('\\', '/'))
const pieces = positionals.filter(arg => !arg.endsWith('.calx'))
const strange = files.filter(file => !names.has(file))
const some = chosen(names, files, pieces)
if (strange.length || !some.size) {
  console.error(strange.length ? `The engine has no tests in ${strange.join(', ')}. For those of tools/ and plugin/: calx test <file>` : `No test has ${pieces.join(' or ')} in its name`)
  process.exit(2)
}

async function test (args, env) {
  let [timer, ended] = [null, true]
  const wait = () => {
    clearTimeout(timer)
    timer = setTimeout(() => { ended = false; running.kill() }, quiet)
  }
  const running = startProcess(exe, ['test', ...args], { cwd: root, env, onLine: wait })
  wait()
  await running.exited
  clearTimeout(timer)
  // What it says of the copy is of the source, line for line.
  return { said: running.lines.join('\n').replaceAll(`${into.replaceAll('\\', '/')}/`, ''), ended }
}

const { passed, all, failed } = await runAll(some, {
  together: (picks) => test(['--no-line', program, ...picks], forAllTests(env)),
  alone: confirm && ((file, tests) => test([file, ...tests], env)),
  say: (text) => console.log(text)
})
const line = `calx test: ${passed} of ${all} tests passed in ${some.size} files of the engine, as one program, ${failed.length} files failed, after ${Math.round((Date.now() - began) / 1000)} s`
console.log(failed.length && !confirm ? `${line}: ${failed.join(' ')}` : line)
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${process.env.RUNNER_OS}: ${line}\n`)
process.exitCode = failed.length || passed !== all ? 1 : 0
