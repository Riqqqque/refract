#!/usr/bin/env node
// Bedrock players and players on older Java versions on one server in online mode, who see and hear each other.
// "Beside a Bedrock bridge" in docs/dev/TESTING.md.
import { randomBytes, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { anyone, MINEFLAYER } from '../lib/anyone.js'
import { startCalcite } from '../lib/backend.js'
import { chatKeyService } from '../lib/chat-keys.js'
import { cli, run, writeJson } from '../lib/cli.js'
import { translationFaults } from '../lib/e2e.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { portsFor, taskFrom } from '../lib/ports.js'
import { startSessionServer } from '../lib/session-server.js'
import { READY_WITHIN, takePacks, until } from '../lib/textures.js'
import { gameVersionOf, toProtocol } from '../lib/versions.js'

// What a bridge speaks to the server: the newest version, which Refract leaves alone.
const NEWEST = 779
// The newest version that signs in a way 26.4.1 can't check.
const UNSIGNED = 760
// The oldest version whose players have a key for their chat.
const KEYED = 759
// A bridge has no key to sign with, so Calcite takes what its players say here.
const CHAT = 'calcite:local_chat_v1'
const BEDROCK = ['.BedOne', '.BedTwo']

const USAGE = `usage: node bin/bedrock-play.js (--task <name> | --slot <n>) [options]

Starts a Calcite in online mode with Refract and the test plugin \`bridge\`, which lets players in from this machine as a Bedrock
bridge does, and a stand-in for Mojang's session service. One Bedrock player joins, then the older ones, then another Bedrock player.
All of them have to see and hear each other. Then the first leaves and comes back. No Bedrock client is needed, and none is tested.

  --clients <a,b,...>  older versions, up to 26.1, default 1.8.9,1.12.2,1.16.5,1.19.2,1.21
  --secure-chat        with enforce-secure-profile=true: 1.19.2 and older can't be heard then
  --bridge <path>      default build/plugin/bridge.calcite, which \`bash tests/harness/plugins/build.sh bridge\` makes
  --plugin <path>      default build/plugin/refract.calcite
  --calcite <exe>      default $REF/calcite-server/calcite/calcite[.exe]
  --log-dir <dir>      default tests/harness/.cache/bedrock-play/<time>
  --out <file>         where the report goes (default standard output)`

run(async () => {
  const built = name => path.join(repoRoot(), 'build', 'plugin', `${name}.calcite`)
  const { values } = cli(USAGE, {
    task: { type: 'string' },
    slot: { type: 'string' },
    clients: { type: 'string', default: '1.8.9,1.12.2,1.16.5,1.19.2,1.21' },
    'secure-chat': { type: 'boolean', default: false },
    bridge: { type: 'string', default: built('bridge') },
    plugin: { type: 'string', default: built('refract') },
    calcite: { type: 'string' },
    'log-dir': { type: 'string', default: path.join(cacheRoot(), 'bedrock-play', String(Date.now())) },
    out: { type: 'string' }
  })
  const log = m => process.stderr.write(`[bedrock-play] ${m}\n`)
  const secure = values['secure-chat']
  const clients = values.clients.split(',').map(v => toProtocol(v.trim()))
  if (clients.some(p => p > MINEFLAYER)) throw new Error('the bots for 26.2 and newer can\'t log in online')
  if (!fs.existsSync(values.bridge)) throw new Error(`no test plugin at ${values.bridge}: bash tests/harness/plugins/build.sh bridge`)
  const { backend: port, spare: [sessions] } = portsFor(taskFrom(values))
  const logDir = values['log-dir']
  fs.mkdirSync(logDir, { recursive: true })
  // `passed` and `failed` as bin/bots.js reads them.
  const report = { ok: false, secureChat: secure, versions: clients.map(gameVersionOf), logDir, passed: 0, failed: [], profile: null }
  const check = async (what, works, timeoutMs = 10000) => {
    if (await until(works, timeoutMs)) return report.passed++
    report.failed.push(what)
    log(`WRONG: ${what}`)
  }

  // 1.8 is offered one only where the owner has turned that on.
  const packed = new Set(JSON.parse(fs.readFileSync(path.join(repoRoot(), 'tools', 'textures', 'made.json'))).packs.flatMap(p => p.protocols).filter(p => p !== 47))
  const keys = chatKeyService()
  const ids = new Map()
  const profile = name => {
    if (!ids.has(name)) ids.set(name, randomUUID().replaceAll('-', ''))
    return { id: ids.get(name), name, properties: [] }
  }
  const bot = (protocol, username) => {
    const seen = { listed: new Set(), spawned: new Set(), chunks: 0 }
    const problems = { parseErrors: [], handlerErrors: [] }
    const account = protocol >= KEYED && protocol !== NEWEST ? { id: profile(username).id, keys: keys.certify(profile(username).id) } : null
    const player = anyone({
      port, protocol, username, account, log, report: problems, trace: path.join(logDir, `${username.replace('.', '')}-${randomBytes(2).toString('hex')}.txt`),
      packet (name, p) {
        if (name === 'map_chunk') seen.chunks++
        if (name === 'spawn_entity') seen.spawned.add(p.objectUUID)
        if (name === 'player_info') for (const e of p.data ?? []) if (e.player) seen.listed.add(e.player.name)
        if (/^(?:resource_pack_send|add_resource_pack)$/.test(name)) seen.pack = true
      }
    })
    return { ...player, username, protocol, seen, problems, name: protocol === NEWEST ? username : gameVersionOf(protocol) }
  }
  const comes = async player => {
    const began = Date.now()
    const joining = player.client.connect(60000)
    player.listen()
    // A game waits with the world until its player has answered.
    if (player.protocol !== NEWEST) takePacks(player.client, taken => { taken.catch(e => report.failed.push(`${player.name}: fetching the pack: ${e.message}`)) })()
    await joining
    log(`${player.name} is in after ${((Date.now() - began) / 1000).toFixed(1)} s`)
    return player
  }
  const bedrock = name => comes(bot(NEWEST, name))
  const says = (player, line) => player.protocol === NEWEST
    ? player.client.send('custom_payload', { channel: CHAT, data: Buffer.from(line) })
    : player.say(line)
  const hears = (player, line) => player.heard.some(t => t.includes(line))

  const everyone = []
  const running = []
  try {
    const service = await startSessionServer({ port: sessions, profile, keys })
    running.push({ stop: () => service.close() })
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-calcite-'))
    fs.mkdirSync(path.join(dir, 'plugins', 'bridge'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'plugins', 'bridge', 'config.toml'), `players = ${JSON.stringify(BEDROCK)}\n`)
    const server = await startCalcite({
      port,
      dir,
      calcite: values.calcite,
      plugin: values.plugin,
      beside: [values.bridge],
      copyLogTo: path.join(logDir, 'server.log'),
      args: service.args,
      properties: { 'online-mode': true, 'enforce-secure-profile': secure, 'max-players': 100 },
      // What an owner with such a bridge sets, with strict trust on.
      calciteProperties: { 'trusted-plugins': 'bridge,refract', 'require-trusted-plugins': true, 'local-identity-provider': 'bridge' }
    })
    running.push(server)
    const uuidOf = name => profile(name).id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')

    // The bridge decides about such a name on every version, and Mojang isn't asked.
    for (const protocol of [NEWEST, NEWEST - 1]) {
      const stranger = bot(protocol, '.Nobody')
      const answer = await stranger.client.connect(20000).then(() => 'let in', e => e.message)
      await check(`.Nobody on ${gameVersionOf(protocol)}, whom the bridge doesn't know: ${answer}`, () => answer.includes('The bridge does not know you'), 0)
      await stranger.client.quit()
    }

    const one = await bedrock(BEDROCK[0])
    everyone.push(one)
    await check('.BedOne has no world', () => one.seen.chunks > 0)
    const older = await Promise.all(clients.map(p => comes(bot(p, `Old${p}`))))
    everyone.push(...older)
    const two = await bedrock(BEDROCK[1])
    everyone.push(two)
    log('everyone is in')
    // Until then nobody is offered one, so it would say nothing that the Bedrock players aren't.
    await check('Refract made no packs', () => server.proc.lines.some(l => /Newer textures are ready/.test(l)), READY_WITHIN)
    for (const o of older) if (packed.has(o.protocol)) await check(`${o.name} was offered no pack`, () => o.seen.pack)

    for (const o of older) {
      for (const b of [one, two]) await check(`${o.name} doesn't see ${b.username}`, () => o.client.bot.players[b.username]?.entity)
      for (const b of [one, two]) {
        await check(`${b.username} doesn't have ${o.username} in the list of players`, () => b.seen.listed.has(o.username))
        await check(`${b.username} doesn't see ${o.username}`, () => b.seen.spawned.has(uuidOf(o.username)))
      }
    }

    const from = one.at().x
    await one.client.walkTo(from + 3, one.at().z)
    await check('.BedOne came nowhere', () => Math.abs(one.at().x - from) > 1, 0)
    // All at once and not for long: every 20 seconds the server says where everybody is, and then a step taken wrong no longer shows.
    await Promise.all(older.map(o => check(`${o.name} doesn't see where .BedOne went`, () => {
      const at = o.client.bot.players['.BedOne']?.entity?.position
      return at && Math.hypot(at.x - one.at().x, at.z - one.at().z) < 0.5
    }, 4000)))

    for (const speaker of everyone) {
      const line = `hello ${randomBytes(4).toString('hex')}`
      says(speaker, line)
      if (secure && speaker.protocol <= UNSIGNED) {
        await check(`${speaker.name} isn't told why nobody hears them`, () => hears(speaker, 'only takes signed chat'))
        await check(`${speaker.name} was heard without a signature`, () => !everyone.some(p => p !== speaker && hears(p, line)), 0)
        continue
      }
      await Promise.all(everyone.filter(p => p !== speaker).map(p => check(`${p.name} doesn't hear ${speaker.name}`, () => hears(p, line))))
    }

    await one.client.quit()
    everyone.shift()
    for (const o of older) await check(`${o.name} still has .BedOne, who left`, () => !o.client.bot.players['.BedOne'])
    const back = await bedrock(BEDROCK[0])
    everyone.push(back)
    await check('.BedOne has no world after coming back', () => back.seen.chunks > 0)
    await check('.BedOne came back as somebody else', () => back.client.client.uuid && back.client.client.uuid === one.client.client.uuid, 0)
    for (const o of older) await check(`${o.name} doesn't see .BedOne again`, () => o.client.bot.players['.BedOne']?.entity)

    // A pack for a Java game is nothing a Bedrock game can take.
    for (const b of [one, two, back]) await check(`${b.username} was offered a pack`, () => !b.seen.pack, 0)
    for (const p of everyone) p.client.alive()
    for (const p of everyone) for (const e of [...p.problems.parseErrors, ...p.problems.handlerErrors]) report.failed.push(`${p.name}: ${JSON.stringify(e).slice(0, 300)}`)
    report.failed.push(...translationFaults(server.proc.lines.join('\n')))
    report.profile = await server.askProfile()
  } catch (e) {
    report.failed.push(e.stack)
  } finally {
    for (const p of everyone) await p.client.quit().catch(() => {})
    for (const r of running.reverse()) await r.stop()
  }
  report.ok = !report.failed.length
  writeJson(values.out, report)
  log(report.ok ? `all ${report.passed} checks passed` : `${report.failed.length} wrong, ${report.passed} right`)
  return report.ok ? 0 : 1
})
