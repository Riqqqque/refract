// What a server process takes: its memory and processor time, and what its own `/profile plugins` says of Refract.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const MB = 1048576

// On Linux Calcite runs the server as a process of the one that was started, so with those.
const family = id => [id, ...fs.readFileSync(`/proc/${id}/task/${id}/children`, 'utf8').split(' ').filter(Boolean).flatMap(family)]

const serverThread = pid => family(pid).flatMap(id => fs.readdirSync(`/proc/${id}/task`).filter(t => { try { return fs.readFileSync(`/proc/${id}/task/${t}/comm`, 'utf8').trim() === 'Server thread' } catch { return false } })).join(',')

/** Measuring only: what the server's thread did in each long call that the trial Calcite named. */
export async function longCalls (dir, text) {
  const data = path.join(dir, 'perf.data')
  const calls = text.filter(l => l.includes('s8call ')).map(l => {
    const n = k => Number(new RegExp(`${k} (-?\\d+)`).exec(l)?.[1])
    const [, at, wall] = /s8call (\d+) (\d+)/.exec(l).map(Number)
    const target = BigInt(/target (\d+)/.exec(l)[1])
    return { at, wall, cpu: n('cpu'), before: n('before'), in: n('in'), target: target.toString(16), len: n('len'), out: n('out'), faults: /faults ([\d ]+) waits ([\d ]+) con/.exec(l).slice(1), con: n('con'), samples: 0, top: {}, stacks: {} }
  }).sort((a, b) => a.at - b.at)
  const lines = [`${calls.length} calls over 3 ms`]
  if (fs.existsSync(data)) {
    const child = spawn('sudo', ['perf', 'script', '-i', data, '--ns', '-F', 'time,ip,sym'], { stdio: ['ignore', 'pipe', 'ignore'] })
    let [from, to, rest, now, stack] = [Infinity, 0, '', null, []]
    const done = () => {
      if (now === null || !stack.length) return
      let [lo, hi] = [0, calls.length]
      while (lo < hi) { const mid = (lo + hi) >> 1; if (calls[mid].at <= now) lo = mid + 1; else hi = mid }
      const c = [calls[lo - 1], calls[lo - 2]].find(c => c && c.at <= now && now <= c.at + c.wall)
      if (!c) return
      c.samples++
      c.top[stack[0]] = (c.top[stack[0]] ?? 0) + 1
      const s = stack.slice(0, 14).join(' < ')
      c.stacks[s] = (c.stacks[s] ?? 0) + 1
    }
    for await (const d of child.stdout) {
      const all = (rest + d).split('\n')
      rest = all.pop()
      for (const l of all) {
        const head = /^\s*(\d+)\.(\d{9}):/.exec(l)
        if (head) { done(); now = Number(head[1]) * 1e9 + Number(head[2]); from = Math.min(from, now); to = Math.max(to, now); stack = []; const more = l.slice(head[0].length).trim(); if (more) stack.push(more.replace(/^[0-9a-f]+ /, '')) } else if (l.trim()) stack.push(l.trim().replace(/^[0-9a-f]+ /, ''))
      }
    }
    done()
    lines.push(`sampled ${((to - from) / 1e9).toFixed(0)} s`)
    for (const c of calls) c.sampled = c.at >= from && c.at + c.wall <= to
    execFileSync('sudo', ['rm', '-f', data])
  }
  const kinds = {}
  for (const c of calls) (kinds[c.target] ??= []).push(c.wall / 1e6)
  for (const [k, l] of Object.entries(kinds).sort((a, b) => b[1].length - a[1].length).slice(0, 25)) lines.push(`  target ${k}: ${l.length} calls, the longest ${Math.max(...l).toFixed(1)} ms`)
  for (const c of [...calls].sort((a, b) => b.wall - a.wall).slice(0, 40)) {
    const best = o => Object.entries(o).sort((a, b) => b[1] - a[1])
    lines.push(`${(c.wall / 1e6).toFixed(1)} ms, cpu ${(c.cpu / 1e6).toFixed(1)}, before it ${(c.before / 1e6).toFixed(2)}, in it ${(c.in / 1e6).toFixed(1)}; target ${c.target}, ${c.len} bytes in, ${c.out} packets out, faults ${c.faults[0]}, waits ${c.faults[1]}, con ${c.con}, at ${(c.at / 1e9).toFixed(3)}; ${c.sampled ? `${c.samples} samples of ${(c.wall / 250000).toFixed(0)}` : 'not sampled'}: ${best(c.top).slice(0, 8).map(([f, n]) => `${f} ${n}`).join(', ')}`)
    for (const [s, n] of best(c.stacks).slice(0, 3)) lines.push(`      ${n}x ${s}`)
  }
  fs.writeFileSync(path.join(dir, 'long.txt'), lines.join('\n'))
  return lines
}

