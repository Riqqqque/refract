// A real Velocity in front of the test server. Nobody needs one to use Refract: this checks that
// it works for those who have one. See docs/dev/TESTING.md, "Behind Velocity".
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { onCleanup, startProcess, waitForLine } from './proc.js'
import { assertFree, waitForPort } from './ports.js'
import { cacheRoot } from './paths.js'
import { removeDir } from './backend.js'

/** PaperMC's own download (https://papermc.io/downloads/velocity). It needs Java 25. */
export const VELOCITY = {
  version: '4.4.1', build: 1,
  sha256: 'b42e65870c967e066c4ec464fcebfa115658facb676e0cce6077116b094e0b78'
}

const sha256 = data => createHash('sha256').update(data).digest('hex')

/** The jar, downloaded once into the cache. Nothing but the pinned build is ever run. */
export async function velocityJar () {
  const { version, build, sha256: want } = VELOCITY
  const name = `velocity-${version}-${build}.jar`
  const file = path.join(cacheRoot(), 'velocity', name)
  if (fs.existsSync(file) && sha256(fs.readFileSync(file)) === want) return file
  const url = `https://fill-data.papermc.io/v1/objects/${want}/${name}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  const data = Buffer.from(await res.arrayBuffer())
  if (sha256(data) !== want) throw new Error(`${url} has the wrong checksum`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, data)
  return file
}

/** The settings that differ from Velocity's own, all on 127.0.0.1. `servers` are the names and ports of the servers behind it,
 * and a player comes to the first. The bots have no accounts and no keys from Mojang, so it is in offline mode, or in
 * online mode with a session service of our own. */
export function velocityConfig ({ port, servers, forwarding, onlineMode = false }) {
  return `config-version = "2.9"
bind = "127.0.0.1:${port}"
online-mode = ${onlineMode}
force-key-authentication = false
player-info-forwarding-mode = "${forwarding}"
forwarding-secret-file = "forwarding.secret"

[servers]
${Object.entries(servers).map(([name, at]) => `${name} = "127.0.0.1:${at}"`).join('\n')}
try = ["${Object.keys(servers)[0]}"]

[forced-hosts]

[advanced]
login-ratelimit = 0

[query]
enabled = false
port = ${port}
`
}

/** Velocity needs Java 25, which GitHub's machines have beside their usual one. */
const JAVA = process.env.REFRACT_JAVA || (process.env.JAVA_HOME_25_X64 ? path.join(process.env.JAVA_HOME_25_X64, 'bin', 'java') : 'java')

/** Starts Velocity in a throwaway folder. `forwarding` is `modern`, `legacy` or `none`. With `sessionServer`, the address
 * of a stand-in for Mojang's session service, it is in online mode and asks that one who a player is. */
export async function startVelocity ({ port, backendPort, servers = { calcite: backendPort }, sessionServer, secret, forwarding = 'modern', java = JAVA, copyLogTo }) {
  const jar = await velocityJar()
  await assertFree([port])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-velocity-'))
  fs.writeFileSync(path.join(dir, 'velocity.toml'), velocityConfig({ port, servers, forwarding, onlineMode: Boolean(sessionServer) }))
  fs.writeFileSync(path.join(dir, 'forwarding.secret'), secret)
  // Velocity counts its installations through bStats unless this says no.
  fs.mkdirSync(path.join(dir, 'plugins', 'bStats'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'plugins', 'bStats', 'config.txt'), 'enabled=false\nserver-uuid=00000000-0000-0000-0000-000000000000\nlog-errors=false\n')
  const logFile = path.join(dir, 'harness-velocity.log')
  const proc = startProcess(java, ['-Xms64M', '-Xmx384M', ...(sessionServer ? [`-Dmojang.sessionserver=${sessionServer}`] : []), '-jar', jar], { cwd: dir, logFile, label: 'velocity' })
  let stopping = null
  const stop = () => {
    stopping ??= (async () => {
      unregister()
      await proc.stop(15000, c => c.stdin.write('shutdown\n'))
      if (copyLogTo) try { fs.copyFileSync(logFile, copyLogTo) } catch {}
      await removeDir(dir)
    })()
    return stopping
  }
  const unregister = onCleanup(stop)
  try {
    await waitForLine(proc, /Done \([\d.,]+s\)!/, 60000, 'Velocity\'s "Done" line')
    await waitForPort(port, { timeoutMs: 10000, isAlive: proc.alive })
  } catch (e) {
    const tail = proc.lines.slice(-20).join('\n')
    await stop()
    throw new Error(`Velocity did not become ready: ${e.message}\nlast lines:\n${tail}`)
  }
  return { port, dir, proc, stop }
}

/**
 * Passes connections on from another loopback address, so the proxy sees the player come from
 * `from` while the server sees the proxy come from 127.0.0.1: only what the proxy forwards can
 * put `from` in the server's log.
 */
export async function relay ({ port, to, from }) {
  await assertFree([port])
  const sockets = new Set()
  const server = net.createServer(client => {
    const out = net.connect({ port: to, host: '127.0.0.1', localAddress: from })
    for (const [a, b] of [[client, out], [out, client]]) {
      sockets.add(a)
      a.setNoDelay()
      a.on('error', () => b.destroy())
      a.on('close', () => { sockets.delete(a); b.destroy() })
      a.pipe(b)
    }
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve))
  return { port, stop: () => new Promise(resolve => { for (const s of sockets) s.destroy(); server.close(resolve) }) }
}
