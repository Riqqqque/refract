// What an older player costs: sends what a 26.4.1 player was sent in a real evening through the engine for each older version, in
// a heap like the one Calcite gives a player. It says what the heap holds and has taken, and how long each packet took.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { splitFrames } from '../framing.js'
import { gameVersionOf, loadVersion } from '../versions.js'

const MB = 1048576
const mb = n => (n / MB).toFixed(1)

/** The heap after each packet and what it took: `[[used, taken, microseconds, turns, most held], ...]`, the first before any. */
function weigh (xlate, protocol, stream, beside = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(xlate, ['--server', '779', '--client', String(protocol), '--state', 'join', '--bound', 'clientbound', '--memory', ...beside.length ? ['--beside', beside.join(',')] : []], { stdio: ['pipe', 'pipe', 'pipe'] })
    const out = []
    let err = ''
    child.stdout.on('data', d => out.push(d))
    child.stderr.on('data', d => { err += d })
    child.stdin.on('error', () => {})
    child.on('error', reject)
    child.on('close', code => resolve({ code, err: err.slice(0, 500), rows: Buffer.concat(out).toString().trim().split('\n').map(l => l.split(' ').map(Number)) }))
    child.stdin.end(stream)
  })
}

/** The middle one, the 99th of a hundred, the 999th of a thousand and the largest. */
export function spread (list) {
  const sorted = [...list].sort((a, b) => a - b)
  const at = q => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]
  return { middle: at(0.5), p99: at(0.99), p999: at(0.999), longest: sorted.at(-1) }
}

/**
 * Weighs `record`, a file of `evening.js`, for each protocol of `clients`, one after the other, so that none waits for a processor.
 * `crowd`: that many players of these versions get every packet in turn, and the time of one of them is told beside the time alone.
 * `times`: the visit this many times over, as one long stay. `steps`: how many of the largest steps up, and of the dearest packets, are named.
 */
export async function weighAll ({ xlate, record, clients, times = 1, steps = 6, crowd = 0, log = () => {} }) {
  const once = fs.readFileSync(record)
  const frames = splitFrames(once)
  const table = loadVersion(779).protocolJson
  const mapped = state => table[state].toClient.types.packet[1][0].type[1].mappings
  const names = { configuration: mapped('configuration'), play: mapped('play') }
  const notes = record.replace(/bin$/, 'json')
  const doing = fs.existsSync(notes) ? JSON.parse(fs.readFileSync(notes)) : []
  const during = n => doing.findLast(([from]) => from <= n)?.[1] ?? ''
  // The play packets again: the whole visit but its configuration, which ends with `finish_configuration`.
  const finish = Number(Object.keys(names.configuration).find(k => names.configuration[k] === 'finish_configuration'))
  const begins = frames.findIndex(f => f.id === finish && f.payload.length === 1) + 1
  const stream = Buffer.concat([once, ...Array(times - 1).fill(once.subarray(frames[begins].offset))])
  const frameAt = i => frames[i < frames.length ? i : begins + (i - frames.length) % (frames.length - begins)]
  const said = i => { const f = frameAt(i); return `${names[i < begins ? 'configuration' : 'play']['0x' + f.id.toString(16).padStart(2, '0')] ?? f.id} of ${f.payload.length} bytes, ${during(i)}` }
  log(`${frames.length} packets, ${mb(once.length)} MiB, ${doing.length} activities`)
  const all = {}
  for (const protocol of clients) {
    const { code, err, rows } = await weigh(path.resolve(xlate), protocol, stream)
    const [start, ...packets] = rows
    const quarters = k => [1, 2, 3, 4].map(q => rows[Math.min(rows.length - 1, Math.floor(rows.length * q / 4))][k])
    const spent = packets.map(r => r[2])
    const turns = packets.map(r => r[3])
    const sum = list => list.reduce((a, b) => a + b, 0)
    const named = (list, of) => list.map((r, i) => [of(r, i), i]).filter(([d]) => d > 0).sort((a, b) => b[0] - a[0]).slice(0, steps).map(([d, i]) => [d, said(i)])
    const w = {
      start: start[0],
      held: quarters(0),
      taken: quarters(1),
      most: rows.at(-1)[4],
      takenAtStart: start[1],
      micros: { ...spread(spent), all: sum(spent), packets: spent.length },
      turns: { ...spread(turns), all: sum(turns) },
      grew: named(packets, (r, i) => r[1] - rows[i][1]),
      dearest: named(packets, r => r[2]),
      fault: code ? `ended with ${code} ${err}` : null
    }
    all[protocol] = w
    if (crowd) {
      const others = Array.from({ length: crowd - 1 }, (_, i) => clients[(clients.indexOf(protocol) + 1 + i) % clients.length])
      const there = (await weigh(path.resolve(xlate), protocol, stream, others)).rows.slice(1).map(r => r[2])
      w.crowd = { players: crowd, ...spread(there), all: sum(there) }
    }
    log(`${gameVersionOf(protocol)}: ${mb(w.start)} MiB before the first packet, with ${mb(w.takenAtStart)} taken; held ${w.held.map(mb).join(', ')} at each quarter, ${mb(w.most)} at most; taken ${w.taken.map(mb).join(', ')}${w.fault ? `; ${w.fault}` : ''}`)
    log(`    a packet took ${w.micros.middle} µs in the middle, ${w.micros.p99} at the 99th of 100, ${w.micros.p999} at the 999th of 1,000, ${w.micros.longest} at most, ${(w.micros.all / 1000).toFixed(0)} ms in all`)
    if (w.crowd) log(`    among ${crowd} players ${w.crowd.middle} µs, ${w.crowd.p99}, ${w.crowd.p999} and ${w.crowd.longest}, ${(w.crowd.all / 1000).toFixed(0)} ms in all: ${(w.crowd.all / w.micros.all).toFixed(1)} times as long as alone`)
    if (w.turns.all) log(`    in loop turns ${w.turns.middle}, ${w.turns.p99}, ${w.turns.p999} and ${w.turns.longest}, ${(w.turns.all / 1e6).toFixed(1)} million in all`)
    for (const [d, what] of w.grew) log(`    +${mb(d)} MiB: ${what}`)
    for (const [d, what] of w.dearest) log(`    ${d} µs: ${what}`)
  }
  return all
}

