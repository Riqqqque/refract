// What an older player costs: sends what a 26.4.1 player was sent in a real evening through the engine for each older version, in
// a heap like the one Calcite gives a player. It says what the heap holds and has taken, and how long each packet took.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { splitFrames } from '../framing.js'
import { gameVersionOf, loadVersion } from '../versions.js'

const MB = 1048576
const mb = n => (n / MB).toFixed(1)

/** The heap after each packet and what it took: `[[used, taken, microseconds], ...]`, the first before any. */
function weigh (xlate, protocol, stream) {
  return new Promise((resolve, reject) => {
    const child = spawn(xlate, ['--server', '779', '--client', String(protocol), '--state', 'join', '--bound', 'clientbound', '--memory'], { stdio: ['pipe', 'pipe', 'pipe'] })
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
 * `times`: the visit this many times over, as one long stay. `steps`: how many of the largest steps up, and of the dearest packets, are named.
 */
export async function weighAll ({ xlate, record, clients, times = 1, steps = 6, log = () => {} }) {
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
    const named = (list, of) => list.map((r, i) => [of(r, i), i]).filter(([d]) => d > 0).sort((a, b) => b[0] - a[0]).slice(0, steps).map(([d, i]) => [d, said(i)])
    const w = {
      start: start[0],
      held: quarters(0),
      taken: quarters(1),
      micros: { ...spread(spent), all: spent.reduce((a, b) => a + b, 0), packets: spent.length },
      grew: named(packets, (r, i) => r[1] - rows[i][1]),
      dearest: named(packets, r => r[2]),
      fault: code ? `ended with ${code} ${err}` : null
    }
    all[protocol] = w
    log(`${gameVersionOf(protocol)}: ${mb(w.start)} MiB before the first packet; held ${w.held.map(mb).join(', ')} at each quarter; taken ${w.taken.map(mb).join(', ')}${w.fault ? `; ${w.fault}` : ''}`)
    log(`    a packet took ${w.micros.middle} µs in the middle, ${w.micros.p99} at the 99th of 100, ${w.micros.p999} at the 999th of 1,000, ${w.micros.longest} at most, ${(w.micros.all / 1000).toFixed(0)} ms in all`)
    for (const [d, what] of w.grew) log(`    +${mb(d)} MiB: ${what}`)
    for (const [d, what] of w.dearest) log(`    ${d} µs: ${what}`)
  }
  return all
}
