#!/usr/bin/env node
// Plays a round of bots, here or on GitHub's machines, and says in a few lines what came of it. docs/dev/TESTING.md, "A round of bots".
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { run } from '../lib/cli.js'
import { fault, follow, gh, isRed, minutes } from '../lib/github.js'
import { directClients } from '../lib/compatibility.js'
import { repoRoot } from '../lib/paths.js'
import { startProcess } from '../lib/proc.js'
import { takeTurn } from '../lib/queue.js'
import { changedFiles, KINDS, mergeBase, reach, readSources } from '../lib/reach.js'
import { canPlay, isShort, machinesFor, outcome, secondsFor, shares, stagesFor } from '../lib/round.js'
import { builtPlugin, calcite, tidy } from '../lib/shared.js'
import { CLIENTS } from '../lib/survival/parts.js'
import { toProtocol } from '../lib/versions.js'

const USAGE = `usage: node tests/harness/bin/bots.js [<program>] [options of the program] [options]

Plays a round with a program of tests/harness/bin, survival.js unless you name another, such as refract-e2e.js or textures.js.
A short round is played here, several servers at a time, each when the machine has room for it. A long one goes to GitHub's
machines, with the branch as it is pushed. A fault is said once, with all versions that have it.

  --clients <a,b,...>  versions, or eras for one of each kind, reached for those the branch can have changed, or all (the default)
  --here, --github     play it there, however long it is
  --machines <n>       GitHub: how many machines at most, default 12. All threads together have 40
  --at-once <n>        here: how many servers at a time at most, default 8
  --no-wait            GitHub: say the number of the run and end
  --run <n>            GitHub: wait for that run and say what came of it

Everything else goes to the program: --stages dig,use --latency 100 --packs --trace, and so on.`

const git = (...args) => execFileSync('git', args, { cwd: repoRoot(), encoding: 'utf8' }).trim()
const say = (text) => process.stdout.write(`${text}\n`)
const OWN = { clients: true, machines: true, 'at-once': true, run: true, here: false, github: false, 'no-wait': false, help: false }

/** Our own options, the program and its options, which are left as they are. */
function given (argv) {
  const own = {}
  const rest = []
  let program
  for (let i = 0; i < argv.length; i++) {
    const [, name, , value] = /^--([\w-]+)(=([\s\S]*))?$/.exec(argv[i]) ?? []
    if (name && Object.hasOwn(OWN, name)) own[name] = OWN[name] ? value ?? argv[++i] : true
    else if (!program && !rest.length && /^[a-z0-9-]+\.js$/.test(argv[i])) program = argv[i]
    else rest.push(argv[i])
  }
  return { own, program: program ?? 'survival.js', rest }
}

function versions (asked, program) {
  const all = program === 'survival.js' ? CLIENTS : program === 'refract-e2e.js' ? directClients().map(toProtocol) : null
  if (!asked || asked === 'all') return all ?? []
  if (asked === 'eras') return KINDS
  if (asked === 'reached') {
    const root = repoRoot()
    const some = reach(changedFiles(root, mergeBase(root)), readSources(root)).versions.map(toProtocol)
    return all ? some.filter(p => all.includes(p)) : some
  }
  return [...new Set(asked.split(',').map(s => s.trim()).filter(Boolean).map(toProtocol))]
}

function finish (reports, extra, where, began) {
  const { ok, lines, counts } = outcome(reports)
  for (const line of lines) say(line)
  const well = ok && !extra.length
  say(`${well ? 'ok' : 'FAILED'} after ${minutes(Date.now() - began)}: ${counts}. ${where}`)
  return well ? 0 : 1
}

async function answerOf (id, began = Date.now()) {
  const extra = []
  const { state, jobs } = await follow(id, { every: 10000 })
  const dir = path.join(repoRoot(), 'build', 'bots', String(id))
  fs.rmSync(dir, { recursive: true, force: true })
  await gh('run', 'download', String(id), '-p', 'bots-*', '-D', dir).catch(() => {})
  const reports = []
  for (const job of jobs) {
    const number = /^(?:.* \/ )?Bots (\d+) /.exec(job.name)?.[1]
    const file = number && path.join(dir, `bots-${number}`, 'report.json')
    if (file && fs.existsSync(file)) {
      try { reports.push(JSON.parse(fs.readFileSync(file, 'utf8'))); continue } catch { /* half a report is none */ }
    }
    // A job that never came to playing, or has no report, speaks for itself.
    if (isRed(job)) { extra.push(job); say(await fault(job)) }
  }
  if (!reports.length && !extra.length) { say(`the run ended as ${state.conclusion} without a report`); extra.push(state) }
  return finish(reports, extra, `${state.html_url}, logs in ${path.relative(repoRoot(), dir)}`, began)
}

