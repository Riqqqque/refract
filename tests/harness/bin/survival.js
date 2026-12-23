#!/usr/bin/env node
// Survival gameplay through the packaged plugin. See "Survival gameplay" in docs/dev/TESTING.md.
import fs from 'node:fs'
import path from 'node:path'
import { cli, run, writeJson } from '../lib/cli.js'
import { SLOTS, slotFor, taskFrom } from '../lib/ports.js'
import { takeTurn } from '../lib/queue.js'
import { sideBySide } from '../lib/side-by-side.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { gameVersionOf, toProtocol } from '../lib/versions.js'
import { largestPackets } from '../lib/survival/diagnostics.js'
import { CLIENTS, dealt, joined, servers } from '../lib/survival/parts.js'
import { runSurvival } from '../lib/survival/run.js'
import { STAGES } from '../lib/survival/stages/index.js'
import { DEFAULTS } from '../lib/survival/stages/fast-clicks.js'
import { overview } from '../lib/survival/overview.js'

const DEFAULT_CLIENTS = CLIENTS.join(',')

const USAGE = `usage: node bin/survival.js (--task <name> | --slot <n>) [options]

Plays in survival with one client version after another, each on a fresh Calcite server with
Refract installed, and compares the client with the server after every stage.

  --clients <a,b,...>  client versions, default ${DEFAULT_CLIENTS}
  --stages <a,b,...>   default ${STAGES.filter(s => !s.onRequest).map(s => s.name).join(',')}
                       when asked for: ${STAGES.filter(s => s.onRequest).map(s => s.name).join(',')}
  --jobs <n>           servers at the same time, default 1, each with a bot, a process and a port slot of its own, from the
                       task's up. With more than one, the stages of a version are shared out over several servers
  --part <n/m>         play one of m shares of it all, for m machines
  --turns              each server waits for its turn on a machine that others use too (lib/queue.js)
  --trace              log the plugin's packet trace. A failed stage is always run once more with it
  --no-rerun           leave that second run out
  --packs              the player says yes to Refract's resource pack, and has it from the start
  --latency <ms>       play through a relay with this round trip, default 0
  --budget <ms>        how long the server lets the plugin take for one packet, default 20 as on any server
  --click-gap <ms>     fast-clicks: time between clicks, default 30
  --click-tries <n>    fast-clicks: how often, default 9
  --strict             known faults, and entries for faults that did not show, fail the run too
  --plugin <path>      default build/plugin/refract.calcite
  --beside <a,b,...>   other plugins on the server, as .calcite files
  --calcite <exe>      default $REF/calcite-server/calcite/calcite[.exe]
  --log-dir <dir>      default tests/harness/.cache/survival/<time>, one folder per client
  --out <file>         where the summary goes (default standard output)`

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' },
    slot: { type: 'string' },
    clients: { type: 'string', default: DEFAULT_CLIENTS },
    stages: { type: 'string' },
    jobs: { type: 'string', default: '1' },
    part: { type: 'string', default: '1/1' },
    turns: { type: 'boolean' },
    trace: { type: 'boolean' },
    'no-rerun': { type: 'boolean' },
    packs: { type: 'boolean' },
    latency: { type: 'string', default: '0' },
    budget: { type: 'string' },
    'click-gap': { type: 'string', default: String(DEFAULTS.gap) },
    'click-tries': { type: 'string', default: String(DEFAULTS.tries) },
    strict: { type: 'boolean' },
    plugin: { type: 'string' },
    beside: { type: 'string' },
    calcite: { type: 'string' },
    'log-dir': { type: 'string' },
    out: { type: 'string' }
  })
  const log = m => process.stderr.write(`[survival] ${m}\n`)
  const task = taskFrom(values)
  const plugin = values.plugin || path.join(repoRoot(), 'build', 'plugin', 'refract.calcite')
  if (!fs.existsSync(plugin)) throw new Error('Run bash plugin/build.sh first or supply --plugin')
  const wanted = values.stages?.split(',').map(s => s.trim())
  const unknown = wanted?.find(n => !STAGES.some(s => s.name === n))
  if (unknown) throw new Error(`no stage "${unknown}"; there are ${STAGES.map(s => s.name).join(', ')}`)
  const stages = wanted ? STAGES.filter(s => wanted.includes(s.name)) : STAGES.filter(s => !s.onRequest)
  const logDir = values['log-dir'] || path.join(cacheRoot(), 'survival', String(Date.now()))
  const summary = { ok: true, plugin, logDir, clients: [] }

  const play = async (protocol, slot) => {
    const label = gameVersionOf(protocol)
    log(`${label} (${protocol})`)
    const once = (suffix, options = {}) => runSurvival({
      client: protocol, stages, plugin, calcite: values.calcite, task: slot, trace: values.trace, packs: values.packs, beside: values.beside?.split(','),
      latency: Number(values.latency), budget: Number(values.budget) || undefined, clicks: { gap: Number(values['click-gap']), tries: Number(values['click-tries']) },
      logDir: path.join(logDir, `${protocol}${suffix}`), log: m => log(`  ${label} ${m}`), ...options
    })
    const report = await once('')
    const failed = report.stages.filter(s => s.status === 'fail').map(s => s.name)
    if (failed.length && !values.trace && !values['no-rerun']) {
      // The verdict stays the first run's. This run only adds the packets, and shows whether the
      // failure repeats.
      const late = report.stages.filter(s => s.overBudget)
      // With time enough, the packet that took too long is in the trace.
      const traced = await once('-trace', { trace: true, stages: stages.filter(s => failed.includes(s.name)), log: () => {}, ...late.length && { budget: 1000 } })
      report.traced = { logDir: traced.logDir, error: traced.error, stages: traced.stages.map(({ name, status, problems, trace }) => ({ name, status, problems, trace })) }
      log(`  ${label} again with the trace${late.length ? ' and a budget of 1000 ms' : ''}: ${traced.stages.map(s => `${s.name}:${s.status}`).join(' ')}`)
      for (const s of late) {
        s.overBudget.largest = largestPackets(traced.stages.find(t => t.name === s.name)?.trace ?? [])
        log(`  ${label} ${s.name} ran over the time budget. Its largest packets: ${s.overBudget.largest.join('; ') || 'none in the trace'}`)
      }
    }
    if (values.strict && report.stages.some(s => s.known.length || s.stale.length)) report.ok = false
    log(`${label}: ${report.ok ? 'PASS' : 'FAIL'}${report.error ? ` (${report.error})` : ''} ${report.stages.map(s => `${s.name}:${s.status}`).join(' ')}`)
    return report
  }

  const clients = [...new Set(values.clients.split(',').map(s => s.trim()).filter(Boolean).map(toProtocol))]
  const [part, parts] = /^[1-9]\d*\/[1-9]\d*$/.test(values.part) ? values.part.split('/').map(Number) : [0, 0]
  if (!parts || part > parts) throw new Error(`--part is a number of a number, such as 1/3, and not ${values.part}`)
  const jobs = Math.max(1, Number(values.jobs) || 1)
  const names = stages.map(s => s.name)
  const mine = dealt(servers(clients, names, jobs === 1 && parts === 1), parts)[part - 1]
  if (jobs === 1 && !values.turns && parts === 1 && mine.length === clients.length) {
    for (const protocol of clients) summary.clients.push(await play(protocol, slotFor(task)))
  } else {
    // What one server is asked for: the same as this run, but for the version, its stages and where it writes.
    const passed = Object.entries(values).flatMap(([name, value]) => ['task', 'slot', 'clients', 'stages', 'jobs', 'part', 'turns', 'log-dir', 'out'].includes(name) ? [] : value === true ? [`--${name}`] : [`--${name}`, value])
    fs.mkdirSync(logDir, { recursive: true })
    const reports = await sideBySide(mine, jobs, {
      command: ({ client, stages, name }, worker, out) => [import.meta.filename, '--slot', String((slotFor(task) + worker) % SLOTS), '--clients', String(client), '--stages', stages.join(','),
        '--log-dir', name === String(client) ? logDir : path.join(logDir, name), '--out', out, ...passed],
      outDir: logDir,
      log,
      turn: values.turns ? worker => takeTurn(undefined, { server: worker }) : undefined
    })
    // One that ended without a report still says which version it was, and which stages nobody has seen.
    const told = mine.map(({ client, stages, name }, i) => reports[i].stages ? reports[i] : { client: gameVersionOf(client), protocol: client, announced: null, stages: [], ...reports[i], error: `${name} (${stages.join(', ')}): ${reports[i].error}` })
    summary.clients = clients.map(p => told.filter(r => r.protocol === p)).filter(r => r.length).map(r => joined(r, names))
  }
  summary.ok = summary.clients.every(r => r.ok)
  summary.overview = overview(summary.clients)
  for (const s of summary.overview.stale) log(`STALE in lib/survival/known.js for ${s.protocols.join(', ')}: ${s.stage}: ${s.reason}. ${s.remove}`)
  writeJson(values.out, summary)
  return summary.ok ? 0 : 1
})
