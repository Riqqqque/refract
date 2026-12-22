// Port ranges, so that many tasks can run tests on one machine at once.
//
// A task name (or a number) picks a slot; a slot is 10 consecutive ports from 30000 up. The range
// ends below 49152, where Windows starts handing out ephemeral ports, and never includes 25565. Linux
// hands them out from 32768 on, so where many servers run there, pass a slot below 270.

import net from 'node:net'
import { hash32 } from './synth.js'

export const BASE = 30000
export const SIZE = 10
export const SLOTS = 1900 // 30000 .. 48999

export class PortInUseError extends Error {}

/** The slot for a task name, or a number given as a slot. */
export function slotFor (task) {
  if (task === undefined || task === null || task === '') {
    throw new Error('no task name or slot: pass --task <name> or --slot <n>, or set REFRACT_TASK')
  }
  if (typeof task === 'number' || /^\d+$/.test(String(task))) {
    const n = Number(task)
    if (n < 0 || n >= SLOTS) throw new Error(`slot ${n} is outside 0..${SLOTS - 1}`)
    return n
  }
  return hash32(String(task)) % SLOTS
}

/**
 * The ports of a slot, by role. `backend` is the server, `proxy` the proxy in front of it, and
 * `spare` the rest, for anything else a test starts.
 */
export function portsFor (task) {
  const slot = slotFor(task)
  const base = BASE + slot * SIZE
  const all = Array.from({ length: SIZE }, (_, i) => base + i)
  if (all.includes(25565)) throw new Error('internal: the port range reached 25565')
  return { slot, base, backend: base, proxy: base + 1, spare: all.slice(2), all }
}

/** Resolves the task from options and the environment. */
export function taskFrom ({ task, slot } = {}) {
  return slot ?? task ?? process.env.REFRACT_PORT_SLOT ?? process.env.REFRACT_TASK
}

function tryListen (port, host) {
  return new Promise((resolve) => {
    const s = net.createServer()
    s.once('error', (e) => resolve(e.code || e.message))
    s.listen({ port, host, exclusive: true }, () => s.close(() => resolve(null)))
  })
}

/** Null if the port is free on 127.0.0.1 and on every address, else why it isn't. */
export async function portProblem (port) {
  for (const host of ['127.0.0.1', '0.0.0.0']) {
    const err = await tryListen(port, host)
    if (err) return `${host}:${port} ${err === 'EADDRINUSE' ? 'is in use' : `can't be bound (${err})`}`
  }
  return null
}

/** Throws a PortInUseError naming each port that isn't free. */
export async function assertFree (ports) {
  const problems = []
  for (const p of ports) {
    const why = await portProblem(p)
    if (why) problems.push(why)
  }
  if (problems.length) {
    throw new PortInUseError(`ports not free: ${problems.join('; ')}. Another test may be running with the same task name or slot; pick another with --task or --slot.`)
  }
}

/** Resolves once something accepts TCP connections on host:port, or rejects after `timeoutMs`. */
export function waitForPort (port, { host = '127.0.0.1', timeoutMs = 30000, intervalMs = 200, isAlive = () => true } = {}) {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve, reject) => {
    const attempt = () => {
      if (!isAlive()) return reject(new Error(`process exited before ${host}:${port} accepted connections`))
      const s = net.connect({ port, host })
      s.once('connect', () => { s.destroy(); resolve() })
      s.once('error', () => {
        s.destroy()
        if (Date.now() > deadline) reject(new Error(`nothing accepted connections on ${host}:${port} within ${timeoutMs} ms`))
        else setTimeout(attempt, intervalMs)
      })
    }
    attempt()
  })
}
