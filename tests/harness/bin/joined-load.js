#!/usr/bin/env node
// What one pack out of the server's own and Refract's costs a server (docs/dev/LEGACY_TEXTURES.md).
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { startCalcite } from '../lib/backend.js'
import { cli, run, writeJson } from '../lib/cli.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { portsFor, taskFrom } from '../lib/ports.js'
import { visit } from '../lib/pack-visitor.js'
import { JOINED, READY, ownPack, serveOwn } from '../lib/real-client/packs.js'
import { ServerView } from '../lib/survival/server.js'
import { until } from '../lib/textures.js'
import { toProtocol } from '../lib/versions.js'

const USAGE = `usage: node bin/joined-load.js (--task <name> | --slot <n>) [options]

Starts a server with a resource pack of its own, of each size in turn, and lets Refract make the pack of both.
Then many players fetch it at once, while one plays and another joins. It prints how long making it took, the
server's memory, its ticks (50 ms is too slow), how long the console waited for an answer and how long a join took.

  --client <v>       default 1.20.1
  --sizes <a,b>      megabytes of the server's own pack, default 1,10,25,50
  --at-once <n>      how many fetch it, up to 16 from one address, default 48
  --plugin <path>    default build/plugin/refract.calcite
  --calcite <exe>    default $REF/calcite-server/calcite/calcite[.exe]
  --out <file>       where the report goes (default standard output)
  --log-dir <dir>    the servers' logs`

/** The memory of the process `pid` in MB. On Linux Calcite runs the server as a process of the one that was started, so with that. */
function memory (pid) {
  if (process.platform !== 'win32') {
    const children = fs.readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8').split(' ').filter(Boolean)
    const own = Math.round(Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0) / 1000)
    return children.reduce((sum, child) => sum + memory(child), own)
  }
  const line = execFileSync('tasklist', ['/FO', 'CSV', '/NH', '/FI', `PID eq ${pid}`], { encoding: 'utf8' })
  return Math.round(Number(line.split('","').at(-1).replace(/\D/g, '')) / 1000)
}

/** Fetches `url` from the `n`th player's address, and says how long it took. */
const download = (url, n) => new Promise((resolve, reject) => {
  const started = Date.now()
  http.get(url, { localAddress: `127.0.0.${2 + Math.floor(n / 16)}`, agent: false }, res => {
    let bytes = 0
    res.on('data', d => { bytes += d.length })
    res.on('end', () => resolve({ status: res.statusCode, bytes, ms: Date.now() - started }))
    res.on('error', reject)
  }).on('error', reject)
})

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' }, slot: { type: 'string' }, client: { type: 'string', default: '1.20.1' },
    sizes: { type: 'string', default: '1,10,25,50' }, 'at-once': { type: 'string', default: '48' },
    plugin: { type: 'string' }, calcite: { type: 'string' }, out: { type: 'string' }, 'log-dir': { type: 'string' }
  })
  const ports = portsFor(taskFrom(values))
  const plugin = path.resolve(values.plugin || path.join(repoRoot(), 'build/plugin/refract.calcite'))
  const protocol = toProtocol(values.client)
  const folder = values['log-dir'] ? path.resolve(values['log-dir']) : path.join(cacheRoot(), 'joined-load', String(Date.now()))
  fs.mkdirSync(folder, { recursive: true })
  const rows = []
  for (const size of values.sizes.split(',').map(Number)) {
    const files = await serveOwn(ports.spare[0], ownPack(values.client, { megabytes: size }))
    const server = await startCalcite({
      port: ports.backend, plugin, calcite: values.calcite, properties: files.properties, copyLogTo: path.join(folder, `${size}.log`),
      pluginConfig: 'newer_textures_joined_mb = 50\nnewer_textures_1_8 = true\n'
    })
    const row = { size }
    const join = name => visit({ port: ports.backend, protocol, name })
    const lineWith = re => until(() => server.proc.lines.find(l => re.test(l)), 60000)
    try {
      if (!await lineWith(READY)) throw new Error('the plugin made no packs')
      const view = new ServerView(server, 'Plays')
      const ticks = async () => (await view.ask('tick query')).join(' ')
      // How long the console waits for an answer while `during` goes on, and the ticks of that time.
      const measured = async during => {
        let going = true
        view.slowest = 0
        const asking = (async () => { while (going) { await view.ask('list'); await sleep(20) } })()
        const result = await during()
        going = false
        await asking
        return { ...result, slowestAnswer: view.slowest, ticks: await ticks(), memory: memory(server.proc.child.pid) }
      }
      await sleep(3000)
      row.before = { memory: memory(server.proc.child.pid), ticks: await ticks() }
      const first = await join('Plays')
      const began = Date.now()
      row.making = await measured(async () => {
        if (!await lineWith(JOINED)) throw new Error('no pack of both was made')
        return { ms: Date.now() - began }
      })
      const second = await join('Second')
      const url = second.offered[0]
      if (url === first.offered[0]) throw new Error('the second player got the same pack')
      await second.bot.quit()
      await sleep(5000)
      const joining = async (name, during) => measured(async () => {
        const others = during()
        const joined = await join(name)
        const downloads = await others
        await joined.bot.quit()
        return { join: joined.ms, downloads }
      })
      row.quiet = await joining('Quiet', () => sleep(2000))
      row.busy = await joining('Busy', () => Promise.all(Array.from({ length: Number(values['at-once']) }, (_, n) => download(url, n))))
      const { downloads } = row.busy
      const failed = downloads.filter(d => d.status !== 200)
      row.busy.downloads = { good: downloads.length - failed.length, failed: failed.map(d => d.status), bytes: downloads[0].bytes, slowest: Math.max(...downloads.map(d => d.ms)) }
      row.dropped = server.proc.lines.filter(l => /ran over its time budget|Can't keep up/.test(l))
      first.bot.alive()
      await first.bot.quit()
    } catch (e) {
      row.error = e.stack
    } finally {
      await server.stop()
      await files.stop()
    }
    rows.push(row)
    process.stderr.write(`${JSON.stringify(row)}\n`)
  }
  writeJson(values.out, rows)
  return rows.some(r => r.error) ? 1 : 0
})
