// Writes down what a check asks the translator (tools/xlate) and what it answers. It changes nothing for the program it is loaded into:
//
//   NODE_OPTIONS="--import=<this file as a file: address>" REFRACT_CALLS=<folder> REFRACT_XLATE=<the translator> node tests/harness/bin/tags.js ...
//
// A check reads files and answers of the translator, and nothing else. So when the same questions get the same answers byte for byte and
// the files are the same too, it comes to the same end, and need not run: `sameAnswers` of lib/again.js asks them again.
import child from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import path from 'node:path'
import { deflateRawSync } from 'node:zlib'

export const sum = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
/** What `--times` writes has microseconds and loop turns for each packet. The turns are the same every time. */
export const turnsOf = (text) => text.split('\n').map(l => l.split(' ')[1]).join(' ')
/** `args` with the name of the file that `--times` writes left out, and where that is. */
export function plainArgs (args) {
  const at = args.indexOf('--times')
  return at === -1 ? { args, times: null } : { args: args.with(at + 1, '<file>'), times: args[at + 1] }
}
/** The sum of an answer. What the check never listened to, it is given as null. */
export const answer = ({ status, stdout, stderr, times }) => sum(JSON.stringify([status, stdout && sum(stdout), stderr && sum(stderr), times === null ? null : sum(turnsOf(times))]))

const { REFRACT_CALLS: folder, REFRACT_XLATE: xlate } = process.env
if (folder && xlate) {
  const calls = []
  const problems = []
  const same = (command) => typeof command === 'string' && path.resolve(command) === path.resolve(xlate)
  const note = (given, input, said) => {
    const { args, times } = plainArgs(given)
    // Another file it writes, nobody here would compare.
    if (args.includes('--reverse-out')) problems.push('--reverse-out')
    const name = sum(input)
    const file = path.join(folder, 'inputs', name)
    if (!fs.existsSync(file)) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, deflateRawSync(input, { level: 1 })) }
    calls.push({ args, input: name, heard: ['stdout', 'stderr'].filter(s => said[s]), answer: answer({ ...said, times: times && fs.readFileSync(times, 'utf8') }) })
  }
  const { spawnSync, spawn } = child
  child.spawnSync = function (command, args, options) {
    const run = spawnSync.call(this, command, args, options)
    if (same(command) && !run.error) note(args, Buffer.from(options?.input ?? ''), run)
    return run
  }
  child.spawn = function (command, args, options) {
    const run = spawn.call(this, command, args, options)
    if (!same(command)) return run
    const [input, stdout, stderr] = [[], [], []]
    // A check may say more once it has heard the first answers. It is written down as one question, and asked at once the next time: the
    // translator takes one packet after another, and when all it says is the same, so were the first answers and what was made of them.
    for (const name of ['write', 'end']) {
      const own = run.stdin[name]
      run.stdin[name] = function (chunk, ...rest) { if (chunk && typeof chunk !== 'function') input.push(Buffer.from(chunk)); return own.call(this, chunk, ...rest) }
    }
    run.stdout?.on('data', d => stdout.push(d))
    run.stderr?.on('data', d => stderr.push(d))
    run.on('close', status => note(args, Buffer.concat(input), { status, stdout: run.stdout && Buffer.concat(stdout), stderr: run.stderr && Buffer.concat(stderr) }))
    return run
  }
  // Whoever starts it another way isn't understood here.
  for (const name of ['exec', 'execFile', 'execSync', 'execFileSync']) {
    const own = child[name]
    child[name] = function (command, ...rest) { if (String(command).includes(path.basename(xlate))) problems.push(name); return own.call(this, command, ...rest) }
  }
  syncBuiltinESMExports()
  process.on('exit', () => {
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(path.join(folder, `${process.pid}-${Date.now()}.json`), JSON.stringify({ calls, problems }))
  })
}
