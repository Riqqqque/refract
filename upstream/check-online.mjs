// Direct online login checks against a local session service, with and without Refract.
//   node upstream/check-online.mjs --calcite <binary> --calcite-src <checkout> [--task <slot>]
//        [--bundle build/plugin/refract.calcite] [--trusted] [--expect-mismatch] [--heap-only] [--no-compression] [--record]
//   node upstream/check-online.mjs --legacy-online --calcite <binary> --bundle <path> [--task <slot>]
//
//   --legacy-clients 47,315,... selects a subset for a focused --legacy-online run.
//   --secure-chat with --legacy-online keeps enforce-secure-profile at Calcite's default, true. The local service has a
//   key and certifies each bot's chat key, as Mojang does for an account. From 1.19.3 on what they sign has to come
//   through. Up to 1.19.2 a game can't sign what 26.4.1 reads, so the server has to say no to it and keep them in, and
//   its log has to say once what the owner can do.
//   --any-chat in its place is the same with enforce-secure-profile=false, as the README tells that owner to set it: what
//   the older games say has to come through as not secure, and what the newer ones sign still as signed.
//
// Calcite's 778 and 779 session bots report the expected hasJoined value to the
// test in memory. Check the lookup and the returned identity on both ends, then
// require a login disconnect when the same service refuses that name. This tests
// Calcite's handling of local replies. No real player accounts are involved.
//
// --expect-mismatch is for a Calcite build from before the change: the 26.4 bot must then be
// refused, with Calcite's "Signature mismatch" line in the log.
//
// Run `npm ci` in tests/harness first. `calx` on PATH must be the toolchain the checkout builds
// with. Every server and bot it starts is stopped before it exits.

import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { collectTranslations } from '../tests/harness/lib/registry-audit.js'
import { translationFaults } from '../tests/harness/lib/e2e.js'
import { PROTOCOLS, toProtocol } from '../tests/harness/lib/versions.js'
import { refresh } from '../tests/harness/lib/compatibility.js'
import { FLAT_LAYERS, installPlugin, removeDir } from '../tests/harness/lib/backend.js'
import { runSessionBot } from '../tests/harness/lib/capture.js'
import { cacheRoot } from '../tests/harness/lib/paths.js'
import { assertFree, portsFor, waitForPort } from '../tests/harness/lib/ports.js'
import { startProcess, waitForLine } from '../tests/harness/lib/proc.js'
import { chatKeyService } from '../tests/harness/lib/chat-keys.js'
import { legacyLogin, loginEvidence, startSession } from './online-session.mjs'
import { sessionBot } from './bot.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback
const calcite = path.resolve(option('--calcite', process.env.REFRACT_CALCITE ?? ''))
const calciteSrc = path.resolve(option('--calcite-src', ''))
const bundle = path.resolve(option('--bundle', path.join(here, '..', 'build', 'plugin', 'refract.calcite')))
const ports = portsFor(option('--task', 'upstream-online'))
const compression = flag('--no-compression') ? -1 : 256
const secureChat = flag('--secure-chat')
const anyChat = flag('--any-chat')
const chatKeys = secureChat || anyChat ? chatKeyService() : null
const results = []

function check (what, ok, detail = '') {
  results.push(Boolean(ok))
  console.log(`${ok ? 'pass' : 'FAIL'}  ${what}${detail ? `: ${detail}` : ''}`)
}

