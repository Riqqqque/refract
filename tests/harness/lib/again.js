// Whether a check has to run again after a change in the engine. It reads files and what the translator answers, and nothing else. So
// the translator is asked the same questions as the last time the check passed, which takes a fraction of the check, and when every
// answer is the same byte for byte, the check would say the same. lib/calls.js writes the questions and answers down.
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import { answer } from './calls.js'
import { sharedRoot, writeWhole } from './shared.js'

const at = (...parts) => path.join(sharedRoot(), 'again', ...parts)
/** The notes kept under `key`, the newest first: one for each state of the files and of the translator, as every branch has its own. */
function notesOf (key) {
  const dir = at(key.slice(0, 2))
  let names
  try { names = fs.readdirSync(dir).filter(n => n.startsWith(`${key}.`) && n.endsWith('.json')) } catch { return [] }
  return names.flatMap(name => {
    const file = path.join(dir, name)
    try { return [{ file, used: fs.statSync(file).mtimeMs, ...JSON.parse(fs.readFileSync(file, 'utf8')) }] } catch { return [] }
  }).sort((a, b) => b.used - a.used)
}
const inputFile = (sum) => at('inputs', sum.slice(0, 2), sum)
const sumOfFile = (file) => { try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') } catch { return null } }
/** Whether the files a check opened are what they were. Nobody edits so fast that a time and a size stay the same. */
const kept = new Map()
function sameFiles (root, files) {
  return Object.entries(files).every(([file, sum]) => {
    const whole = path.join(root, file)
    const stat = fs.statSync(whole, { throwIfNoEntry: false })
    const stamp = stat ? `${whole} ${stat.mtimeMs} ${stat.size}` : whole
    if (!kept.has(stamp)) kept.set(stamp, sumOfFile(whole))
    return kept.get(stamp) === sum
  })
}
const now = (file) => { const t = new Date(); try { fs.utimesSync(file, t, t) } catch { /* another worktree has just tidied it away */ } }

/** Where a check is to write down its questions, and the environment that makes it. */
export function noting (xlate, env) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-calls-'))
  const hooks = ['reads.js', 'calls.js'].map(name => `--import=${pathToFileURL(path.join(import.meta.dirname, name)).href}`)
  return { folder, env: { ...env, REFRACT_READS: path.join(folder, 'reads'), REFRACT_CALLS: path.join(folder, 'calls'), REFRACT_XLATE: xlate, NODE_OPTIONS: hooks.join(' ') } }
}

/**
 * Keeps what a check that passed has written down, under `key`: a sum of what it is, and of the names of the files it hangs on beside the
 * translator, so that a new one is noticed. What was in the files is among the notes, for those it opened and no others. Nothing is kept
 * of one that did something nobody understands here.
 */
export function remember (key, root, folder) {
  const read = (name) => { const dir = path.join(folder, name); return fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile()).map(e => fs.readFileSync(path.join(dir, e.name), 'utf8')) : [] }
  const notes = read('calls').map(text => JSON.parse(text))
  const calls = notes.flatMap(n => n.calls)
  if (!calls.length || notes.some(n => n.problems.length)) return false
  const opened = new Set(read('reads').flatMap(text => text.split('\n').slice(1).filter(Boolean)))
  const files = Object.fromEntries([...opened].map(file => [file, sumOfFile(path.join(root, file))]))
  for (const { input } of calls) if (fs.existsSync(inputFile(input))) now(inputFile(input)); else writeWhole(inputFile(input), fs.readFileSync(path.join(folder, 'calls', 'inputs', input)))
  const state = crypto.createHash('sha256').update(JSON.stringify([files, calls])).digest('hex').slice(0, 16)
  writeWhole(at(key.slice(0, 2), `${key}.${state}.json`), JSON.stringify({ files, calls }))
  return true
}

/** What was kept under `key` with the files as they are, whether or not the answers still are the same. A few, the newest first. */
export const asked = (key, root) => notesOf(key).filter(n => sameFiles(root, n.files) && n.calls.every(c => fs.existsSync(inputFile(c.input)))).slice(0, 5)

/** One question again. */
function ask (xlate, { args, input, heard }) {
  const file = args.includes('--times') ? path.join(os.tmpdir(), `refract-times-${process.pid}-${crypto.randomBytes(6).toString('hex')}`) : null
  return new Promise((resolve, reject) => {
    const child = spawn(xlate, args.map(a => a === '<file>' ? file : a), { stdio: 'pipe', windowsHide: true })
    const [stdout, stderr] = [[], []]
    child.stdout.on('data', d => stdout.push(d))
    child.stderr.on('data', d => stderr.push(d))
    child.stdin.on('error', () => {})
    child.on('error', reject)
    child.on('close', status => {
      let times = null
      if (file) { try { times = fs.readFileSync(file, 'utf8') } catch { times = '' } fs.rmSync(file, { force: true }) }
      resolve(answer({ status, stdout: heard.includes('stdout') ? Buffer.concat(stdout) : null, stderr: heard.includes('stderr') ? Buffer.concat(stderr) : null, times }))
    })
    child.stdin.end(inflateRawSync(fs.readFileSync(inputFile(input))))
  })
}

/** Whether `xlate` gives the answers with which the check passed some time, all of one time. */
export async function sameAnswers (key, root, xlate, atOnce = 2) {
  // Two notes ask much the same, so each question is asked once.
  const said = new Map()
  const heard = (call) => {
    const question = JSON.stringify([call.args, call.input, call.heard])
    if (!said.has(question)) { now(inputFile(call.input)); said.set(question, ask(xlate, call)) }
    return said.get(question)
  }
  for (const { file, calls } of asked(key, root)) {
    const waiting = [...calls]
    let same = true
    await Promise.all(Array.from({ length: Math.min(atOnce, waiting.length) }, async () => {
      while (same && waiting.length) { const call = waiting.shift(); if (await heard(call) !== call.answer) same = false }
    }))
    if (same) { now(file); return true }
  }
  return false
}