async function onGitHub (entries, own) {
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
  const pushed = git('ls-remote', 'origin', `refs/heads/${branch}`).split(/\s/)[0]
  if (git('status', '--porcelain', '--untracked-files=no')) throw new Error('GitHub plays what is pushed, and there are changes that are not committed. Commit and push them, or play --here')
  if (pushed !== git('rev-parse', 'HEAD')) throw new Error(`GitHub plays what is pushed, and ${branch} is ${pushed ? `at ${pushed.slice(0, 8)}` : 'not'} there. Push it, or play --here`)
  const said = await gh('workflow', 'run', 'real-client.yml', '--ref', branch, '-f', 'versions=none', '-f', 'control=false', '-f', `at_once=${entries.length}`, '-f', `bots=${entries.join('; ')}`)
  const id = /\/actions\/runs\/(\d+)/.exec(said)?.[1]
  if (!id) throw new Error(`GitHub didn't say which run it is: ${said}`)
  say(`${entries.length} machine${entries.length === 1 ? '' : 's'}: ${said.trim()}`)
  if (!own['no-wait']) return answerOf(id)
  say(`node tests/harness/bin/bots.js --run ${id}`)
  return 0
}

async function here (program, rest, clients, own) {
  const began = Date.now()
  const dir = path.join(repoRoot(), 'build', 'bots', new Date(began).toISOString().slice(0, 19).replaceAll(':', '-'))
  fs.mkdirSync(dir, { recursive: true })
  const args = [path.join('tests', 'harness', 'bin', program), ...clients.length ? ['--clients', clients.join(',')] : [], ...rest]
  if (!rest.some(a => /^--(task|slot)/.test(a))) args.push('--task', `bots ${path.basename(repoRoot())}`)
  const waits = { log: say, turn: () => takeTurn(undefined, { job: 'turns/build', log: say }) }
  const at = rest.findIndex(a => a.startsWith('--calcite'))
  const server = at === -1 ? await calcite(waits) : rest[at].split('=')[1] ?? rest[at + 1]
  if (at === -1) args.push('--calcite', server)
  if (!rest.some(a => a.startsWith('--plugin'))) args.push('--plugin', await builtPlugin(server, waits))
  tidy()
  const shared = { 'survival.js': '--jobs', 'refract-e2e.js': '--at-once' }[program]
  if (shared) args.push(shared, own['at-once'] ?? '8', '--turns')
  const turn = shared ? null : await takeTurn(undefined, { server: 'one', log: say })
  const out = path.join(dir, 'report.json')
  const one = startProcess(process.execPath, [...args, '--log-dir', dir, '--out', out], { cwd: repoRoot() })
  const { code } = await one.exited
  turn?.giveBack()
  fs.writeFileSync(path.join(dir, 'said.log'), one.lines.join('\n'))
  const logs = `Logs in ${path.relative(repoRoot(), dir)}`
  if (!fs.existsSync(out)) { say(`${one.lines.slice(-30).join('\n')}\nFAILED: no report. ${logs}`); return 1 }
  const report = JSON.parse(fs.readFileSync(out, 'utf8'))
  return finish([{ ...report, ok: report.ok && code === 0 }], [], logs, began)
}

run(async () => {
  const { own, program, rest } = given(process.argv.slice(2))
  if (own.help || rest.includes('-h')) { say(USAGE); return 0 }
  if (own.run) return answerOf(/(\d+)\/?$/.exec(own.run)[1])
  if (!fs.existsSync(path.join(import.meta.dirname, program))) throw new Error(`there is no ${program} in tests/harness/bin`)
  const clients = versions(own.clients, program)
  const cannot = program === 'survival.js' ? clients.filter(p => !canPlay(p)) : []
  if (cannot.length) throw new Error(`no bot plays ${cannot.join(', ')}. There are ${CLIENTS.join(', ')}`)
  if (own.clients === 'reached' && !clients.length) { say('ok: the change reaches no version'); return 0 }
  const at = rest.findIndex(a => a.startsWith('--stages'))
  const seconds = secondsFor(program, clients, stagesFor(at === -1 ? null : rest[at].split('=')[1] ?? rest[at + 1]))
  if (own.here || (!own.github && isShort(seconds))) return here(program, rest, clients, own)
  return onGitHub(shares(program, rest, clients, machinesFor(seconds, Number(own.machines ?? 12))), own)
})
