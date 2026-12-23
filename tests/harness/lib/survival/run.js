// One protocol: a survival server with Refract, one client, every stage from a clean start.
import fs from 'node:fs'
import path from 'node:path'
import { startCalcite } from '../backend.js'
import { leftCleanly, translationFaults } from '../e2e.js'
import { repoRoot } from '../paths.js'
import { portsFor } from '../ports.js'
import { gameVersionOf, toProtocol } from '../versions.js'
import { StageContext } from './context.js'
import { faultLines, overBudget, pluginConfig, summaries, traceLines } from './diagnostics.js'
import { MineflayerDriver } from './driver-mineflayer.js'
import { ModernDriver } from './driver-modern.js'
import { judge } from './known.js'
import { slowRelay } from './latency.js'
import { PACKS_OFF, PACKS_ON, READY, READY_WITHIN, hasPack, takePacks } from './packs.js'
import { ServerView } from './server.js'
import { RULES, notReset, resetWorld } from './world.js'

const USERNAME = 'RefractBot'
// The stages give the server from 1.2 s to act. An answer this late uses up a good part of that.
const SLOW_MS = 500

/** The driver for a protocol. */
export function driverFor (protocol) {
  return protocol > 775 ? ModernDriver : MineflayerDriver
}

function timed (promise, ms, what) {
  let timer
  return Promise.race([promise, new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(`${what} took longer than ${ms} ms`), { late: true })), ms)
  })]).finally(() => clearTimeout(timer))
}

async function soon (check, ms) {
  for (const deadline = Date.now() + ms; !check(); await new Promise(resolve => setTimeout(resolve, 50))) if (Date.now() > deadline) return false
  return true
}

/**
 * Runs `stages` (modules of ./stages) for one client. Options: `client`, `plugin`, `calcite`,
 * `task`, `logDir`, `log`, and `trace`, which adds the plugin's packet trace. Debug mode is
 * always on: each stage lists the faults the plugin logged during it, and `connections` holds the
 * summary of every connection. `latency` puts a relay with that round trip before the server, and
 * `clicks: { gap, tries }` sets the fast-clicks stage. With `packs` the player has said yes to the
 * resource pack Refract offers, and the stages start once it is loaded. `beside` are other plugins
 * on the server. A stage can name `dataPacks` of ours (lib/data-pack.js) it needs there.
 */
