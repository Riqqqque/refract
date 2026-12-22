// What a server process takes: its memory and processor time, and what its own `/profile plugins` says of Refract.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'

const MB = 1048576

/** Reads a process every `every` seconds: `{ at, private, resident, cpu }`, in MiB and seconds of processor time. */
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
  // On Linux Calcite runs the server as a process of the one that was started, so with those.
  const family = id => [id, ...fs.readFileSync(`/proc/${id}/task/${id}/children`, 'utf8').split(' ').filter(Boolean).flatMap(family)]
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
