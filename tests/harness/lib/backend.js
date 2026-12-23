// A Calcite 26.4.1 server for tests, in a throwaway folder. See docs/dev/TESTING.md, "backend".
//
// Settings follow Calcite's guide ($REF/calcite/docs/guide/start.md, configuration.md and
// proxies.md): server.properties as vanilla reads it, Calcite's own settings in
// calcite.properties, Velocity modern forwarding with `velocity-forwarding` and `velocity-secret`.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { writeDataPacks } from './data-pack.js'
import { onCleanup, startProcess, waitForLine } from './proc.js'
import { assertFree, waitForPort } from './ports.js'
import { cacheRoot, refRoot, repoRoot } from './paths.js'

// Install in Calcite's standard folder. Only older hosts need an explicit grant.
export function installPlugin (dir, bundle, explicit = process.env.REFRACT_EXPLICIT_GRANT === '1') {
  const plugins = path.join(dir, 'plugins')
  fs.mkdirSync(plugins, { recursive: true })
  if (explicit) {
    fs.copyFileSync(path.join(repoRoot(), 'plugin', 'capabilities.toml'), path.join(plugins, 'capabilities.toml'), fs.constants.COPYFILE_EXCL)
  }
  fs.copyFileSync(bundle, path.join(plugins, 'refract.calcite'), fs.constants.COPYFILE_EXCL)
}

/** A flat world, four blocks deep, the same every time: bedrock, two dirt, grass; plains. */
export const FLAT_LAYERS = '{"layers":[{"block":"minecraft:bedrock","height":1},{"block":"minecraft:dirt","height":2},{"block":"minecraft:grass_block","height":1}],"biome":"minecraft:plains"}'

/** The block the bot stands on at spawn in that world is at y = -61; its feet are at -60. */
export const FLAT_SURFACE_Y = -60

export function defaultCalcite () {
  if (process.env.REFRACT_CALCITE) return process.env.REFRACT_CALCITE
  const ref = refRoot()
  if (!ref) return null
  return path.join(ref, 'calcite-server', 'calcite', process.platform === 'win32' ? 'calcite.exe' : 'calcite')
}

// Java properties escaping for values: backslash, colon, equals, and leading spaces.
function propValue (v) {
  return String(v).replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/=/g, '\\=').replace(/^ /, '\\ ')
}

function writeProps (file, props) {
  const lines = ['# Written by the Refract test harness']
  for (const [k, v] of Object.entries(props)) lines.push(`${k}=${propValue(v)}`)
  fs.writeFileSync(file, lines.join('\n') + '\n')
}

/**
 * What `/profile plugins` says about Refract: `{ calls, meanUs, slowestMs, overBudget, faults }`, or null.
 * Calcite counts from when the plugin has loaded, over all its handlers, work in the background included.
 */
export function pluginProfile (line) {
  const said = /refract \S+ \(\w+\).* (\d+) calls?\s+([\d.]+) \S+ a call\s+max ([\d.]+) ms\s+(\d+) over budget, (\d+) faults?/.exec(line)
  if (!said) return null
  const [calls, meanUs, slowestMs, overBudget, faults] = said.slice(1).map(Number)
  return { calls, meanUs, slowestMs, overBudget, faults }
}

function sharedCacheDir () {
  return path.join(cacheRoot(), 'calcite-cache')
}

/**
 * What goes into plugins/refract/config.toml for these options of `startCalcite`, or null to leave the file as it is, or away. Where it is
 * `there` already it has somebody's settings, and only `pluginConfig` takes their place.
 */
export function settingsText ({ plugin, pluginConfig, fresh, sounds }, there = false) {
  if (pluginConfig == null && (there || !plugin)) return null
  const quiet = !fresh && !sounds && !/^newer_sounds/m.test(pluginConfig ?? '')
  if (pluginConfig == null && !quiet) return null
  return `${quiet ? 'newer_sounds = false\n' : ''}${pluginConfig ?? ''}`
}

/**
 * Which lines of `asked`, the text of a config.toml, the server whose log is `lines` has not read as they are. Refract says at the start what
 * it read. One from before it did so gets no fault, and neither does a list of names, which can be written in many ways.
 */
export function unread (asked, lines) {
  const said = lines.map(l => l.match(/\[refract\] Settings: (.*)$/)).find(Boolean)
  if (!said) return []
  const read = new Set(said[1].split(', '))
  return asked.split('\n').map(l => l.trim()).filter(line => {
    const [, key, value] = line.match(/^(\w+) = (true|false|-?\d+|".+")$/) ?? []
    return key && !read.has(value.startsWith('"') ? `${key} is set` : `${key} = ${value}`)
  })
}

