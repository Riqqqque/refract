// The server a client joins: Calcite with Refract, or Mojang's own server of the client's version
// to compare with. Both are flat worlds on this machine's loopback address, in offline mode.

import fs from 'node:fs'
import path from 'node:path'
import { onCleanup, startProcess, waitForLine } from '../proc.js'
import { assertFree, waitForPort } from '../ports.js'
import { startCalcite } from '../backend.js'
import { offlineUuid } from './mojang.js'

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/** Adds `ask`, which types a command and returns the first answer that matches. */
function withConsole (server) {
  const { lines } = server
  return {
    ...server,
    async ask (line, re, timeoutMs = 5000) {
      const from = lines.length
      server.command(line)
      const deadline = Date.now() + timeoutMs
      for (;;) {
        const hit = lines.slice(from).find(l => re.test(l))
        if (hit) return hit
        if (Date.now() > deadline) throw new Error(`the server did not answer "${line}" with ${re}`)
        await sleep(25)
      }
    },
    async waitFor (re, timeoutMs, from = 0) {
      const deadline = Date.now() + timeoutMs
      for (;;) {
        const hit = lines.slice(from).find(l => re.test(l))
        if (hit) return hit
        if (Date.now() > deadline) throw new Error(`no ${re} in the server's log within ${timeoutMs} ms`)
        await sleep(50)
      }
    }
  }
}

/** Files the server wrote when it, or a plugin on it, failed. Gone with its folder when it stops. */
function crashReports (dir) {
  const at = path.join(dir, 'crash-reports')
  return fs.existsSync(at) ? fs.readdirSync(at).map(f => path.join(at, f)) : []
}

/** The settings for a scene's `world`: `natural` is one the game makes itself, always the same. */
export function worldOf (name) {
  if (name !== 'natural') throw new Error(`no world ${name}: leave it out for the flat one, or say natural`)
  return { 'level-type': 'minecraft:normal', 'generator-settings': '{}', 'generate-structures': true, 'view-distance': 8, 'simulation-distance': 4 }
}

/** `beside` are other plugins on the server, as .calcite files. With a `forwardingSecret` only Velocity gets in. */
export async function calciteServer ({ port, dir, calcite, plugin, beside, settings, operator, logFile, properties, args, forwardingSecret, calciteProperties }) {
  if (settings) {
    fs.mkdirSync(path.join(dir, 'plugins', 'refract'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'plugins', 'refract', 'config.toml'), settings)
  }
  // Not with `op`: a server that has never seen the name takes it for another player's, in lower case.
  if (operator) {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'ops.json'), JSON.stringify([{ uuid: offlineUuid(operator), name: operator, level: 4, bypassesPlayerLimit: false }]))
  }
  const backend = await startCalcite({ port, calcite, plugin, beside, dir, gamemode: 'survival', copyLogTo: logFile, properties, args, forwardingSecret, calciteProperties })
  return translating(backend, { port, dir, feet: -60 })
}

/**
 * A server nobody has set up: Calcite has run there once by itself, then its owner put `refract.calcite` in
 * `plugins/` and started it again. Only the port, the login and the seed are ours. The world is an ordinary one.
 */
export async function freshServer ({ port, dir, calcite, plugin, feet, budgetMs, logFile }) {
  const common = { port, calcite, dir, fresh: true, properties: { 'level-seed': 'refract' } }
  const first = await startCalcite({ ...common, keep: true })
  await first.stop()
  const capabilities = budgetMs && `[plugins.refract]\ntick-budget-ms = ${Number(budgetMs)}\n`
  return translating(await startCalcite({ ...common, plugin, capabilities, copyLogTo: logFile }), { port, dir, feet })
}

/** The server's handle, once Refract has loaded. `feet` is the height of the player's feet where the scene is. */
async function translating (backend, { port, dir, feet }) {
  if (!backend.proc.lines.some(l => /Loaded plugin refract /.test(l))) {
    await backend.stop()
    throw new Error('Refract did not load')
  }
  return withConsole({
    kind: 'calcite',
    port,
    feet,
    modern: true,
    lines: backend.proc.lines,
    command: backend.command,
    crashes: () => crashReports(dir),
    /** How long Refract's calls took, once the server has stopped. */
    profile: () => backend.profile,
    stop: () => backend.stop()
  })
}

export async function vanillaServer ({ port, dir, installed, minor, logFile }) {
  await assertFree([port])
  fs.mkdirSync(dir, { recursive: true })
  // Accepts Minecraft's EULA for this throwaway test server only.
  fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n')
  const props = {
    'server-ip': '127.0.0.1',
    'server-port': port,
    'online-mode': false,
    'enforce-secure-profile': false,
    // On by default from 26.3.
    'white-list': false,
    'level-type': minor >= 19 ? 'minecraft\\:flat' : minor >= 16 ? 'flat' : 'FLAT',
    'generate-structures': false,
    gamemode: minor >= 14 ? 'survival' : 0,
    difficulty: minor >= 14 ? 'peaceful' : 0,
    'spawn-protection': 0,
    'view-distance': 4,
    'allow-flight': true,
    'snooper-enabled': false,
    motd: 'Refract control'
  }
  fs.writeFileSync(path.join(dir, 'server.properties'), Object.entries(props).map(([k, v]) => `${k}=${v}\n`).join(''))
  const proc = startProcess(installed.java.java, ['-Xmx1G', '-jar', installed.serverJar, 'nogui'], { cwd: dir, logFile, label: 'vanilla server' })
  let stopping = null
  const stop = () => {
    stopping ??= (async () => {
      unregister()
      await proc.stop(30000, (c) => c.stdin.write('stop\n'))
      fs.rmSync(dir, { recursive: true, force: true })
    })()
    return stopping
  }
  const unregister = onCleanup(stop)
  try {
    await waitForLine(proc, /Done \([\d.,]+s\)!/, 180000, 'the server\'s "Done" line')
    await waitForPort(port, { timeoutMs: 10000, isAlive: proc.alive })
  } catch (e) { await stop(); throw e }
  return withConsole({
    kind: 'vanilla',
    port,
    feet: minor >= 18 ? -60 : 4,
    modern: false,
    lines: proc.lines,
    command: (line) => { if (proc.alive()) proc.child.stdin.write(`${line}\n`) },
    crashes: () => crashReports(dir),
    stop
  })
}
