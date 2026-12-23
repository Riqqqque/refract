#!/usr/bin/env node
// Two builds of Refract in the same evening (evening.js) on the same machine, in turn: before, after, after, before. GitHub's
// machines differ by a third, so an evening on one of them says little about an evening on another.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cli, need, run, writeJson } from '../lib/cli.js'
import { averages, orderOf } from '../lib/evening/pair.js'
import { cacheRoot } from '../lib/paths.js'

const USAGE = `usage: node bin/evening-pair.js --slot <n> --before <build> --after <build> [options]

  A build is a refract.calcite, or the number of a run of real-client.yml, whose build is fetched with gh.

  --rounds <n>        how many evenings with each, default 2. Each takes the minutes and three more
  --players <n>       default 20
  --minutes <n>       default 3
  --clients <a,b,..>  their versions, as evening.js has them
  --town              through a town of newer blocks, as evening.js has it
  --displays-before <n>, --displays-after <n>
                      with so many displays over newer blocks. Before and after may then be the same build
  --calcite-before <exe>, --calcite-after <exe>
                      each on a Calcite of its own, for a change in Calcite; before and after may then be the same build
  --perf <seconds>    look at what the server spends its time on in each evening, as evening.js has it
  --log-dir <dir>     default tests/harness/.cache/evening/pair-<time>
  --out <file>        the numbers, default pair.json in that folder`

function fetched (build, dir) {
  if (!/^\d+$/.test(build)) return path.resolve(build)
  execFileSync('gh', ['run', 'download', build, '-R', process.env.GITHUB_REPOSITORY || 'TrygveDev/refract', '-n', 'refract-plugin', '-D', dir], { stdio: 'inherit' })
  return path.join(dir, 'refract.calcite')
}

run(async () => {
  const { values } = cli(USAGE, {
    slot: { type: 'string' }, before: { type: 'string' }, after: { type: 'string' }, rounds: { type: 'string', default: '2' }, players: { type: 'string', default: '20' },
    minutes: { type: 'string', default: '3' }, clients: { type: 'string' }, town: { type: 'boolean', default: false }, 'calcite-before': { type: 'string' }, 'calcite-after': { type: 'string' }, 'displays-before': { type: 'string' }, 'displays-after': { type: 'string' }, perf: { type: 'string' },
    'log-dir': { type: 'string' }, out: { type: 'string' }
  })
  need(values, ['slot', 'before', 'after'], USAGE)
  const dir = path.resolve(values['log-dir'] || path.join(cacheRoot(), 'evening', `pair-${Date.now()}`))
  const builds = {}
  for (const name of ['before', 'after']) builds[name] = fetched(values[name], path.join(cacheRoot(), 'builds', `${name}-${values[name].replace(/\W/g, '')}`))
  const evenings = []
  for (const [i, name] of orderOf(Number(values.rounds)).entries()) {
    const folder = path.join(dir, `${i + 1}-${name}`)
    const args = ['--slot', values.slot, '--plugin', builds[name], '--players', values.players, '--minutes', values.minutes, '--rest', '10', '--log-dir', folder, '--out', path.join(folder, 'report.json')]
    if (values.clients) args.push('--clients', values.clients)
    if (values.town) args.push('--town', '--stay', '60')
    if (values[`displays-${name}`]) args.push('--displays', values[`displays-${name}`])
    if (values[`calcite-${name}`]) args.push('--calcite', path.resolve(values[`calcite-${name}`]))
    if (values.perf) args.push('--perf', values.perf)
    const { status } = spawnSync(process.execPath, [fileURLToPath(new URL('./evening.js', import.meta.url)), ...args], { stdio: ['ignore', 'ignore', 'inherit'] })
    if (status) throw new Error(`evening ${i + 1}, ${name}, ended with ${status}`)
    const { summary } = JSON.parse(fs.readFileSync(path.join(folder, 'report.json'), 'utf8'))
    evenings.push({ name, summary })
    const { whole, refract } = summary.ticks
    console.log(`${name.padEnd(6)} Refract ${refract.mean} ms of a tick of ${whole.mean}, ${summary.refract.calls} calls of ${summary.refract.perCall} ms, the longest ${summary.refract.longest}`)
  }
  const both = averages(evenings)
  for (const [name, a] of Object.entries(both)) console.log(`${name.padEnd(6)} on average: Refract ${a.refract} ms (${a.each.join(', ')}), ${a.p99} at the 99th, ${a.worst} at most, ${a.perCall} µs a call and ${a.longest} ms the longest, the rest of a tick ${a.rest} ms, ${a.kb} KB a second to each player`)
  console.log(`after is ${both.after.perCall < both.before.perCall ? 'less' : 'more'}: ${(100 * both.after.perCall / both.before.perCall).toFixed(0)} % of before for a call`)
  writeJson(values.out || path.join(dir, 'pair.json'), { averages: both, evenings })
  return 0
})
