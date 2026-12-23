// What a server process takes: its memory and processor time, and what its own `/profile plugins` says of Refract.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const MB = 1048576

// On Linux Calcite runs the server as a process of the one that was started, so with those.
const family = id => [id, ...fs.readFileSync(`/proc/${id}/task/${id}/children`, 'utf8').split(' ').filter(Boolean).flatMap(family)]

/**
 * Looks a thousand times a second at what a process is doing, for `seconds`, with Linux's `perf`. Leaves `perf.txt` in `dir`: the
 * share of each function, thread by thread. Gives the lines of the largest shares.
 */
export async function sampleProcess (pid, seconds, dir) {
  const data = path.join(dir, 'perf.data')
  const child = spawn('sudo', ['perf', 'record', '-q', '-e', 'cpu-clock', '-F', '997', '-p', family(pid).join(','), '-o', data, '--', 'sleep', String(seconds)], { stdio: ['ignore', 'ignore', 'inherit'] })
  await new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve) })
  const report = by => execFileSync('sudo', ['perf', 'report', '-i', data, '--stdio', '--no-children', '-s', by, '--percent-limit', '0.03'], { encoding: 'utf8', maxBuffer: 64 * MB, stdio: ['ignore', 'pipe', 'ignore'] })
  const [parts, functions] = [report('comm,dso'), report('comm,dso,symbol')]
  fs.writeFileSync(path.join(dir, 'perf.txt'), `${parts}\n${functions}`)
  execFileSync('sudo', ['rm', '-f', data])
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
