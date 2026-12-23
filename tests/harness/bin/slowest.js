// The slowest call of the engine for each client version, with what a large server sends and what a player
// with large stacks sends back. Calcite ends a
// player's connection when one packet takes a plugin more than 20 ms, and a server owner's processor may be
// half as fast as this one. "The slowest call" in docs/dev/TESTING.md.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { largeClient } from '../lib/large-client.js'
import { both } from '../lib/item-sweep.js'
import { encodeVarInt as varint, splitFrames } from '../lib/framing.js'
import { largeServer } from '../lib/large-server.js'
import { ownTemp } from '../lib/own-temp.js'
import { packetTable, serializePacket } from '../lib/protocol.js'
import { PACK, PACK_URL, town } from '../lib/town.js'
import { gameVersionOf, loadVersion, PROTOCOLS, toProtocol } from '../lib/versions.js'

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
// What a client is sent as soon as it says that it has the pack with the newer textures. Many of them say so at once after a restart.
const DRESSED = { turns: 700, ms: 1.5 }
const KNOWN = { 'a chest with 27 Chinese books of 50 pages': { turns: 5200, ms: 7 } }

// A player's heap gives nothing back before they leave, so what it takes has to stop growing. In MiB, from the 40th chunk of a walk to
// the 160th.
const GROWTH = 1
// Nothing else comes as often and is as large as a chunk, so on a server with many players this is where the time goes. In thousands of
// turns, for a chunk of the walk. Up to 1.15.2 the blocks of a chunk are packed anew one by one.
const chunkLimit = protocol => protocol < 735 ? 280 : 65

// A sprint through a town of newer blocks, by a player whose pack lays displays over them: the nearest thousand change with every block they
// go. In thousands of turns for each tick. It was 150 before the displays went past the steps (`engine/alike.calx`).
const SPRINT = 20

const { join, cases, stay } = largeServer()
const walk = [...join, ...stay(160)]
const input = Buffer.concat([...join, ...cases.flatMap(c => c.frames)])
ownTemp()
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
  return [...await login(protocol), ...await dressed(protocol), { name: 'the join itself', often: false, spent: Math.max(...spent.slice(0, join.length)) }, ...rows, ...theirs]
}

// The join of a player whose game takes the pack. The world is kept back until it says that it has it, and what waits goes a few packets at a time. 26.4 knows
// every block of 26.4.1 and gets none.
async function dressed (protocol) {
  if (protocol === 778) return []
  const [newest, own] = [loadVersion(779), loadVersion(protocol)]
  const down = (name, fields) => [0, serializePacket(newest, 'play', 'toClient', name, fields)]
  const packets = splitFrames(Buffer.concat(join)).map(f => [0, f.payload])
  const finish = varint(packetTable(newest, 'configuration', 'toClient').byName.get('finish_configuration'))
  const at = packets.findIndex(([, p]) => finish.equals(p))
  if (protocol >= 764) packets.splice(at + 1, 0, [1, varint(packetTable(own, 'configuration', 'toServer').byName.get('finish_configuration'))])
  packets.push(down('chunk_batch_start', {}))
  const answer = packets.length
  for (const result of [3, 0]) packets.push([1, serializePacket(own, 'play', 'toServer', 'resource_pack_receive', { hash: '0'.repeat(40), uuid: PACK, result })])
  for (let i = 0; i < 200; i++) packets.push(down('keep_alive', { keepAliveId: [0, i] }))
  const spent = await spentOn(protocol, 'both', Buffer.concat(packets.map(([way, p]) => both(way, p))), ['--pack', PACK_URL, '--settings', 'newer_textures_1_8 = true'])
  if (!ms && Math.max(...spent.slice(answer)) < 50) throw new Error(`${protocol}: nothing waited for the answer about the pack`)
  return [{ name: 'the join of a player who takes the pack', dressed: true, spent: Math.max(...spent.slice(answer)) }]
}

// The calls of a player who comes to a town and walks through it, and what the walk takes for each tick. Nothing where no block has displays.
async function visit (protocol) {
  const there = town(protocol)
  if (!there) return null
  const spent = await spentOn(protocol, 'both', there.input, ['--pack', PACK_URL])
  const { from, to } = there.parts.find(p => p.name === 'a walk')
  const each = spent.slice(from, to).reduce((a, b) => a + b, 0) / there.ticks
  if (!ms && each < 2) throw new Error(`${protocol}: the town has no displays, a tick of the walk takes ${each}k turns`)
  return { each, rows: there.parts.map(({ name, from, to }) => ({ name: `a town of newer blocks: ${name}`, often: name !== 'the town comes', spent: Math.max(...spent.slice(from, to)) })) }
}

