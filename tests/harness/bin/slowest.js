// The slowest call of the engine for each client version, with what a large server sends and what a player
// with large stacks sends back. Calcite ends a
// player's connection when one packet takes a plugin more than 20 ms, and a server owner's processor may be
// half as fast as this one. "The slowest call" in docs/dev/TESTING.md.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { largeClient } from '../lib/large-client.js'
import { largeServer } from '../lib/large-server.js'
import { gameVersionOf, PROTOCOLS, toProtocol } from '../lib/versions.js'

const USAGE = 'usage: slowest.js path/to/xlate [--ms] [--all] [clients ...]\n  xlate has to be built with calx build --release --fuel\n  --ms   go by the processor time instead of loop turns, the least of three runs\n  --all  print every case, not just the slowest'
const args = process.argv.slice(2)
const flag = name => args.includes(name) && !!args.splice(args.indexOf(name), 1)
const [ms, all] = [flag('--ms'), flag('--all')]
const [xlate, ...clients] = args
if (!xlate) throw new Error(USAGE)

// Calcite also ends a call after 20 million loop turns, which are the same on every machine. A fifth of that
// is the limit here, and took 2 to 7 ms where it was set. What comes many times a minute has less.
const LIMIT = { turns: 4000, ms: 5 }
const OFTEN = { turns: 1600, ms: 2 }
// Above the limit and known to be, with one of their own: the most a chest of books can hold, copied 50 times.
// Every player has a login of their own, and nobody gets in without it: a call of it that runs over throws out all who come.
const LOGIN = { turns: 2000, ms: 3 }
const KNOWN = { 'a chest with 27 Chinese books of 50 pages': { turns: 5200, ms: 7 } }

const { join, cases } = largeServer()
const input = Buffer.concat([...join, ...cases.flatMap(c => c.frames)])
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-slowest-'))

function run (protocol, bound, sent, more) {
  const file = path.join(dir, `${protocol}`)
  return new Promise((resolve, reject) => {
    const child = spawn(xlate, ['--server', '779', '--client', String(protocol), '--state', 'join', '--bound', bound, '--times', file, ...more], { stdio: ['pipe', 'ignore', 'pipe'] })
    let problems = ''
    child.stderr.on('data', d => { problems += d })
    child.on('error', reject)
    child.stdin.on('error', () => {})
    child.on('close', () => {
      const failed = problems.split('\n').find(l => /"kind":"(handler_failed|bad_input|chain|usage)"/.test(l))
      if (failed) return reject(new Error(`${protocol}: ${failed.slice(0, 400)}`))
      resolve(fs.readFileSync(file, 'utf8').trim().split('\n').map(l => l.split(' ').map(Number)))
    })
    child.stdin.end(sent)
  })
}

// What each packet of `sent` took.
async function spentOn (protocol, bound, sent, more = []) {
  const runs = [await run(protocol, bound, sent, more)]
  if (ms) runs.push(await run(protocol, bound, sent, more), await run(protocol, bound, sent, more))
  const spent = runs[0].map(([, turns], i) => ms ? Math.min(...runs.map(r => r[i][0])) / 1000 : turns / 1000)
  if (!ms && !spent.some(t => t)) throw new Error('xlate counts no loop turns: build it with calx build --release --fuel')
  return spent
}

// The calls that set a player's translator up, on a server that compresses what it sends and on one that doesn't.
async function login (protocol) {
  const rows = []
  for (const [kind, calls] of [['compressed', ['compression', 'success', 'the first call after it']], ['plain', ['success', 'the first call after it']]]) {
    const spent = await spentOn(protocol, 'clientbound', Buffer.alloc(0), ['--login', kind])
    if (spent.length !== calls.length) throw new Error(`${protocol}: a ${kind} login has ${spent.length} calls`)
    calls.forEach((name, i) => rows.push({ name: `the login, ${kind}: ${name}`, login: true, spent: spent[i] }))
  }
  return rows
}

async function measure (protocol) {
  const spent = await spentOn(protocol, 'clientbound', input)
  let at = join.length
  const rows = cases.map(({ name, often, frames }) => ({ name, often, spent: Math.max(...spent.slice(at, at += frames.length)) }))
  const client = largeClient(xlate, protocol)
  const taken = await spentOn(protocol, 'both', client.input)
  const theirs = client.cases.map(({ name, often, at: nr }) => ({ name: `from the player: ${name}`, often, spent: taken[nr] }))
  return [...await login(protocol), { name: 'the join itself', often: false, spent: Math.max(...spent.slice(0, join.length)) }, ...rows, ...theirs]
}

const queue = (clients.length ? clients.map(toProtocol) : PROTOCOLS).filter(p => p < 779)
const results = new Map()
const waiting = [...queue]
try {
  await Promise.all(Array.from({ length: ms ? 1 : Math.min(4, os.availableParallelism()) }, async () => {
    for (let next; (next = waiting.shift()) !== undefined;) results.set(next, await measure(next))
  }))
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}

const show = n => ms ? `${n.toFixed(1)} ms` : `${Math.round(n)}k turns`
let over = 0
for (const protocol of queue) {
  const rows = results.get(protocol).sort((a, b) => b.spent - a.spent)
  console.log(`${gameVersionOf(protocol)} (${protocol}): ${show(rows[0].spent)}, ${rows[0].name}`)
  if (all) for (const r of rows.slice(1)) console.log(`    ${show(r.spent)}, ${r.name}`)
  for (const r of rows) {
    const limit = (KNOWN[r.name] ?? (r.login ? LOGIN : r.often ? OFTEN : LIMIT))[ms ? 'ms' : 'turns']
    if (r.spent <= limit) continue
    over++
    console.error(`  TOO SLOW ${gameVersionOf(protocol)}: ${r.name} takes ${show(r.spent)}, and the limit is ${show(limit)}`)
  }
}
if (over) process.exitCode = 1
