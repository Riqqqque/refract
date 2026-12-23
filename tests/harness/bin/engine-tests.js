#!/usr/bin/env node
// Runs the engine's tests as one program (lib/test-program.js), and what fails there once more by itself. `ci` does it for a pull
// request: docs/dev/CI.md, "The engine's tests as one program". While you work, check.js does it for you.
//
//   node tests/harness/bin/engine-tests.js                               # all of them
//   node tests/harness/bin/engine-tests.js engine/steps/looks_test.calx engine/wire.calx
//
// It exits 1 when a test fails, never ends or never ran. QUIET is how many seconds it may say nothing, 180 without it.
import fs from 'node:fs'
import path from 'node:path'
import { repoRoot } from '../lib/paths.js'
import { startProcess } from '../lib/proc.js'
import { calx, forAllTests } from '../lib/shared.js'
import { runAll, testProgram } from '../lib/test-program.js'

// Compiling everything takes about a minute on GitHub, and no test takes half a minute.
const quiet = Number(process.env.QUIET || 180) * 1000
const root = repoRoot()
const began = Date.now()
const { exe, env } = calx(root)
// `ci` has what main built, elsewhere.
if (process.env.CALX_CACHE) env.CALX_CACHE = process.env.CALX_CACHE

const into = path.join(root, 'build', 'check', 'tests')
const { program, names } = testProgram(root, into)
const files = process.argv.length > 2 ? process.argv.slice(2) : [...names.keys()]
const strange = files.filter(file => !names.has(file))
if (strange.length) {
  console.error(`::error::The engine has no tests in ${strange.join(', ')}`)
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

const say = (text) => console.log(text)
const { passed, all, failed } = await runAll(new Map([...names].filter(([file]) => files.includes(file))), {
  together: (picks) => test(['--no-line', program, ...picks], forAllTests(env)),
  alone: (file, tests) => test([file, ...tests], env),
  say
})
const line = `calx test: ${passed} of ${all} tests passed in ${files.length} files of the engine, as one program, ${failed.length} files failed, after ${Math.round((Date.now() - began) / 1000)} s`
say(line)
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${process.env.RUNNER_OS}: ${line}\n`)
process.exitCode = failed.length || passed !== all ? 1 : 0