// How much more a player's heap has taken after 160 new chunks than after 40, how much it has then, and what the dearest of them took.
function heap (protocol) {
  return new Promise((resolve, reject) => {
    const child = spawn(xlate, ['--server', '779', '--client', String(protocol), '--state', 'join', '--bound', 'clientbound', '--memory'], { stdio: ['pipe', 'pipe', 'pipe'] })
    let [said, problems] = ['', '']
    child.stdout.on('data', d => { said += d })
    child.stderr.on('data', d => { problems += d })
    child.on('error', reject)
    child.stdin.on('error', () => {})
    child.on('close', code => {
      const rows = said.trim().split('\n').map(l => l.split(' ').map(Number))
      const taken = rows.map(r => r[1] / 1048576)
      if (code || taken.length !== walk.length + 1) return reject(new Error(`${protocol}: the walk ended with ${code} after ${taken.length - 1} of ${walk.length} packets: ${problems.slice(0, 400)}`))
      const chunk = Math.max(...rows.slice(join.length + 1).map(r => r[3])) / 1000
      resolve({ grew: taken.at(-1) - taken[join.length + 80], taken: taken.at(-1), chunk })
    })
    child.stdin.end(Buffer.concat(walk))
  })
}

const queue = (clients.length ? clients.map(toProtocol) : PROTOCOLS).filter(p => p < 779)
const results = new Map()
const heaps = new Map()
const visits = new Map()
const waiting = [...queue]
try {
  await Promise.all(Array.from({ length: ms ? 1 : Math.min(4, os.availableParallelism()) }, async () => {
    for (let next; (next = waiting.shift()) !== undefined;) {
      const seen = await visit(next)
      if (seen) visits.set(next, seen.each)
      results.set(next, [...await measure(next), ...seen?.rows ?? []])
      if (!ms) heaps.set(next, await heap(next))
    }
  }))
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}

const show = n => ms ? `${n.toFixed(1)} ms` : `${Math.round(n)}k turns`
let over = 0
for (const protocol of queue) {
  const rows = results.get(protocol).sort((a, b) => b.spent - a.spent)
  console.log(`${gameVersionOf(protocol)} (${protocol}): ${show(rows[0].spent)}, ${rows[0].name}${heaps.has(protocol) ? `; a heap of ${heaps.get(protocol).taken} MiB after 160 chunks of at most ${show(heaps.get(protocol).chunk)}` : ''}${visits.has(protocol) ? `; ${ms ? `${visits.get(protocol).toFixed(3)} ms` : show(visits.get(protocol))} a tick in a town of newer blocks` : ''}`)
  if (all) for (const r of rows.slice(1)) console.log(`    ${show(r.spent)}, ${r.name}`)
  for (const r of rows) {
    const limit = (KNOWN[r.name] ?? (r.login ? LOGIN : r.dressed ? DRESSED : r.often ? OFTEN : LIMIT))[ms ? 'ms' : 'turns']
    if (r.spent <= limit) continue
    over++
    console.error(`  TOO SLOW ${gameVersionOf(protocol)}: ${r.name} takes ${show(r.spent)}, and the limit is ${show(limit)}`)
  }
}
for (const [protocol, { grew, taken, chunk }] of heaps) {
  if (chunk > chunkLimit(protocol)) {
    over++
    console.error(`  TOO SLOW ${gameVersionOf(protocol)}: a chunk of the walk takes ${show(chunk)}, and the limit is ${chunkLimit(protocol)}k turns`)
  }
  if (grew <= GROWTH) continue
  over++
  console.error(`  KEEPS GROWING ${gameVersionOf(protocol)}: the heap took ${grew} MiB more from the 40th chunk to the 160th and has ${taken}, and the limit is ${GROWTH}`)
}
for (const [protocol, each] of visits) {
  if (ms || each <= SPRINT) continue
  over++
  console.error(`  TOO SLOW ${gameVersionOf(protocol)}: a tick of a sprint through a town of newer blocks takes ${show(each)}, and the limit is ${SPRINT}k turns`)
}
if (over) process.exitCode = 1