/**
 * Starts Calcite. Options:
 * - `port` (required): where it listens, on 127.0.0.1;
 * - `calcite`: the executable (default `$REF/calcite-server/calcite/calcite[.exe]`, or
 *   REFRACT_CALCITE);
 * - `forwardingSecret`: turns on Velocity modern forwarding with this secret; `true` makes one;
 * - `gamemode` (default survival), `viewDistance` (default 4), `compressionThreshold`
 *   (default 256; -1 turns compression off), `properties` and `calciteProperties`: more settings;
 * - `beside`: other plugins to install, as .calcite files;
 * - `dataPacks`: names of our own data packs to put into the world (lib/data-pack.js);
 * - `pluginConfig`: the text of plugins/refract/config.toml (docs/dev/DEBUG.md lists what the trace
 *   and debug mode print); without it the plugin writes its defaults;
 * - `sounds`: leave `newer_sounds` as it comes. Otherwise it is off unless `pluginConfig` or `fresh` says something else, because the
 *   plugin fetches some megabytes from Mojang for each version that joins, and few tests are about that;
 * - `fresh`: a server nobody has set up. `server.properties` gets only what a test can't do without
 *   (where to listen, no login with Mojang, and what `properties` says) and there is no `calcite.properties` until Calcite
 *   writes its own. Stop such a server within three minutes: after that Calcite counts it as a live
 *   one at calcitemc.com. Its look for a newer build is off, as in any CI;
 * - `dir`: use this folder instead of a fresh one under the system's temp folder;
 * - `args`: what the executable is started with;
 * - `keep`: leave the folder after stop;
 * - `readyTimeoutMs` (default 120000: the first start downloads 5.7 MB of vanilla data).
 *
 * Returns `{ port, dir, logFile, secret, proc, command(line), stop() }`. The process is killed if
 * the harness exits, and `stop()` always ends it and removes the folder unless `keep` is set. With a plugin, `stop()`
 * first asks how long its calls took and leaves the answer in `profile`. `askProfile()` does so meanwhile.
 */
