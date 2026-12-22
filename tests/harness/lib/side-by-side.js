// Plays several versions at the same time, each in a process of its own: one Node process has one thread, and bots that
// share it would wait for each other.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { onCleanup } from './proc.js'

/**
 * Runs one process for each of `clients`, `atOnce` at a time, and returns what they reported, in the order of `clients`. One is a
 * version, or anything with a `name`, when a version has several.
 *
 * `command(client, worker, out)` is the arguments for Node. `worker` is below `atOnce` and no other process has it at the
 * same time. The process writes `{ clients: [one] }` to `out`. One that doesn't, or that ends with an error although it
 * reports none, has failed. `turn(worker)` is waited for before each one, and its `giveBack` called after it (lib/queue.js).
 */
export async function sideBySide (clients, atOnce, { command, outDir, log, turn = async () => null }) {
  const results = []
  const waiting = clients.map((client, i) => [client, i])
  const work = async worker => {
    while (waiting.length) {
      const [client, i] = waiting.shift()
      const name = client.name ?? client
      const out = path.join(outDir, `${name}.json`)
      fs.rmSync(out, { force: true })
      const has = await turn(worker)
      const { code, said } = await ended(command(client, worker, out)).finally(() => has?.giveBack())
      let result
      try {
        const { clients: reports } = JSON.parse(fs.readFileSync(out, 'utf8'))
        if (reports.length !== 1) throw new Error(`${reports.length} reports`)
        result = reports[0]
      } catch (e) {
        result = { client: name, ok: false, error: `no report: ${e.message}` }
      }
      if (result.ok && code !== 0) result = { ...result, ok: false, error: `ended with ${code}` }
      results[i] = result
      // All at once when it is over, or the lines of several would mix.
      process.stderr.write(said)
      log(`${name}: ${result.ok ? 'PASS' : `FAIL (${result.error})`}, ${clients.length - results.filter(Boolean).length} to go`)
    }
  }
  await Promise.all(Array.from({ length: Math.min(atOnce, clients.length) }, (_, worker) => work(worker)))
  return results
}

function ended (args) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    const forget = onCleanup(() => child.kill())
    let said = ''
    child.stderr.setEncoding('utf8').on('data', text => { said += text })
    const over = code => { forget(); resolve({ code, said }) }
    child.once('error', e => { said += `${e.stack}\n`; over(null) })
    child.once('close', over)
  })
}
