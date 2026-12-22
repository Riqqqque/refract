// Runs a function of a module for each client in several processes, as Node has one thread and a sweep spends its time reading packets.
import { fork } from 'node:child_process'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const own = fileURLToPath(import.meta.url)
/** As many as there are processors, eight at most, and no more than there is memory for with 4 GB left to the others on this machine. */
export const processes = () => Math.max(2, Math.min(8, os.availableParallelism(), Math.floor((os.freemem() / 2 ** 30 - 4) / 0.4)))

/** What `name` of the module at `url` answers to `(xlate, client)`, as a Map in the order of `clients`. The first error ends it. */
export async function eachClient (url, name, xlate, clients, jobs = processes()) {
  const out = new Map(clients.map(c => [c, null]))
  const waiting = [...clients]
  const children = []
  try {
    await Promise.all(Array.from({ length: Math.min(jobs, clients.length) }, () => new Promise((resolve, reject) => {
      // Without the options this process has from `node --test`. With these, a Map stays one on the way.
      const child = fork(own, [url, name], { execArgv: [], serialization: 'advanced' })
      children.push(child)
      let asked
      const next = () => {
        if (!waiting.length) { child.disconnect(); resolve(); return }
        asked = waiting.shift()
        child.send({ xlate, client: asked })
      }
      child.on('message', ({ error, answer }) => {
        if (error) { reject(new Error(`${asked}: ${error}`)); return }
        out.set(asked, answer)
        next()
      })
      child.on('error', reject)
      child.on('exit', code => { if (code || (out.get(asked) === null)) reject(new Error(`${asked}: its process ended with ${code}`)) })
      next()
    })))
  } catch (e) {
    for (const child of children) child.kill()
    throw e
  }
  return out
}

if (process.send && process.argv[1] === own) {
  const [url, name] = process.argv.slice(2)
  const asked = import(url).then(module => module[name])
  process.on('message', async ({ xlate, client }) => {
    try { process.send({ answer: await (await asked)(xlate, client) }) } catch (e) { process.send({ error: e.stack }) }
  })
}
