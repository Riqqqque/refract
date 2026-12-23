#!/usr/bin/env node
// The newer-textures prototype through the packaged plugin. See docs/dev/LEGACY_TEXTURES.md.
import fs from 'node:fs'
import path from 'node:path'
import { cli, run, writeJson } from '../lib/cli.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { slotFor, taskFrom } from '../lib/ports.js'
import { runFetching } from '../lib/texture-fetch.js'
import { runAsked } from '../lib/textures-asked.js'
import { runSounds } from '../lib/textures-sounds.js'
import { runEarly, runFirstStart, runFresh, runRestarts, runSlowAnswer, runTextures, runUpdate } from '../lib/textures.js'
import { PROTOCOLS, toProtocol } from '../lib/versions.js'

const USAGE = `usage: node bin/textures.js (--task <name> | --slot <n>) [options]

Puts refract.calcite in the plugins folder of a server nobody has set up, restarts it and joins with
every version: each gets its pack, with no setting, address or port given. Then lets the plugin fetch
its textures on a new server, and from servers that get it wrong. Last it joins with bots that accept,
decline, lose or ignore the pack, and checks which blocks and items reach each and what the server
keeps, and with 1.8 bots that are asked in the chat. One server runs at a time.

  --clients <a,b>    default 1.8.9,1.14.4,1.16.5,1.20.1,1.21.1,1.21.4,1.21.11, or "none"
  --fresh <a,b>      which join the server nobody has set up, default "all", or "none"
  --restarts <a,b>   also join a server that is restarted, hot where the system can, and then stopped
                     and started (default "none")
  --update-from <file>  also put this older refract.calcite on a server, play on it, and put the new one in its place
  --slow-answer <a,b>  also join a server with a resource pack of its own and take 35 seconds to answer,
                     all at once (default "none")
  --empty <a,b>      also join a server that has just got Refract and stood empty until it paused
                     (default "none")
  --busy <a,b>       also join one on a machine that had far too much to do while the packs were made.
                     It loads every core, so run it where nobody else works (default "none")
  --tight <a,b>      also join one that gave the plugin a tenth of the usual time while the packs were made
                     (default "none")
  --early <a,b>      also join one while it makes its packs, all at once (default "none")
  --sounds <a,b>     also join one that makes the packs with the newer sounds, before and after they are there. It fetches
                     the recordings from Mojang, up to 5 MB for each version (default "none")
  --fetch <a,b>      only these fetches, or "none" (default all)
  --no-asked         leave out the message on 1.8
  --pack-plugin <path>  the --clients also join a server with this test plugin, which brings files of its own for the
                     game (bash tests/harness/plugins/build.sh pack)
  --plugin <path>    default build/plugin/refract.calcite
  --calcite <exe>    default $REF/calcite-server/calcite/calcite[.exe]
  --log-dir <dir>    default tests/harness/.cache/textures/<time>
  --out <file>       where the report goes (default standard output)`

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' },
    slot: { type: 'string' },
    clients: { type: 'string', default: '1.8.9,1.14.4,1.16.5,1.20.1,1.21.1,1.21.4,1.21.11' },
    fresh: { type: 'string', default: 'all' },
    restarts: { type: 'string', default: 'none' },
    'update-from': { type: 'string' },
    'slow-answer': { type: 'string', default: 'none' },
    empty: { type: 'string', default: 'none' },
    busy: { type: 'string', default: 'none' },
    tight: { type: 'string', default: 'none' },
    early: { type: 'string', default: 'none' },
    sounds: { type: 'string', default: 'none' },
    fetch: { type: 'string' },
    'no-asked': { type: 'boolean' },
    'pack-plugin': { type: 'string' },
    plugin: { type: 'string' },
    calcite: { type: 'string' },
    'log-dir': { type: 'string' },
    out: { type: 'string' }
  })
  const log = m => process.stderr.write(`[textures] ${m}\n`)
  const plugin = path.resolve(values.plugin || path.join(repoRoot(), 'build', 'plugin', 'refract.calcite'))
  if (!fs.existsSync(plugin)) throw new Error('Run bash plugin/build.sh first or supply --plugin')
  const logDir = values['log-dir'] || path.join(cacheRoot(), 'textures', String(Date.now()))
  const slot = slotFor(taskFrom(values))
  const only = values.fetch?.split(',')
  let fresh = { ok: true, runs: [], problems: [] }
  if (values.fresh !== 'none') {
    const protocols = values.fresh === 'all' ? PROTOCOLS : values.fresh.split(',').map(v => toProtocol(v.trim()))
    fresh = await runFresh({ protocols, task: slot, plugin, calcite: values.calcite, logDir: path.join(logDir, 'fresh'), log }).catch(e => ({ ok: false, runs: [], problems: [e.stack] }))
    log(`a server nobody has set up: ${fresh.ok ? 'PASS' : 'FAIL'} ${fresh.problems.join(' | ')}`)
    for (const r of [...fresh.runs, ...fresh.silent ?? []]) log(`  ${r.answer}: ${r.problems.length ? r.problems.slice(0, 6).join(' | ') : 'ok'}`)
  }
  let restarts = { ok: true, runs: [], problems: [] }
  if (values.restarts !== 'none') {
    restarts = await runRestarts({ protocols: values.restarts.split(',').map(v => toProtocol(v.trim())), task: slot, plugin, calcite: values.calcite, logDir: path.join(logDir, 'restarts'), log })
    log(`a server that restarts: ${restarts.ok ? 'PASS' : 'FAIL'} ${restarts.problems.join(' | ')} ${JSON.stringify(restarts.took)}, ${restarts.hot} hot`)
    for (const r of restarts.runs) log(`  ${r.answer}: ${r.problems.length ? r.problems.slice(0, 6).join(' | ') : 'ok'}`)
  }
  const updates = []
  // Without and with a grant its owner wrote down for the version before.
  for (const grant of values['update-from'] ? [false, true] : []) {
    const update = await runUpdate({ protocols: ['1.8.9', '1.12.2', '1.16.5', '1.20.1', '1.21.4', '26.4.1'].map(toProtocol), before: path.resolve(values['update-from']), plugin, grant, task: slot, calcite: values.calcite, logDir: path.join(logDir, grant ? 'update-with-grant' : 'update'), log })
    updates.push(update)
    log(`an update${grant ? ' with a grant in capabilities.toml' : ''}: ${update.ok ? 'PASS' : 'FAIL'} ${update.problems.join(' | ')} ${update.before} -> ${update.after}, packs ${JSON.stringify(update.packs)}`)
    for (const r of update.runs) log(`  ${r.answer}: ${r.problems.length ? r.problems.slice(0, 6).join(' | ') : 'ok'}`)
  }
  let slow = { ok: true, runs: [] }
  if (values['slow-answer'] !== 'none') {
    slow = await runSlowAnswer({ protocols: values['slow-answer'].split(',').map(v => toProtocol(v.trim())), task: slot, plugin, calcite: values.calcite, logDir: path.join(logDir, 'slow-answer'), log })
    log(`a slow answer about the server's own pack: ${slow.ok ? 'PASS' : 'FAIL'}`)
    for (const r of slow.runs) log(`  ${r.answer}: ${r.problems.length ? r.problems.slice(0, 6).join(' | ') : 'ok'}, longest silence ${r.silence} ms`)
  }
  const firstStarts = []
  for (const when of ['empty', 'busy', 'tight']) {
    if (values[when] === 'none') continue
    const first = await runFirstStart({ when, protocols: values[when].split(',').map(v => toProtocol(v.trim())), task: slot, plugin, calcite: values.calcite, logDir: path.join(logDir, when), log })
    firstStarts.push(first)
    log(`a first start, ${when}: ${first.ok ? 'PASS' : 'FAIL'} ${first.problems.join(' | ')} up after ${first.startedAfter} ms, packs ${first.packsAfter} ms later${first.pausedFirst ? ', after the pause' : ''}, ${first.dropped} calls dropped, the slowest took ${first.profile?.slowestMs} ms`)
    for (const r of first.runs) log(`  ${r.answer}: ${r.problems.length ? r.problems.slice(0, 6).join(' | ') : 'ok'}`)
  }
  if (values.early !== 'none') {
    const early = await runEarly({ protocols: values.early.split(',').map(v => toProtocol(v.trim())), task: slot, plugin, calcite: values.calcite, logDir: path.join(logDir, 'early'), log })
    firstStarts.push(early)
    log(`players who come while the packs are made: ${early.ok ? 'PASS' : 'FAIL'} ${early.problems.join(' | ')}`)
    for (const r of early.runs) log(`  ${r.answer}: ${r.problems.length ? r.problems.slice(0, 6).join(' | ') : 'ok'}, in the world after ${r.times?.spawn} ms${r.times?.pack ? `, and the pack after ${r.times.pack}` : ''}`)
  }
  let sounds = { ok: true, runs: [], problems: [] }
  if (values.sounds !== 'none') {
    sounds = await runSounds({ protocols: values.sounds.split(',').map(v => toProtocol(v.trim())), task: slot, plugin, calcite: values.calcite, logDir: path.join(logDir, 'sounds'), log })
    log(`the newer sounds: ${sounds.ok ? 'PASS' : 'FAIL'} ${sounds.dropped} calls dropped ${sounds.problems.join(' | ')}`)
  }
  const fetching = values.fetch === 'none' ? { ok: true, cases: [] } : await runFetching({ task: slot, plugin, calcite: values.calcite, logDir: path.join(logDir, 'fetch'), log, only })
  const clients = []
  for (const client of values.clients.split(',').filter(c => c !== 'none')) {
    const protocol = toProtocol(client.trim())
    try {
      clients.push(await runTextures({ protocol, task: slot, plugin, packPlugin: values['pack-plugin'], calcite: values.calcite, logDir: path.join(logDir, String(protocol)), log }))
    } catch (e) {
      clients.push({ protocol, ok: false, error: e.stack, runs: [] })
    }
  }
  if (!values['no-asked']) clients.push(await runAsked({ task: slot, plugin, calcite: values.calcite, logDir: path.join(logDir, 'asked'), log }).catch(e => ({ protocol: 47, ok: false, error: e.stack, runs: [] })))
  for (const c of clients) {
    log(`${c.protocol}: ${c.ok ? 'PASS' : 'FAIL'}${c.error ? ` ${c.error}` : ''}`)
    for (const r of c.runs) log(`  ${r.answer}: ${r.problems.length ? r.problems.slice(0, 6).join(' | ') : 'ok'} ${JSON.stringify(r.times)}`)
  }
  const summary = { ok: fresh.ok && restarts.ok && updates.every(u => u.ok) && slow.ok && firstStarts.every(f => f.ok) && sounds.ok && fetching.ok && clients.every(c => c.ok), logDir, fresh, restarts, updates, slow, firstStarts, sounds, fetching, clients }
  writeJson(values.out, summary)
  return summary.ok ? 0 : 1
})