export async function startCalcite (opts) {
  const exe = opts.calcite || defaultCalcite()
  if (!exe || !fs.existsSync(exe)) {
    throw new Error(`no Calcite executable at ${exe ?? '(unset)'}: pass --calcite, or set REF or REFRACT_CALCITE`)
  }
  if (!opts.port) throw new Error('startCalcite needs a port')
  await assertFree([opts.port])
  const dir = opts.dir || fs.mkdtempSync(path.join(os.tmpdir(), 'refract-calcite-'))
  fs.mkdirSync(dir, { recursive: true })
  const secret = opts.forwardingSecret === true ? crypto.randomBytes(16).toString('hex') : (opts.forwardingSecret || null)

  // Running this tool accepts Minecraft's EULA for this throwaway server only, as Calcite's own
  // test rig does for its scratch servers.
  fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n')
  const needed = { 'server-ip': '127.0.0.1', 'server-port': opts.port, 'online-mode': false }
  // A second start in the same folder finds the file Calcite has written since.
  if (!opts.fresh || !fs.existsSync(path.join(dir, 'server.properties'))) writeProps(path.join(dir, 'server.properties'), opts.fresh ? { ...needed, ...opts.properties } : {
    ...needed,
    'enforce-secure-profile': false,
    'level-name': 'world',
    'level-seed': 'refract',
    'level-type': 'minecraft:flat',
    'generator-settings': FLAT_LAYERS,
    'generate-structures': false,
    gamemode: opts.gamemode || 'survival',
    difficulty: 'peaceful',
    'spawn-protection': 0,
    'view-distance': opts.viewDistance ?? 4,
    'simulation-distance': opts.viewDistance ?? 4,
    'max-players': 10,
    'white-list': false,
    'enable-status': true,
    motd: 'Refract test backend',
    'network-compression-threshold': opts.compressionThreshold ?? 256,
    'rate-limit': 0,
    'allow-flight': true,
    'sync-chunk-writes': false,
    ...opts.properties
  })
  if (!opts.fresh) writeProps(path.join(dir, 'calcite.properties'), {
    heartbeat: false,
    'auto-update': 'off',
    'auto-upgrade': false,
    language: 'en',
    ...(secret ? { 'velocity-forwarding': true, 'velocity-secret': secret } : {}),
    ...opts.calciteProperties
  })

  if (opts.dataPacks) writeDataPacks(path.join(dir, 'world'), opts.dataPacks)
  if (opts.plugin) installPlugin(dir, opts.plugin)
  for (const other of opts.beside ?? []) {
    fs.mkdirSync(path.join(dir, 'plugins'), { recursive: true })
    fs.copyFileSync(other, path.join(dir, 'plugins', path.basename(other)), fs.constants.COPYFILE_EXCL)
  }
  if (opts.capabilities) {
    fs.mkdirSync(path.join(dir, 'plugins'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'plugins', 'capabilities.toml'), opts.capabilities)
  }
  const settings = path.join(dir, 'plugins', 'refract', 'config.toml')
  const text = settingsText(opts, fs.existsSync(settings))
  if (text != null) {
    fs.mkdirSync(path.dirname(settings), { recursive: true })
    fs.writeFileSync(settings, text)
  }

  // Vanilla's data, downloaded once and kept in the harness cache, so each throwaway server
  // doesn't fetch it again.
  const shared = sharedCacheDir()
  if (fs.existsSync(shared)) {
    fs.mkdirSync(path.join(dir, 'cache'), { recursive: true })
    for (const f of fs.readdirSync(shared).filter(isVanilla)) fs.copyFileSync(path.join(shared, f), path.join(dir, 'cache', f))
  }

  const logFile = path.join(dir, 'harness-backend.log')
  const proc = startProcess(exe, opts.args ?? [], { cwd: dir, env: opts.fresh ? { CI: '1' } : undefined, logFile, label: 'calcite', onLine: opts.onLine })
  const handle = {
    port: opts.port,
    dir,
    logFile,
    secret,
    proc,
    profile: null,
    askProfile: () => askProfile(),
    command: (line) => { if (proc.alive()) proc.child.stdin.write(`${line}\n`) },
    async stop () {
      if (stopping) return stopping
      stopping = doStop()
      return stopping
    }
  }
  let stopping = null
  let ready = false
  async function askProfile () {
    const from = proc.lines.length
    handle.command('profile plugins')
    for (const until = Date.now() + 2000; Date.now() < until && proc.alive(); await new Promise(resolve => setTimeout(resolve, 10))) {
      for (const line of proc.lines.slice(from)) {
        const profile = pluginProfile(line)
        if (profile) return profile
      }
    }
    return null
  }
  const unregister = onCleanup(() => handle.stop())
  async function doStop () {
    unregister()
    if (opts.plugin && ready && proc.alive()) handle.profile = await askProfile()
    await proc.stop(30000, (c) => c.stdin.write('stop\n'))
    saveSharedCache(dir)
    if (opts.copyLogTo) {
      try { fs.copyFileSync(logFile, opts.copyLogTo) } catch {}
      // Calcite's report on a plugin that failed or went over its time names the packet, which the log doesn't.
      try { fs.cpSync(path.join(dir, 'crash-reports'), path.join(path.dirname(opts.copyLogTo), 'crash-reports'), { recursive: true }) } catch {}
    }
    if (!opts.keep) await removeDir(dir)
  }
  try {
    await waitForLine(proc, /Done \([\d.]+s\)!/, opts.readyTimeoutMs ?? 120000, 'Calcite\'s "Done" line')
    await waitForPort(opts.port, { timeoutMs: 10000, isAlive: proc.alive })
    ready = true
    const lost = unread(text ?? '', proc.lines)
    if (lost.length) throw new Error(`Refract hasn't read these settings: ${lost.join(', ')}`)
  } catch (e) {
    const tail = proc.lines.slice(-20).join('\n')
    await handle.stop()
    throw new Error(`Calcite did not become ready: ${e.message}\nlast lines:\n${tail}`)
  }
  return handle
}

function saveSharedCache (dir) {
  const shared = sharedCacheDir()
  const src = path.join(dir, 'cache')
  if (!fs.existsSync(src)) return
  fs.mkdirSync(shared, { recursive: true })
  for (const f of fs.readdirSync(src)) {
    if (!isVanilla(f)) continue
    const dst = path.join(shared, f)
    if (fs.existsSync(dst)) continue
    // Under its own name only when it is whole: another server may start and copy it meanwhile.
    const half = `${dst}.${process.pid}`
    fs.copyFileSync(path.join(src, f), half)
    try { fs.renameSync(half, dst) } catch { fs.rmSync(half, { force: true }) }
  }
}

const isVanilla = f => /^vanilla-.*\.data$/.test(f)

/** Removes a folder, retrying while Windows still holds files the process had open. */
export async function removeDir (dir) {
  for (let i = 0; i < 20; i++) {
    try { fs.rmSync(dir, { recursive: true, force: true }); return } catch { await new Promise(resolve => setTimeout(resolve, 250)) }
  }
}
