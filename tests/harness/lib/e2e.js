// One direct connection to a temporary Calcite server. No forwarding or second port.
import fs from 'node:fs'
import path from 'node:path'
import { startCalcite } from './backend.js'
import { portsFor } from './ports.js'
import { collectTranslations } from './registry-audit.js'
import { runBot } from './bot.js'
import { runModernBot } from './modern-bot.js'
import { cacheRoot } from './paths.js'
import { toProtocol, gameVersionOf } from './versions.js'
import { consoleLiftFor } from './lift.js'

export { consoleLiftFor }

/**
 * Whether the backend's log shows `username` leaving because the client disconnected, as
 * vanilla logs it: "<name> lost connection: Disconnected".
 */
export function leftCleanly (logText, username) {
  return logText.split(/\r?\n/).some(l => l.includes(`${username} lost connection: Disconnected`))
}

// A later clean disconnect cannot erase an earlier translator fault. In debug mode the plugin names
// the player and the kind of fault instead of writing "Translation error".
export function translationFaults (logText) {
  return logText.split(/\r?\n/).filter(line => /\[refract\] (?:Translation error|\S+: (?:handler_failed|unhandled|unknown_packet|unknown_name|malformed|runaway) )|Plugin refract ran (?:out of|over)/.test(line))
}

export async function runE2E (opts) {
  const log = opts.log || (() => {})
  const port = portsFor(opts.task).backend
  const logDir = opts.logDir || path.join(cacheRoot(), 'e2e', String(Date.now()))
  fs.mkdirSync(logDir, { recursive: true })
  const protocol = toProtocol(opts.client)
  const report = {
    ok: false, logDir, plugin: opts.plugin ?? null,
    client: { protocol, gameVersion: gameVersionOf(protocol) },
    backend: { kind: 'calcite', port, protocol: 779 },
    error: null, bot: null
  }
  const logFile = path.join(logDir, 'backend.log')
  let backend
  try {
    log(`starting Calcite on ${port}`)
    backend = await startCalcite({
      port, calcite: opts.calcite, plugin: opts.plugin,
      capabilities: opts.budgetMs && `[plugins.refract]\ntick-budget-ms = ${Number(opts.budgetMs)}\n`,
      gamemode: 'creative', copyLogTo: logFile, compressionThreshold: opts.compressionThreshold
    })
    if (opts.plugin && !backend.proc.lines.some(l => /Loaded plugin refract /.test(l))) {
      throw new Error('Refract failed to load')
    }
    const run = protocol >= 776 && protocol <= 779 ? runModernBot : runBot
    const translations = collectTranslations(protocol)
    report.bot = await run({
      observe: translations.observe,
      port, version: protocol, stages: opts.stages, timeoutMs: opts.stageTimeoutMs ?? 20000,
      stayMs: opts.stayMs ?? 20000, log: m => log(`[bot] ${m}`),
      trace: path.join(logDir, 'bot-trace.txt'), console: backend.command,
      consoleLift: consoleLiftFor('calcite', protocol)
    })
    try {
      report.translations = translations.result(report.bot.stages.filter(s => s.ok).map(s => s.name))
    } catch (err) {
      report.translations = { protocol, issues: [{ reason: err.message }] }
    }
    const [issue] = report.translations.issues
    if (issue) report.error = 'Translation audit: ' + JSON.stringify(issue)
  } catch (e) {
    report.error = e.message
  } finally {
    if (backend) {
      await backend.stop()
      report.backend.profile = backend.profile
    }
  }
  if (report.bot) {
    const announced = report.bot.client.announced
    if (announced !== protocol) report.error = `Expected handshake protocol ${protocol}, saw ${announced ?? 'none'}`
    const messages = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : ''
    report.backend.leftCleanly = leftCleanly(messages, report.bot.username)
    const [problem] = translationFaults(messages)
    if (problem) report.error ??= problem
    if (report.bot.ok && !report.backend.leftCleanly) report.error ??= 'Calcite did not record a clean leave'
  }
  report.ok = Boolean(report.bot?.ok) && !report.error
  fs.writeFileSync(path.join(logDir, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  return report
}
