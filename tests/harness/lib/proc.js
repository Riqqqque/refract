// Child processes that never outlive the harness: each one is killed, with its children, when
// the harness exits, is interrupted, or throws.

import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'

const live = new Set()
const cleanups = new Set()
const last = []
let hooked = false

/** So much may a program write, in bytes. The longest log of a test is a few MB, and one that never ended wrote 54 GB in three minutes. */
const MOST = 256 * 1024 * 1024

/**
 * Registers an async cleanup (stop a server, remove its folder) to run if the harness is
 * interrupted. Returns a function that unregisters it.
 */
export function onCleanup (fn) {
  hook()
  cleanups.add(fn)
  return () => cleanups.delete(fn)
}

/** What is to be done at the very end, when nothing this program started runs any more. It has no time for promises. */
export function atTheEnd (fn) {
  hook()
  last.push(fn)
}

/** Ends processes with all they have started. On Windows each call takes a good part of a second on a busy machine, so give it all at once. */
export function killTrees (children) {
  const there = [...children].filter(child => child.exitCode === null && child.signalCode === null && child.pid !== undefined)
  if (process.platform === 'win32') {
    if (there.length) spawnSync('taskkill', [...there.flatMap(child => ['/pid', String(child.pid)]), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
  } else {
    for (const child of there) try { process.kill(-child.pid, 'SIGKILL') } catch { try { child.kill('SIGKILL') } catch {} }
  }
}
const killTree = (child) => killTrees([child])

function hook () {
  if (hooked) return
  hooked = true
  process.on('exit', () => { killTrees(live); for (const fn of last) fn() })
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, async () => {
      process.stderr.write(`[harness] ${sig}: cleaning up\n`)
      const all = Promise.allSettled([...cleanups].map(f => f()))
      await Promise.race([all, new Promise(resolve => setTimeout(resolve, 20000))])
      killTrees(live)
      process.exit(130)
    })
  }
}

/**
 * A file for what goes on in a run, a line at a time. After `most` bytes it says that it is full, and takes no more, so that something
 * that never ends doesn't fill the disk.
 */
export function limitedLog (file, most = MOST) {
  let [fd, left] = [fs.openSync(file, 'w'), most]
  return {
    line (text) {
      if (fd === null || left < 0) return
      left -= Buffer.byteLength(text) + 1
      fs.writeSync(fd, left < 0 ? `[harness] more than ${most} bytes: the rest isn't written down\n` : `${text}\n`)
    },
    close () {
      if (fd !== null) try { fs.closeSync(fd) } catch {}
      fd = null
    }
  }
}

/**
 * Starts a process with its output captured line by line to `logFile` (and to `onLine`). One that writes more than `most` bytes is ended,
 * and so is one that
 * says nothing for `silent` milliseconds. The last of `lines` says so then.
 * Returns `{ child, exited, lines, kill(), stop(graceMs, gentle) }`. `exited` resolves to
 * `{ code, signal }` once the log is complete.
 */
export function startProcess (cmd, args, { cwd, env, logFile, onLine, label = cmd, most = MOST, silent = 0 } = {}) {
  hook()
  const log = logFile ? fs.createWriteStream(logFile, { flags: 'a' }) : null
  const child = spawn(cmd, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
    windowsHide: true
  })
  live.add(child)
  const lines = []
  const write = (text) => { if (log && !log.writableEnded) log.write(text) }
  let left = most
  let why = null
  let timer = null
  /** Ends it, and says why where its last words are looked for. */
  const giveUp = (reason) => { why ??= `[harness] ${label} ${reason} and was ended`; clearTimeout(timer); killTree(child) }
  const listen = () => {
    clearTimeout(timer)
    if (silent && !why) timer = setTimeout(giveUp, silent, `said nothing for ${Math.round(silent / 1000)} s`)
  }
  listen()
  const feed = (stream, tag) => {
    let buf = ''
    stream.setEncoding('utf8')
    stream.on('data', (d) => {
      if (left < 0) return
      left -= Buffer.byteLength(d)
      if (left < 0) return giveUp(`wrote more than ${most} bytes`)
      listen()
      buf += d
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '')
        buf = buf.slice(i + 1)
        lines.push(line)
        write(`${tag}${line}\n`)
        if (onLine) onLine(line, tag)
      }
    })
    stream.on('end', () => {
      if (buf) {
        lines.push(buf)
        write(`${tag}${buf}\n`)
        if (onLine) onLine(buf, tag)
      }
    })
  }
  feed(child.stdout, '')
  feed(child.stderr, '[stderr] ')
  const exited = new Promise((resolve) => {
    child.once('error', (e) => {
      live.delete(child)
      clearTimeout(timer)
      if (log) log.write(`[harness] ${label} failed to start: ${e.message}\n`)
      resolve({ code: null, signal: null, error: e.message })
    })
    // A process can be gone before the last of its output has been read, so the log ends with the
    // output, not with the process. A child of its own can hold the output open, hence the limit.
    child.once('exit', (code, signal) => {
      live.delete(child)
      let done = false
      const finish = () => {
        if (done) return
        done = true
        clearTimeout(limit)
        clearTimeout(timer)
        if (why) { lines.push(why); write(`${why}\n`) }
        const result = { code, signal }
        if (log) log.end(`[harness] ${label} exited with ${code ?? signal}\n`, () => resolve(result))
        else resolve(result)
      }
      const limit = setTimeout(finish, 2000)
      child.once('close', finish)
    })
  })
  const alive = () => child.exitCode === null && child.signalCode === null && live.has(child)
  return {
    child,
    exited,
    lines,
    alive,
    kill: () => killTree(child),
    /**
     * Calls `gentle()` (such as writing "stop"), waits up to `graceMs`, then kills. With no
     * `gentle`, sends SIGTERM on Linux and macOS; Windows has no such signal, so the process is
     * killed at once there.
     */
    async stop (graceMs = 15000, gentle = null) {
      if (!alive()) return exited
      if (gentle) { try { gentle(child) } catch {} } else if (process.platform === 'win32') { killTree(child); return exited } else { try { child.kill('SIGTERM') } catch {} }
      const timer = new Promise(resolve => setTimeout(() => resolve('timeout'), graceMs))
      if (await Promise.race([exited, timer]) === 'timeout') killTree(child)
      return exited
    }
  }
}

/** Resolves with the first line matching `re`, or rejects on timeout or exit. */
export function waitForLine (proc, re, timeoutMs, what = String(re)) {
  return new Promise((resolve, reject) => {
    const hit = proc.lines.find(l => re.test(l))
    if (hit) return resolve(hit)
    let done = false
    const finish = (f, v) => { if (!done) { done = true; clearInterval(iv); clearTimeout(t); f(v) } }
    let seen = 0
    const iv = setInterval(() => {
      for (; seen < proc.lines.length; seen++) if (re.test(proc.lines[seen])) return finish(resolve, proc.lines[seen])
      if (!proc.alive()) finish(reject, new Error(`process exited before ${what}`))
    }, 50)
    const t = setTimeout(() => finish(reject, new Error(`no ${what} within ${timeoutMs} ms`)), timeoutMs)
  })
}