/** Mojang's discovery document, pointing at the stand-in session server. */
function startDiscovery (port, verify) {
  const requests = []
  const server = http.createServer((req, res) => {
    requests.push(req.url)
    const json = (body) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    if (req.url === '/discovery') {
      json({
        environment: 'test',
        discovery: {
          session: { endpoints: { verify: { uri: verify } } },
          authentication: { endpoints: { getPublicKeys: { uri: `http://127.0.0.1:${port}/keys`, validUris: [] } } },
          player: null
        }
      })
    } else if (req.url === '/keys') {
      json({ profilePropertyKeys: [], playerCertificateKeys: chatKeys ? [{ publicKey: chatKeys.publicKey }] : [] })
    } else {
      res.writeHead(404).end()
    }
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${port}/discovery`, requests, close: () => new Promise((r) => server.close(() => r())) }))
  })
}

function props (file, values) {
  fs.writeFileSync(file, Object.entries(values).map(([k, v]) => `${k}=${String(v).replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/=/g, '\\=')}`).join('\n') + '\n')
}

/** Calcite in online mode, in a throwaway folder. `startCalcite` can't pass it the -D argument. */
async function withServer ({ plugin, discovery }, run) {
  await assertFree([ports.backend])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-online-'))
  fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n')
  props(path.join(dir, 'server.properties'), {
    'server-ip': '127.0.0.1',
    'server-port': ports.backend,
    'online-mode': true,
    'enforce-secure-profile': secureChat,
    'level-name': 'world',
    'level-seed': 'refract',
    'level-type': 'minecraft:flat',
    'generator-settings': FLAT_LAYERS,
    'generate-structures': false,
    gamemode: 'survival',
    difficulty: 'peaceful',
    'spawn-protection': 0,
    'view-distance': 4,
    'simulation-distance': 4,
    'max-players': 10,
    'network-compression-threshold': compression,
    'rate-limit': 0,
    'sync-chunk-writes': false
  })
  props(path.join(dir, 'calcite.properties'), {
    heartbeat: false,
    'auto-update': 'off',
    'auto-upgrade': false,
    language: 'en',
    ...(plugin && flag('--trusted') ? { 'trusted-plugins': 'refract' } : {})
  })
  if (plugin) installPlugin(dir, bundle)
  const shared = path.join(cacheRoot(), 'calcite-cache')
  if (fs.existsSync(shared)) {
    fs.mkdirSync(path.join(dir, 'cache'), { recursive: true })
    for (const f of fs.readdirSync(shared)) fs.copyFileSync(path.join(shared, f), path.join(dir, 'cache', f))
  }
  const proc = startProcess(calcite, [`-Dminecraft.api.discovery.host=${discovery}`], { cwd: dir, logFile: path.join(dir, 'server.log'), label: 'calcite' })
  try {
    await waitForLine(proc, /Done \([\d.]+s\)!/, 120000, 'Calcite\'s "Done" line')
    await waitForPort(ports.backend, { timeoutMs: 10000, isAlive: proc.alive })
    await run(proc, dir)
  } finally {
    await proc.stop(30000, (c) => c.stdin.write('stop\n'))
    const from = path.join(dir, 'cache')
    if (fs.existsSync(from)) {
      fs.mkdirSync(shared, { recursive: true })
      for (const f of fs.readdirSync(from)) {
        if (/^vanilla-.*\.data$/.test(f) && !fs.existsSync(path.join(shared, f))) fs.copyFileSync(path.join(from, f), path.join(shared, f))
      }
    }
    if (flag('--keep')) console.log(`kept ${dir}`)
    else await removeDir(dir)
  }
}

// Capture the private hasJoined marker in memory only, even under --keep.
async function join (proc, dir, protocol, tag, refuse = false) {
  const attempt = session.begin('Bot', refuse)
  const from = proc.lines.length
  const r = await runSessionBot({
    exe: bots.get(protocol), port: ports.backend, scenario: 'join',
    recordFile: path.join(dir, tag + '.rec')
  })
  const evidence = loginEvidence(protocol, r.record)
  const log = proc.lines.slice(from).join('\n')
  const chunks = Number(/(\d+) chunks/.exec(r.lines.join('\n'))?.[1] ?? 0)
  const joined = /\] logged in/.test(log)
  const chatted = /<Bot> hello/.test(log)
  const mismatch = /Signature mismatch, potential tampering detected!/.test(log)
  const identity = log.includes('UUID of player Bot is ' + attempt.uuid) && /Bot\[[^\]]*\] logged in/.test(log) &&
    evidence.profile?.username === 'Bot' && evidence.profile.uuid === attempt.uuid
  const noPlay = r.code === 0 && evidence.disconnected && !joined && !chatted &&
    !log.includes('UUID of player ') && chunks === 0
  const detail = `exit ${r.code}, ${chunks} chunks, ${attempt.count()} requests`
  const exact = evidence.authenticatedKey && attempt.matches(protocol, r.lines)
  return {
    detail, exact, identity, mismatch,
    played: r.code === 0 && joined && chatted && chunks > 0 && evidence.playing && !mismatch,
    refused: noPlay && evidence.reason === 'multiplayer.disconnect.unverified_username' &&
      !mismatch && log.includes("Username 'Bot' tried to join with an invalid session"),
    incompatible: evidence.reason === 'multiplayer.disconnect.incompatible',
    rejectedLocally: noPlay && attempt.count() === 0
  }
}

function accepted (protocol, result) {
  check(`${protocol} sends exactly one matching hasJoined request`, result.exact, result.detail)
  check(`${protocol} has the session profile on the server and client`, result.identity)
  check(`${protocol} reaches play, gets chunks and chats`, result.played)
  return result.exact && result.identity && result.played
}

// Rejection baseline only. These attempts cannot add to authenticated.
async function legacyRefusal (proc, protocol) {
  const username = 'Probe' + protocol
  const attempt = session.begin(username)
  const from = proc.lines.length
  const r = await legacyLogin(ports.backend, protocol, username)
  const log = proc.lines.slice(from).join('\n')
  const reason = r.kicked && JSON.parse(r.kicked)
  check(`${protocol} gets the plugin's online login refusal`,
    r.ended && !r.error && !r.encryptionRequested &&
    (reason?.text ?? reason) === 'This server cannot authenticate this client version.')
  check(`${protocol} has no session lookup, profile or play`,
    attempt.count() === 0 && !r.success && !r.states.includes('configuration') &&
    !r.states.includes('play') && !log.includes('UUID of player ') && !log.includes('] logged in'))
}