/** Where the engine spends its time with `crowd` players of these versions in turn, by Linux's `perf`: `[[percent, function], ...]`. */
export function sampleCrowd ({ xlate, record, clients, crowd, top = 60, log = () => {} }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-sample-'))
  try {
    const data = path.join(dir, 'data')
    const others = Array.from({ length: crowd - 1 }, (_, i) => clients[(1 + i) % clients.length])
    execFileSync('sudo', ['perf', 'record', '-q', '-e', 'cpu-clock', '-F', '4999', '-o', data, '--', path.resolve(xlate), '--server', '779', '--client', String(clients[0]), '--state', 'join', '--bound', 'clientbound', '--memory', '--beside', others.join(',')], { input: fs.readFileSync(record), stdio: ['pipe', 'ignore', 'inherit'] })
    const rows = execFileSync('sudo', ['perf', 'report', '-i', data, '--stdio', '--no-children', '-s', 'symbol', '--percent-limit', '0.05'], { encoding: 'utf8', maxBuffer: 2 ** 26, stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\n').map(l => /^\s+([\d.]+)%\s+\[.\] (\S+)/.exec(l)).filter(Boolean).map(([, share, name]) => [Number(share), name])
    execFileSync('sudo', ['rm', '-f', data])
    log(`where the time goes with ${crowd} players in turn:`)
    for (const [share, name] of rows.slice(0, top)) log(`    ${share.toFixed(1).padStart(5)} %  ${name}`)
    return rows
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}

/**
 * Which functions the engine spends its work in for each protocol, in instructions that valgrind counts: the same on every
 * machine and every time, unlike time. `own` is what a function did itself, `with` what it did with all it called, and
 * `callers` who asked the dearest ones for it, with how often each did.
 */
export function countInstructions ({ xlate, record, clients, packets = 20000, top = 30, log = () => {} }) {
  const once = fs.readFileSync(record)
  const frames = splitFrames(once)
  const input = once.subarray(0, frames[Math.min(packets, frames.length) - 1].offset)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-count-'))
  const all = {}
  try {
    for (const protocol of clients) {
      const file = path.join(dir, String(protocol))
      const run = spawnSync('valgrind', ['--tool=callgrind', `--callgrind-out-file=${file}`, path.resolve(xlate), '--server', '779', '--client', String(protocol), '--state', 'join', '--bound', 'clientbound'], { input, maxBuffer: 2 ** 31 - 1 })
      const total = Number(/Collected : (\d+)/.exec(String(run.stderr))?.[1])
      if (!total) throw new Error(`valgrind said: ${String(run.error ?? run.stderr).slice(-600)}`)
      const annotate = (...options) => execFileSync('callgrind_annotate', ['--auto=no', '--threshold=100', ...options, file], { encoding: 'utf8', maxBuffer: 2 ** 30 }).split('\n')
      const table = inclusive => annotate(`--inclusive=${inclusive}`)
        .map(l => /^\s*([\d,]+) \([\s\d.]+%\)\s+(?:\S*:)?(.+?)(?: \[.*\])?$/.exec(l)).filter(Boolean).map(([, n, name]) => [Number(n.replaceAll(',', '')), name]).filter(([, name]) => name !== 'PROGRAM TOTALS')
      const own = table('no').slice(0, 200)
      all[protocol] = { total, own, with: table('yes').slice(0, 200), callers: callersOf(annotate('--tree=caller'), new Set(own.slice(0, 16).map(([, name]) => name))) }
      log(`${gameVersionOf(protocol)}: ${(total / 1e6).toFixed(0)} million instructions for ${Math.min(packets, frames.length)} packets`)
      for (const [n, name] of all[protocol].own.slice(0, top)) log(`    ${(100 * n / total).toFixed(1).padStart(5)} %  ${name}`)
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  return all
}

/** Who calls each of `names`, from what callgrind_annotate writes with `--tree=caller`: the callers first, marked `<`, then the function, marked `*`. */
export function callersOf (lines, names) {
  const callers = {}
  let above = []
  for (const line of lines) {
    const m = /^\s*([\d,]+) \([\s\d.]+%\)\s+([<*>])\s+(?:\S*:)?(.+?)(?: \(([\d,]+)x\))?(?: \[.*\])?$/.exec(line)
    if (!m) { above = []; continue }
    const [, cost, mark, name, times] = m
    if (mark === '<') above.push([Number(cost.replaceAll(',', '')), Number((times ?? '0').replaceAll(',', '')), name])
    if (mark === '*' && names.has(name)) callers[name] = above.sort((a, b) => b[0] - a[0]).slice(0, 24)
    if (mark !== '<') above = []
  }
  return callers
}
