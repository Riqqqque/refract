#!/usr/bin/env node
// Online login with every version, as a program the workflows can run: "Online login" in docs/dev/TESTING.md.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pluginProfile } from '../lib/backend.js'
import { cli, run, writeJson } from '../lib/cli.js'
import { repoRoot } from '../lib/paths.js'
import { PROTOCOLS, toProtocol } from '../lib/versions.js'

const USAGE = `usage: node bin/online.js [options]

Joins a server in online mode with every version from 1.8 to 26.3, once with a session that isn't valid and once with one that
is, against a stand-in for Mojang's session service (upstream/check-online.mjs --legacy-online). No account is needed.
With --secure-chat the server asks for signed chat, as it does by default, and every version below 26.2 joins and says something.
With --any-chat it does the same on a server that doesn't ask for it.

  --plugin <path>      default build/plugin/refract.calcite
  --calcite <exe>      default $REFRACT_CALCITE
  --clients <a,b,...>  client versions, default all of them
  --secure-chat        with signed chat
  --any-chat           with enforce-secure-profile=false
  --task <name>        name for the ports (default online)
  --slot <n>           port slot, instead of --task
  --log-dir <dir>      what the check said (default build/online)
  --out <file>         where the summary goes (default standard output)`

run(async () => {
  const { values } = cli(USAGE, {
    plugin: { type: 'string', default: path.join(repoRoot(), 'build', 'plugin', 'refract.calcite') },
    calcite: { type: 'string', default: process.env.REFRACT_CALCITE ?? '' },
    clients: { type: 'string' },
    'secure-chat': { type: 'boolean', default: false },
    'any-chat': { type: 'boolean', default: false },
    task: { type: 'string', default: 'online' },
    slot: { type: 'string' },
    'log-dir': { type: 'string', default: path.join(repoRoot(), 'build', 'online') },
    out: { type: 'string' }
  })
  const mode = values['secure-chat'] ? 'secure-chat' : values['any-chat'] ? 'any-chat' : null
  // 26.4 and 26.4.1 speak the server's own login, which that program only checks with Calcite's sources at hand, and it has no
  // signed chat for 26.2 and 26.3.
  const protocols = values.clients
    ? values.clients.split(',').map(v => toProtocol(v.trim()))
    : PROTOCOLS.filter(p => p < (mode ? 776 : 778))
  const began = Date.now()
  const { said, status } = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(repoRoot(), 'upstream', 'check-online.mjs'),
      '--legacy-online', ...(mode ? [`--${mode}`] : []), '--legacy-clients', protocols.join(','),
      '--calcite', values.calcite, '--bundle', path.resolve(values.plugin), '--task', values.slot ?? values.task], { stdio: ['ignore', 'pipe', 'pipe'] })
    let said = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', bytes => { said += bytes })
    child.on('error', reject)
    child.on('close', status => resolve({ said, status }))
  })
  fs.mkdirSync(values['log-dir'], { recursive: true })
  fs.writeFileSync(path.join(values['log-dir'], 'online.txt'), said)
  const lines = said.split('\n')
  const failed = lines.filter(l => /^FAIL /.test(l))
  const passed = lines.filter(l => /^pass /.test(l)).length
  // It ended early, and has said less than it should.
  if (status !== 0 && !failed.length) failed.push(`FAIL  it ended with status ${status}: ${lines.filter(Boolean).slice(-3).join(' | ')}`)
  // Two for the session that isn't valid and four for the other, which is the only one where chat is looked at.
  if (!failed.length && passed < protocols.length * (mode ? 4 : 6)) failed.push(`FAIL  only ${passed} checks for ${protocols.length} versions`)
  const profile = lines.map(pluginProfile).find(Boolean) ?? null
  for (const line of failed) process.stderr.write(`${line}\n`)
  process.stderr.write(`online login${mode ? ` with --${mode}` : ''}: ${passed} of ${passed + failed.length} checks passed ` +
    `with ${protocols.length} versions, after ${Math.round((Date.now() - began) / 1000)} s` +
    `${profile ? `, ${profile.calls} calls of Refract, the slowest ${profile.slowestMs} ms` : ''}\n`)
  writeJson(values.out, { ok: !failed.length, passed, failed, profile, protocols })
  return failed.length ? 1 : 0
})