if (!fs.existsSync(calcite)) throw new Error('pass --calcite <calcite binary>')
if (!fs.existsSync(bundle)) throw new Error(`no bundle at ${bundle}: run plugin/build.sh first`)

if (flag('--legacy-online') && (flag('--heap-only') || flag('--expect-mismatch'))) {
  throw new Error('--legacy-online requires a host with legacy login')
}
const legacyProtocols = flag('--legacy-clients')
  ? option('--legacy-clients', '').split(',').map(toProtocol)
  : PROTOCOLS.filter(id => id < (chatKeys ? 776 : 778))
if (flag('--legacy-clients') && (!flag('--legacy-online') || legacyProtocols.some(id => !PROTOCOLS.includes(id) || id >= 778) ||
    new Set(legacyProtocols).size !== legacyProtocols.length)) {
  throw new Error('Use --legacy-online with a list of distinct release protocols below 778')
}
if (chatKeys && (!flag('--legacy-online') || flag('--record') || legacyProtocols.some(id => id >= 776) || (secureChat && anyChat))) {
  throw new Error('--secure-chat or --any-chat goes with --legacy-online, for protocols below 776, and records nothing')
}
const authenticated = {}
if (flag('--record') && (compression < 0 || flag('--heap-only') || flag('--expect-mismatch') || flag('--trusted') || process.env.REFRACT_EXPLICIT_GRANT === '1')) {
  throw new Error('Only a standard drop-in installation can record online results')
}

