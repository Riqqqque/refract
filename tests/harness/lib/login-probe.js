// Probe the native plugin directly with minecraft-protocol.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import mc from 'minecraft-protocol'
import { startCalcite } from './backend.js'
import { portsFor } from './ports.js'
import { cacheRoot } from './paths.js'
import { clientLibrary, gameVersionOf, toProtocol } from './versions.js'

/**
 * The server list ping at `version`: the protocol and version name the answer gives. `announce`
 * is the protocol number to put in the handshake when it isn't `version`'s own (`clientLibrary`).
 */
export async function pingAt ({ port, version, announce = null, timeoutMs = 10000 }) {
  const options = { host: '127.0.0.1', port, version, closeTimeout: timeoutMs }
  const pending = mc.ping(options)
  // minecraft-protocol sets the protocol from the version at once, and writes it on connect.
  if (announce !== null) options.protocolVersion = announce
  const res = await pending
  return { protocol: res?.version?.protocol ?? null, name: res?.version?.name ?? null, latency: res?.latency ?? null }
}

/** A key pair standing in for a player's chat signing key; Mojang's signatures on it are made up. */
function madeUpProfileKeys () {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  return { public: publicKey, private: privateKey, expiresOn: new Date(Date.now() + 3600000), signature: Buffer.alloc(512, 1), signatureV2: Buffer.alloc(512, 2) }
}

/**
 * Logs a client of `version` in directly on `port`, and reports what came: compression,
 * encryption, `success`, the state the client ends in, and a kick if there was one. It waits
 * `settleMs` after the login ends to see whether the connection stays up.
 */
export function loginAt ({ port, version, announce = null, username = 'RefractBot', timeoutMs = 15000, settleMs = 1500, signedKey = false }) {
  return new Promise((resolve) => {
    const result = { compress: null, encryptionRequested: false, encrypted: false, signedResponse: false, success: null, states: [], kicked: null, error: null, ended: false }
    const options = { host: '127.0.0.1', port, version, username, auth: 'offline', hideErrors: true }
    const client = mc.createClient(options)
    if (announce !== null) options.protocolVersion = announce
    if (signedKey) {
      client.profileKeys = madeUpProfileKeys()
      result.signedResponse = true
    }
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      // Told to end once it has, minecraft-protocol starts a timer of 30 seconds that nothing stops, and the program stays.
      if (!client.ended) try { client.end('probe done') } catch {}
      resolve(result)
    }
    const timer = setTimeout(() => {
      result.error = result.error ?? `timed out after ${timeoutMs} ms`
      finish()
    }, timeoutMs)
    client.on('state', (now) => {
      result.states.push(now)
      if (now === 'play' || now === 'configuration') setTimeout(finish, settleMs)
    })
    client.on('packet', (data, meta) => {
      if (meta.state !== 'login') return
      if (meta.name === 'compress') result.compress = data.threshold
      if (meta.name === 'encryption_begin') result.encryptionRequested = true
      if (meta.name === 'success') {
        result.success = { uuid: data.uuid, username: data.username, properties: data.properties ?? null }
        result.encrypted = Boolean(client.cipher)
      }
      if (meta.name === 'disconnect') result.kicked = data.reason
    })
    client.on('kick_disconnect', (p) => { result.kicked = p.reason })
    // Once the probe is done with the client, a reset from stopping Calcite is not the login's.
    client.on('error', (e) => { if (!finished) result.error = e.message })
    client.on('end', () => {
      result.ended = true
      finish()
    })
  })
}

export async function runLoginProbe (opts) {
  const log = opts.log || (() => {})
  const ports = portsFor(opts.task)
  const logDir = opts.logDir || path.join(cacheRoot(), 'login-probe', `${String(opts.task).replace(/[^\w.-]/g, '_')}-${Date.now()}`)
  fs.mkdirSync(logDir, { recursive: true })
  const report = { ok: false, logDir, clients: [], error: null }
  let backend
  try {
    backend = await startCalcite({ port: ports.backend, calcite: opts.calcite, plugin: opts.plugin, copyLogTo: path.join(logDir, 'backend.log') })
    if (!backend.proc.lines.some(l => /Loaded plugin refract /.test(l))) throw new Error('Refract failed to load')
    for (const c of opts.clients) {
      const protocol = toProtocol(c)
      const version = gameVersionOf(protocol)
      const lib = clientLibrary(protocol)
      const entry = { client: c, protocol, version, library: lib.derived ? `${lib.version} announcing ${protocol}` : lib.version, ping: null, login: null }
      try {
        entry.ping = await pingAt({ port: ports.backend, version: lib.version, announce: lib.derived ? lib.announce : null })
      } catch (e) {
        entry.ping = { error: e.message }
      }
      entry.login = await loginAt({ port: ports.backend, version: lib.version, announce: lib.derived ? lib.announce : null, signedKey: Boolean(opts.signedKey) && (protocol === 759 || protocol === 760) })
      log(`${version} (${protocol}): ping ${JSON.stringify(entry.ping)}; login ${JSON.stringify(entry.login)}`)
      report.clients.push(entry)
    }
  } catch (e) {
    report.error = e.message
  } finally {
    if (backend) await backend.stop()
  }
  report.ok = !report.error && report.clients.every((c) => c.ping?.protocol === c.protocol && c.login?.success && !c.login.error)
  fs.writeFileSync(path.join(logDir, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  return report
}
