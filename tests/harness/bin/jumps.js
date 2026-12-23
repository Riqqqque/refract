#!/usr/bin/env node
// A trial, never for main: how far a thread's own CPU clock jumps in a loop that does nothing but read it. What it jumps is time that
// the machine under this one took, and that a plugin's budget counts as the plugin's.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
const at = process.argv.indexOf('--log-dir')
const dir = process.argv[at + 1]
fs.mkdirSync(dir, { recursive: true })
const LOOP = `
import time, sys
cpu = time.CLOCK_THREAD_CPUTIME_ID
read = time.clock_gettime_ns
until = time.monotonic() + float(sys.argv[1])
last, wall, start = read(cpu), time.monotonic_ns(), read(cpu)
jumps = []
while True:
    now = read(cpu)
    if now - last > 1000000:
        w = time.monotonic_ns()
        jumps.append((now - last) / 1e6)
    last = now
    if now & 1023 < 4 and time.monotonic() > until: break
used = (read(cpu) - start) / 1e9
print(f"{used:.1f} s on the CPU, {len(jumps)} jumps over 1 ms, {sum(j > 3 for j in jumps)} over 3, {sum(j > 5 for j in jumps)} over 5, {sum(j > 8 for j in jumps)} over 8, the longest: " + ", ".join(f"{j:.1f}" for j in sorted(jumps, reverse=True)[:12]))
`
const lines = []
for (const [what, busy] of [['alone', 0], ['beside 4 busy ones', 4], ['beside 8 busy ones', 8]]) {
  const others = Array.from({ length: busy }, () => spawn('python3', ['-c', 'while True: pass']))
  const out = spawnSync('python3', ['-c', LOOP, '90'], { encoding: 'utf8' })
  for (const o of others) o.kill()
  lines.push(`${what}: ${out.stdout.trim()} ${out.stderr.trim()}`)
  console.log(lines.at(-1))
}
fs.writeFileSync(path.join(dir, 'jumps.txt'), lines.join('\n') + '\n')
