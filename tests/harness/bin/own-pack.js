#!/usr/bin/env node
// What it costs a server to look into a resource pack of its own with many files (docs/dev/LEGACY_TEXTURES.md).
import path from 'node:path'
import { startCalcite } from '../lib/backend.js'
import { cli, run, writeJson } from '../lib/cli.js'
import { visit } from '../lib/pack-visitor.js'
import { repoRoot } from '../lib/paths.js'
import { portsFor, taskFrom } from '../lib/ports.js'
import { JOINED, READY, ownPack, serveOwn } from '../lib/real-client/packs.js'
import { until } from '../lib/textures.js'
import { toProtocol } from '../lib/versions.js'

const USAGE = `usage: node bin/own-pack.js (--task <name> | --slot <n>) [options]

Starts a server with a resource pack of its own, with each number of files in turn, and lets a player of each version join.
It prints what Refract said about the pack, how long that took, how many calls and how much time in them, and how long its slowest call was
until then and before the player came. "each" is how much time it took from one look at that to the next, 50 ms later. A call of a plugin has 10 ms.

  --clients <a,b>    default 1.8.9,1.12.2,1.16.5,1.20.1,1.20.4,1.21.1
  --files <a,b>      how many files the pack has besides those that change something, default 100,2000,10000,40000.
                     none: a server without a pack of its own, to see what of it is the join itself
  --plugin <path>    default build/plugin/refract.calcite
  --calcite <exe>    default $REF/calcite-server/calcite/calcite[.exe]
  --out <file>       where the report goes (default standard output)
  --log-dir <dir>    the servers' logs`

/** What it says of a pack that is over the limit, as one with 40,000 files is on 1.20.2 and older. */
const LARGE = /larger than the \d+ MB of newer_textures_joined_mb/
/** What Refract says once it knows what the server's own pack leaves, or that it can't tell. */
const SAID = /Beside the server's own resource pack|see stand-ins for newer items|without the newer textures/

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' }, slot: { type: 'string' }, clients: { type: 'string', default: '1.8.9,1.12.2,1.16.5,1.20.1,1.20.4,1.21.1' },
    files: { type: 'string', default: '100,2000,10000,40000' }, plugin: { type: 'string' }, calcite: { type: 'string' }, out: { type: 'string' }, 'log-dir': { type: 'string' }
  })
  const ports = portsFor(taskFrom(values))
  const plugin = path.resolve(values.plugin || path.join(repoRoot(), 'build/plugin/refract.calcite'))
  const rows = []
  for (const client of values.clients.split(',')) {
    for (const files of values.files.split(',')) {
      const none = files === 'none'
      const pack = none ? '' : ownPack(client, { items: ['saddle', 'paper'], blocks: ['tnt'], files: Number(files) })
      const own = none ? undefined : await serveOwn(ports.spare[0], pack)
      const server = await startCalcite({ port: ports.backend, plugin, calcite: values.calcite, properties: own?.properties, pluginConfig: 'newer_textures_1_8 = true\n', copyLogTo: values['log-dir'] && path.join(path.resolve(values['log-dir']), `${client}-${files}.log`) })
      const row = { client, files, kilobytes: Math.round(pack.length / 1000) }
      const { lines } = server.proc
      try {
        if (!await until(() => lines.some(l => READY.test(l)), 60000)) throw new Error('the plugin made no packs')
        const before = await server.askProfile()
        const began = Date.now()
        const { bot } = await visit({ port: ports.backend, protocol: toProtocol(client), name: 'Plays' })
        // How much time Refract took in each tick or two, so that a step that takes long is seen.
        const each = []
        let last = before
        const said = await until(async () => {
          const now = await server.askProfile()
          each.push(Math.round(now.calls * now.meanUs - last.calls * last.meanUs) / 1000)
          last = now
          return lines.find(l => SAID.test(l) || JOINED.test(l))
        }, none ? 3000 : 60000)
        row.ms = Date.now() - began
        const after = await server.askProfile()
        Object.assign(row, { calls: after.calls - before.calls, busyMs: Math.round(after.calls * after.meanUs - before.calls * before.meanUs) / 1000, slowestMs: after.slowestMs, slowestBeforeMs: before.slowestMs, each })
        row.said = said ? said.replace(/^.*\[refract\] /, '') : 'nothing'
        await bot.quit()
      } catch (e) {
        row.error = e.message
      } finally {
        await server.stop()
        await own?.stop()
      }
      row.over = lines.filter(l => /ran over its time budget/.test(l)).map(l => l.replace(/^.*budget: /, '').replace(/; report.*/, ''))
      rows.push(row)
      process.stderr.write(`${JSON.stringify(row)}\n`)
    }
  }
  writeJson(values.out, rows)
  return rows.some(r => r.error || r.over.length || r.files !== 'none' && ![JOINED, LARGE, /Beside/].some(l => l.test(r.said))) ? 1 : 0
})