export async function runSurvival ({ client: version, stages, plugin, calcite, task, logDir, log = () => {}, trace = false, latency = 0, clicks, packs = false, beside = [], budget }) {
  const protocol = toProtocol(version)
  fs.mkdirSync(logDir, { recursive: true })
  const report = {
    client: gameVersionOf(protocol), protocol, announced: null, ok: false, error: null, stages: [],
    parseErrors: [], handlerErrors: [], faults: [], leftCleanly: false, connections: [], logDir, ...packs && { packs: [] }
  }
  const logFile = path.join(logDir, 'backend.log')
  let backend, client, relay
  let joins = 0
  try {
    backend = await startCalcite({
      port: portsFor(task).backend, calcite, plugin, beside, gamemode: 'survival', dataPacks: [...new Set(stages.flatMap(s => s.dataPacks ?? []))],
      // Without an op the area protects nothing. Stage `protected` makes one for a while.
      properties: { difficulty: 'easy', 'spawn-protection': 16 }, copyLogTo: logFile,
      ...budget && { capabilities: `${fs.readFileSync(path.join(repoRoot(), 'plugin', 'capabilities.toml'), 'utf8')}frame-budget-ms = ${budget}\n` },
      pluginConfig: pluginConfig({ trace, username: USERNAME }) + (packs ? PACKS_ON : PACKS_OFF)
    })
    if (!backend.proc.lines.some(l => /Loaded plugin refract /.test(l))) throw new Error('Refract failed to load')
    if (packs && !await soon(() => backend.proc.lines.some(l => READY.test(l)), READY_WITHIN)) throw new Error('the plugin made no packs')
    const server = new ServerView(backend, USERNAME)
    for (const rule of RULES) await server.order(rule)
    const Driver = driverFor(protocol)
    if (latency) relay = await slowRelay({ port: portsFor(task).spare[0], target: backend.port, rtt: latency })
    const join = async () => {
      if (client) { await client.quit().catch(() => {}); await new Promise(resolve => setTimeout(resolve, 500)) }
      client = new Driver({ port: relay?.port ?? backend.port, protocol, username: USERNAME, trace: path.join(logDir, `trace-${++joins}.txt`), report, log })
      const joined = client.connect()
      const offers = packs ? takePacks(client) : []
      await joined
      if (packs) {
        if (hasPack(protocol)) await soon(() => offers[0]?.done, 10000)
        report.packs.push(...offers)
        if (offers.length !== (hasPack(protocol) ? 1 : 0)) throw new Error(`${offers.length} packs offered`)
        if (offers[0] && !offers[0].loaded) throw new Error(`the pack: ${offers[0].error ?? 'no answer in time'}`)
      }
      if (client.gameMode() !== 'survival') throw new Error(`the bot is in ${client.gameMode()}, not survival`)
    }
    await join()

    for (const stage of stages) {
      const result = { name: stage.name, status: 'fail', ms: 0, problems: [], advice: [], detail: null, rejoined: null, pluginFaults: [] }
      report.stages.push(result)
      const seen = [report.parseErrors.length, report.handlerErrors.length]
      const start = Date.now()
      const line = backend.proc.lines.length
      server.slowest = 0
      let ctx
      try {
        if (client.ended) { result.rejoined = client.ended; await join() }
        await resetWorld(server, client)
        const why = await notReset(client)
        if (why) {
          // The fault belongs to what came before; this stage starts on a new connection.
          result.rejoined = why
          await join()
          await resetWorld(server, client)
          const still = await notReset(client)
          if (still) throw new Error(`no clean start: ${still}`)
        }
        server.unloaded = 0
        ctx = new StageContext({ server, client, log, options: { latency, clicks, packs } })
        await timed((async () => {
          result.detail = await stage.run(ctx) ?? null
          await ctx.compare()
        })(), stage.timeoutMs ?? 60000, stage.name)
      } catch (e) {
        ctx ??= { problems: [], advice: [] }
        ctx.problems.push({ problem: e.message })
        // A late stage is still running. Without its client it stops, and the next one joins anew.
        if (e.late) await client.quit().catch(() => {})
      }
      result.problems = [...ctx.problems]
      result.advice = ctx.advice
      if (server.slowest > SLOW_MS) result.advice.push(`the server took up to ${server.slowest} ms to answer the console: the machine is busy, so run this client alone before you trust a failure`)
      if (server.unloaded) result.advice.push(`the server said ${server.unloaded} times that a place beside the bot was not loaded`)
      for (const e of [...report.parseErrors.slice(seen[0]), ...report.handlerErrors.slice(seen[1])]) result.problems.push({ problem: `client error: ${JSON.stringify(e)}` })
      const lines = backend.proc.lines.slice(line)
      result.pluginFaults = faultLines(lines, USERNAME)
      if (trace) result.trace = traceLines(lines)
      for (const f of result.pluginFaults) result.problems.push({ problem: `plugin fault: ${f}` })
      const late = overBudget(lines)
      if (late) {
        result.overBudget = { said: late }
        result.problems.push({ problem: `a packet took the plugin too long, and the player lost the connection: ${late}` })
      }
      Object.assign(result, judge(stage.name, protocol, result.problems))
      if (result.detail === 'skipped' || result.detail?.skipped) result.status = 'skipped'
      result.ms = Date.now() - start
      log(`${stage.name}: ${result.status} (${result.ms} ms)${result.rejoined ? `, after a rejoin: ${result.rejoined}` : ''}`)
      if (result.detail?.summary) log(`    ${result.detail.summary}`)
      if (result.status === 'fail') for (const p of [...result.problems.map(p => p.problem), ...result.advice]) log(`    ${p}`)
      for (const k of result.known) log(`    known: ${k.reason}`)
      for (const k of result.stale) log(`    STALE known fault, it did not show: ${k.reason}. ${k.remove}`)
    }
  } catch (e) {
    report.error = e.message
  } finally {
    await client?.quit().catch(() => {})
    // The goodbye takes its time through the relay as well.
    if (relay) await new Promise(resolve => setTimeout(resolve, latency + 200))
    await backend?.stop()
    await relay?.close()
  }
  const serverLog = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : ''
  report.leftCleanly = leftCleanly(serverLog, USERNAME)
  report.faults = translationFaults(serverLog)
  if (report.announced !== protocol) report.error ??= `announced ${report.announced}, not ${protocol}`
  if (report.faults.length) report.error ??= report.faults[0]
  if (report.stages.length && !report.leftCleanly) report.error ??= 'Calcite did not record a clean leave'
  report.connections = summaries(serverLog)
  report.ok = !report.error && report.stages.length > 0 && report.stages.every(s => s.status !== 'fail')
  fs.writeFileSync(path.join(logDir, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  return report
}