// Check both encrypted admission and rejection before recording a protocol.
if (!flag('--heap-only') && !flag('--expect-mismatch')) {
  const { startLegacySession } = await import('./legacy-session.mjs')
  const { olderSessionClient } = await import('./older-client.mjs')
  const { legacySessionClient } = await import('./legacy-client.mjs')
  const mock = await startLegacySession(ports.spare[0])
  let local
  try {
    local = await startDiscovery(ports.spare[1], mock.url)
    await withServer({ plugin: true, discovery: local.url }, async proc => {
      check('the plugin loads', proc.lines.some(line => /Loaded plugin refract /.test(line)))
      for (const protocol of legacyProtocols) {
        const connect = protocol >= 776 ? legacySessionClient : olderSessionClient
        const start = results.length
        const name = 'Probe' + protocol
        for (const refuse of chatKeys ? [false] : [true, false]) {
          const attempt = mock.begin(name, refuse)
          const from = proc.lines.length
          const tag = `${protocol} ${refuse ? 'invalid' : 'valid'} session`
          try {
            const translations = refuse ? null : collectTranslations(protocol)
            const r = await connect(protocol, ports.backend, { ...attempt, compression, keys: chatKeys?.certify(attempt.uuid), observe: translations?.observe })
            const marker = refuse ? `Username '${name}' tried to join with an invalid session` : `${name} lost connection: Disconnected`
            await waitForLine(proc, new RegExp(marker), 5000, marker)
            const log = proc.lines.slice(from).join('\n')
            check(`${tag} matches one local join and one lookup`, r.announced === protocol && r.exact && attempt.matches())
            if (refuse) {
              check(`${tag} gets an encrypted refusal without a profile or play`,
                r.refused && !r.identity && !r.played && !r.chunks && log.includes(marker) &&
                !log.includes('UUID of player ') && !log.includes('] logged in') && !log.includes(`<${name}>`))
            } else {
              const { issues } = translations.result()
              check(`${tag} resolves translated registries and Play IDs`, !issues.length, JSON.stringify(issues[0]))
              check(`${tag} uses the verified UUID on both sides`,
                r.identity && log.includes(`UUID of player ${name} is ${attempt.uuid}`) &&
                log.includes(`${name}[`) && log.includes('] logged in'))
              if (secureChat && protocol <= 760) {
                check(`${tag} is told why neither a message nor /me goes through, stays in, and gets an answer to /help`, r.unheard && !log.includes(`<${name}>`) && !log.includes(`* ${name}`))
                continue
              }
              check(`${tag} reaches Play, loads ground, ${secureChat ? 'signs what they say' : 'chats'} and leaves`,
                r.played && log.includes(`<${name}> probe-`) && log.includes(marker), `${r.chunks} chunks`)
              // The server marks what nobody signed.
              if (chatKeys) check(`${tag} is heard as ${protocol <= 760 ? 'not secure' : 'signed'}`, log.includes(`[Not Secure] <${name}> probe-`) === protocol <= 760)
            }
          } catch (err) {
            const { joins, lookups } = attempt.counts()
            check(tag, false, `${err.message} (${joins} joins, ${lookups} lookups)`)
          }
        }
        if (results.slice(start).every(Boolean)) authenticated[protocol] = { online: true }
      }
      if (chatKeys) {
        const said = proc.lines.filter(line => /WARN\]: .*can't chat on this server/.test(line)).length
        const wanted = secureChat && legacyProtocols.some(id => id <= 760) ? 1 : 0
        check('the log says who can\'t chat, once and only where it happens', said === wanted, `${said} times`)
      }
      // How long its calls took, for whoever reads this.
      proc.child.stdin.write('profile plugins\n')
      await waitForLine(proc, /refract .* over budget/, 5000, 'the profile').then(line => console.log(line), () => {})
      const faults = translationFaults(proc.lines.join('\n'))
      check('no translation errors or plugin budget faults', !faults.length, faults[0])
    })
  } finally {
    await local?.close()
    await mock.close()
  }
  if (flag('--legacy-online')) {
    if (results.every(Boolean) && flag('--record')) refresh(authenticated)
    process.exit(results.every(Boolean) ? 0 : 1)
  }
}

if (!fs.existsSync(path.join(calciteSrc, 'src', 'rig', 'session.calx'))) throw new Error('pass --calcite-src <calcite checkout>')
const bots = new Map([778, 779].map(p => [p, sessionBot(calciteSrc, p, { reportAuthentication: true })]))
const session = await startSession(ports.spare[0])
let discovery
try {
  discovery = await startDiscovery(ports.spare[1], session.url)
  console.log('# Calcite in online mode without the plugin')
  await withServer({ plugin: false, discovery: discovery.url }, async (proc, dir) => {
    accepted(779, await join(proc, dir, 779, 'now'))
    const old = await join(proc, dir, 778, 'old')
    check('778 is incompatible before verification', old.rejectedLocally && old.incompatible, old.detail)
  })

  console.log('# Calcite in online mode with the plugin')
  await withServer({ plugin: true, discovery: discovery.url }, async (proc, dir) => {
    check('the plugin loads', proc.lines.some(l => /Loaded plugin refract /.test(l)))
    for (const protocol of [778, 779]) {
      if (protocol === 778 && flag('--expect-mismatch')) {
        const old = await join(proc, dir, protocol, 'mismatch')
        check('778 fails with a signature mismatch before verification', old.rejectedLocally && old.mismatch, old.detail)
        continue
      }
      const denied = await join(proc, dir, protocol, 'deny-' + protocol, true)
      check(`${protocol} makes one matching request answered with 204`, denied.exact, denied.detail)
      check(`${protocol} gets an invalid-session disconnect without a profile or play`, denied.refused)
      const allowed = await join(proc, dir, protocol, 'allow-' + protocol)
      if (accepted(protocol, allowed)) authenticated[protocol] = { online: true }
    }
    if (flag('--heap-only') || flag('--expect-mismatch')) {
      for (const protocol of [776, 777]) await legacyRefusal(proc, protocol)
    }
    check('no translation errors or plugin budget faults',
      translationFaults(proc.lines.join('\n')).length === 0)
  })
} finally {
  await discovery?.close()
  await session.close()
}

const failed = results.filter(ok => !ok).length
console.log(`${results.length - failed} passed, ${failed} failed`)
if (!failed && flag('--record') && !flag('--trusted') && !flag('--expect-mismatch')) {
  refresh(authenticated)
}
process.exit(failed === 0 ? 0 : 1)
