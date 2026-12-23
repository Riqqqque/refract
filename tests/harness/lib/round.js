// A round of bots: where it is played, by how many servers at a time, and what came of it in a few lines. bin/bots.js uses it.
import { STAGES } from './survival/stages/index.js'
import { CLIENTS, joined, servers } from './survival/parts.js'
import { overview } from './survival/overview.js'

/** Servers on one of GitHub's machines at the same time. It has four processors. */
export const PER_MACHINE = 4
/** What a machine of GitHub's is given to do, in seconds of all its servers together: about three minutes for each. */
const SHARE = PER_MACHINE * 180
/** Played here when it takes no longer than this, all servers together. GitHub needs a minute and a half before it plays. */
const SHORT = 1200

/** How long it takes, in seconds of all servers together. Of other programs nobody knows, so a minute for each version. */
export function secondsFor (program, clients, stages) {
  if (program !== 'survival.js') return clients.length * 60
  return servers(clients, stages, false).reduce((sum, s) => sum + s.seconds, 0)
}
export const stagesFor = (asked) => STAGES.filter(s => asked ? asked.split(',').map(a => a.trim()).includes(s.name) : !s.onRequest).map(s => s.name)
export const machinesFor = (seconds, most) => Math.max(1, Math.min(most, Math.ceil(seconds / SHARE)))
export const isShort = (seconds) => seconds <= SHORT
export const canPlay = (protocol) => CLIENTS.includes(protocol)

/** The programs for `machines` machines, as real-client.yml takes them: `survival.js` shares itself out, of the others each gets some versions. */
export function shares (program, options, clients, machines) {
  if (program === 'survival.js') return Array.from({ length: machines }, (_, i) => [program, '--clients', clients.join(','), ...options, '--jobs', String(PER_MACHINE), ...machines > 1 ? ['--part', `${i + 1}/${machines}`] : []].join(' '))
  const groups = Array.from({ length: Math.min(machines, clients.length || 1) }, (_, i) => clients.filter((_c, n) => n % machines === i))
  const atOnce = program === 'refract-e2e.js' ? ['--at-once', String(PER_MACHINE)] : []
  return groups.map(some => [program, ...some.length ? ['--clients', some.join(',')] : [], ...options, ...atOnce].join(' '))
}

/** What came of it: `{ ok, lines }`, from the reports of all machines. A fault is said once, with the versions that have it. */
export function outcome (reports, most = 30) {
  const all = reports.flatMap(r => Array.isArray(r.clients) ? r.clients : [])
  const protocols = [...new Set(all.map(c => c.protocol ?? c.client))]
  const names = STAGES.map(s => s.name)
  const staged = all.every(c => Array.isArray(c.stages) && c.stages.every(s => typeof s === 'object'))
  const clients = staged ? protocols.map(p => joined(all.filter(c => (c.protocol ?? c.client) === p), names)) : all
  const ok = reports.length > 0 && reports.every(r => r.ok)
  const lines = []
  // online.js counts checks and names those that failed.
  const counted = reports.filter(r => typeof r.passed === 'number')
  for (const line of counted.flatMap(r => r.failed ?? [])) lines.push(String(line).slice(0, 300))
  if (staged) {
    const { problems, stale } = overview(clients)
    // Every stage that fails is played a second time, with the trace. One that passes then may be a rare fault or a busy machine.
    const second = (stage, protocol) => clients.find(c => c.protocol === protocol)?.traced?.stages.find(s => s.name === stage)?.status
    const twice = (stage, where) => {
      const passed = where.filter(p => second(stage, p) === 'pass')
      return !passed.length ? '' : passed.length === where.length ? ' (passed when it was played again)' : ` (passed when it was played again on ${passed.join(' ')})`
    }
    const list = (versions) => versions.length > 12 ? `${versions.length} versions, ${versions.slice(0, 8).join(' ')} and on` : versions.join(' ')
    for (const { stage, problem, status, protocols: where } of problems) if (status === 'fail') lines.push(`${stage} on ${list(where)}: ${problem.slice(0, 300)}${twice(stage, where)}`)
    for (const c of clients) {
      if (c.error) lines.push(`${c.client} (${c.protocol}): ${c.error.slice(0, 300)}`)
      // Busy, it says less: whoever reads this should know.
      for (const s of c.stages) if (s.status === 'fail') for (const a of s.advice ?? []) if (a.includes('busy')) lines.push(`${s.name} on ${c.protocol}: ${a}`)
    }
    for (const s of stale) lines.push(`STALE in lib/survival/known.js for ${s.protocols.join(' ')}: ${s.stage}: ${s.reason}`)
  } else for (const c of clients) if (!c.ok) lines.push(`${c.client}: ${String(c.error ?? 'failed').slice(0, 300)}`)
  const cut = lines.length > most ? [...lines.slice(0, most), `and ${lines.length - most} more lines like these, in the reports`] : lines
  const stages = staged ? clients.flatMap(c => c.stages) : []
  const of = (status) => stages.filter(s => s.status === status).length
  const again = clients.flatMap(c => (staged && c.traced?.stages) || []).filter(s => s.status === 'pass').length
  const known = stages.filter(s => ['known', 'unseen', 'fixed'].includes(s.status)).length
  const counts = [all.length && `${protocols.length} version${protocols.length === 1 ? '' : 's'}`, counted.length && `${counted.reduce((sum, r) => sum + r.passed, 0)} checks passed`, stages.length && `${of('pass')} stage${of('pass') === 1 ? '' : 's'} passed`, of('fail') && `${of('fail')} failed${again ? `, ${again} of them only the first time` : ''}`, of('skipped') && `${of('skipped')} skipped`, known && `${known} with a known fault`]
  return { ok, lines: cut, counts: counts.filter(Boolean).join(', ') }
}