/**
 * Looks a thousand times a second at what a process is doing, for `seconds`, with Linux's `perf`. Leaves `perf.txt` in `dir`: the
 * share of each function, thread by thread. Gives the lines of the largest shares.
 */
export async function sampleProcess (pid, seconds, dir) {
  const data = path.join(dir, 'perf.data')
  const child = spawn('sudo', ['perf', 'record', '-q', '-k', 'mono', '-g', '-e', 'cpu-clock', '-F', '3999', '-t', serverThread(pid), '-o', data, '--', 'sleep', String(seconds)], { stdio: ['ignore', 'ignore', 'inherit'] })
  await new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve) })
  const report = by => execFileSync('sudo', ['perf', 'report', '-i', data, '--stdio', '--no-children', '-s', by, '--percent-limit', '0.03', '-g', 'none'], { encoding: 'utf8', maxBuffer: 64 * MB, stdio: ['ignore', 'pipe', 'ignore'] })
  const [parts, functions] = [report('comm,dso'), report('comm,dso,symbol')]
  fs.writeFileSync(path.join(dir, 'perf.txt'), `${parts}\n${functions}`)
  const rows = (text, n) => text.split('\n').filter(l => /^\s+[\d.]+%/.test(l)).slice(0, n).map(l => l.trimEnd())
  return [...rows(parts, 12), '', ...rows(functions, 70)]
}

/**
 * What each kind of thread of a process has had since it started, on Linux: `{ name: [ran, waited] }` in milliseconds. A thread waits
 * when it has work and every processor is taken, here also by the players' own processes.
 */
export function threadTimes (pid) {
  const times = {}
  for (const id of family(pid)) {
    for (const task of fs.readdirSync(`/proc/${id}/task`)) {
      try {
        const name = fs.readFileSync(`/proc/${id}/task/${task}/comm`, 'utf8').trim()
        const [ran, waited] = fs.readFileSync(`/proc/${id}/task/${task}/schedstat`, 'utf8').split(' ').map(ns => Number(ns) / 1e6)
        const sum = times[name] ??= [0, 0]
        sum[0] += ran
        sum[1] += waited
      } catch {} // It ended meanwhile.
    }
  }
  return times
}

/** Reads a process every `every` seconds: `{ at, private, resident, cpu }`, in MiB and seconds of processor time, and on Linux `threads`. */
export function watchProcess (pid, every, got) {
  if (process.platform === 'win32') {
    const script = `while ($true) { $p = Get-Process -Id ${pid} -ErrorAction Stop; [Console]::Out.WriteLine("$($p.PrivateMemorySize64) $($p.WorkingSet64) $($p.TotalProcessorTime.TotalSeconds.ToString([Globalization.CultureInfo]::InvariantCulture))"); Start-Sleep -Seconds ${every} }`
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    let rest = ''
    child.stdout.on('data', d => {
      const lines = (rest + d).split(/\r?\n/)
      rest = lines.pop()
      for (const l of lines) { const [a, b, c] = l.split(' ').map(Number); if (c >= 0) got({ at: Date.now(), private: a / MB, resident: b / MB, cpu: c }) }
    })
    return () => child.kill()
  }
  const field = (text, name) => Number(new RegExp(`${name}:\\s+(\\d+)`).exec(text)?.[1] ?? 0) / 1024
  const read = () => {
    const sum = { at: Date.now(), private: 0, resident: 0, cpu: 0 }
    try {
      for (const id of family(pid)) {
        const status = fs.readFileSync(`/proc/${id}/status`, 'utf8')
        const stat = fs.readFileSync(`/proc/${id}/stat`, 'utf8').split(') ')[1].split(' ')
        sum.private += field(status, 'RssAnon') + field(status, 'VmSwap')
        sum.resident += field(status, 'VmRSS')
        sum.cpu += (Number(stat[11]) + Number(stat[12])) / 100
      }
      sum.threads = threadTimes(pid)
      got(sum)
    } catch {}
  }
  const timer = setInterval(read, every * 1000)
  return () => clearInterval(timer)
}

/** The whole machine's load since the last call, from 0 to 1. */
export function machineLoad () {
  let before = os.cpus()
  return () => {
    const now = os.cpus()
    let busy = 0
    let all = 0
    now.forEach((c, i) => {
      const was = before[i].times
      const total = Object.keys(c.times).reduce((n, k) => n + c.times[k] - was[k], 0)
      all += total
      busy += total - (c.times.idle - was.idle)
    })
    before = now
    return all ? busy / all : 0
  }
}
