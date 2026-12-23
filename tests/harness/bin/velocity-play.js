#!/usr/bin/env node
// Players on every version behind a real Velocity in online mode: who the server takes them for, Refract's resource packs,
// and a change from one server to another and back. "Behind Velocity" in docs/dev/TESTING.md.
import { randomBytes, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { anyone, MINEFLAYER } from '../lib/anyone.js'
import { chatKeyService } from '../lib/chat-keys.js'
import { cli, run, writeJson } from '../lib/cli.js'
import { FLAT_LAYERS, startCalcite } from '../lib/backend.js'
import { translationFaults } from '../lib/e2e.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { portsFor, taskFrom } from '../lib/ports.js'
import { ownPack, serveOwn } from '../lib/real-client/packs.js'
import { startSessionServer } from '../lib/session-server.js'
import { MineflayerDriver } from '../lib/survival/driver-mineflayer.js'
import { ServerView } from '../lib/survival/server.js'
import { STACK, byWear, stackLook, takePacks, until } from '../lib/textures.js'
import { relay, startVelocity, VELOCITY } from '../lib/velocity.js'
import { gameVersionOf, PROTOCOLS, toProtocol } from '../lib/versions.js'

// The oldest version Velocity's signed forwarding lets in.
const FIRST = 393
const PLAYER_ADDRESS = '127.0.0.2'
// The newest version whose bot can log in online.
const ONLINE = MINEFLAYER
// One whose game has no configuration, so that Velocity hands on no question before the world.
const REFUSES = 754
// The newest one that signs in a way 26.4.1 can't check.
const UNSIGNED = 760
const SHARD = 1039 // amethyst_shard in 26.4, the engine's own number for its look

const USAGE = `usage: node bin/velocity-play.js (--task <name> | --slot <n>) [options]

Starts two Calcite with Refract, and Velocity ${VELOCITY.version} in online mode in front of them, with a stand-in for Mojang's session
service. Each player logs in, takes Refract's resource pack, changes to the other server with /server, plays on there and comes
back. The bots for 26.2 and newer can't do an online login, so they come through a second Velocity in offline mode.

  --clients <a,b,...>  client versions, default every one from 1.13 on
  --at-once <n>        how many play at the same time, default 6
  --no-pack-url        leave plugin-resource-pack-url out: no pack may be offered, and the log has to say what to set
  --own-pack           both servers have a resource pack of their own, which every player must say yes to
  --signed             the servers keep online-mode=true and enforce-secure-profile=true, as one does that ran without a proxy before.
                       1.19.3 to 26.1 sign what they say. Older ones are told why nobody hears them. Default for --clients: up to 26.1
  --plugin <path>      default build/plugin/refract.calcite
  --calcite <exe>      default $REF/calcite-server/calcite/calcite[.exe]
  --log-dir <dir>      default tests/harness/.cache/velocity-play/<time>
  --out <file>         where the report goes (default standard output)

Velocity needs Java 25: \`java\`, or REFRACT_JAVA.`

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' },
    slot: { type: 'string' },
    clients: { type: 'string' },
    'at-once': { type: 'string', default: '6' },
    'no-pack-url': { type: 'boolean', default: false },
    'own-pack': { type: 'boolean', default: false },
    signed: { type: 'boolean', default: false },
    plugin: { type: 'string', default: path.join(repoRoot(), 'build', 'plugin', 'refract.calcite') },
    calcite: { type: 'string' },
    'log-dir': { type: 'string', default: path.join(cacheRoot(), 'velocity-play', String(Date.now())) },
    out: { type: 'string' }
  })
  const log = m => process.stderr.write(`[velocity-play] ${m}\n`)
  const [first, second, online, offline, player, playerOffline, sessions, files] = portsFor(taskFrom(values)).all
  const logDir = values['log-dir']
  fs.mkdirSync(logDir, { recursive: true })
  const packs = JSON.parse(fs.readFileSync(path.join(repoRoot(), 'tools', 'textures', 'made.json'))).packs
  const { signed } = values
  const clients = values.clients?.split(',').map(s => toProtocol(s.trim())) ?? PROTOCOLS.filter(p => p >= FIRST && (!signed || p <= ONLINE))
  if (clients.some(p => p < FIRST)) throw new Error('Velocity itself turns away players before 1.13: velocity.js has them')
  if (signed && clients.some(p => p > ONLINE)) throw new Error('the bots for 26.2 and newer have no account, so they sign nothing')
  const keys = signed ? chatKeyService() : undefined
  const secret = randomBytes(16).toString('hex')
  const profiles = new Map()
  const profile = name => {
    if (!profiles.has(name)) profiles.set(name, { id: randomUUID().replaceAll('-', ''), name, properties: [{ name: 'textures', value: Buffer.from(JSON.stringify({ profileName: name, textures: { SKIN: { url: `http://127.0.0.1:1/${name}` } } })).toString('base64'), signature: 'c2lnbmVk' }] })
    return profiles.get(name)
  }
  const report = { ok: false, velocity: `${VELOCITY.version} build ${VELOCITY.build}`, logDir, problems: [], runs: [] }
  const running = []
  const keep = async started => { const it = await started; running.push(it); return it }
  try {
    const service = await startSessionServer({ port: sessions, refuse: ['Nobody'], profile, keys })
    running.push({ stop: () => service.close() })
    // Whose files it changes doesn't matter to a bot, so all get the same.
    const theirs = values['own-pack'] && await keep(serveOwn(files, ownPack('1.16.5', { items: ['copper_nugget'] })))
    const calcite = (port, name, ground) => keep(startCalcite({
      port,
      calcite: values.calcite,
      plugin: values.plugin,
      gamemode: 'survival',
      forwardingSecret: secret,
      copyLogTo: path.join(logDir, `${name}.log`),
      args: signed ? service.args : [],
      // The ground tells the bot which server it is on.
      properties: { ...(signed ? { 'online-mode': true, 'enforce-secure-profile': true } : {}), 'max-players': 100, ...(theirs ? { ...theirs.properties, 'require-resource-pack': true } : {}), 'generator-settings': FLAT_LAYERS.replace(/minecraft:grass_block/, `minecraft:${ground}`) },
      calciteProperties: values['no-pack-url'] ? {} : { 'plugin-resource-pack-url': `http://127.0.0.1:${port}/` }
    }))
    const servers = { first, second }
    const proxy = (port, name, more) => keep(startVelocity({ port, servers, secret, copyLogTo: path.join(logDir, `velocity-${name}.log`), ...more }))
    const [one, two] = await Promise.all([
      calcite(first, 'first', 'grass_block'), calcite(second, 'second', 'sandstone'),
      proxy(online, 'online', { sessionServer: service.url }), proxy(offline, 'offline')
    ])
    await keep(relay({ port: player, to: online, from: PLAYER_ADDRESS }))
    await keep(relay({ port: playerOffline, to: offline, from: PLAYER_ADDRESS }))
    const said = (server, line) => server.proc.lines.some(l => line.test(l))
    if (values['no-pack-url']) {
      for (const server of [one, two]) if (!await until(() => said(server, /plugin-resource-pack-url/), 30000)) report.problems.push('no word of plugin-resource-pack-url in the log')
    } else {
      for (const server of [one, two]) if (!await until(() => said(server, /Newer textures are ready/), 150000)) throw new Error('the plugin made no packs')
    }
    log('both servers and Velocity are up')

    const visit = async protocol => {
      const username = `V${protocol}`
      const pack = values['no-pack-url'] ? undefined : packs.find(p => p.protocols.includes(protocol))
      const r = { client: gameVersionOf(protocol), protocol, stages: [], problems: [], parseErrors: [], handlerErrors: [], packs: [] }
      const { client, modern, heard, at, ground, say, listen: hears } = anyone({ port: protocol > ONLINE ? playerOffline : player, protocol, username, trace: path.join(logDir, `${username}.txt`), report: r, log, account: signed && protocol > UNSIGNED ? { id: profile(username).id, keys: keys.certify(profile(username).id) } : null })
      const listen = takePacks(client, async taken => { try { r.packs.push(await taken) } catch (e) { r.problems.push(`fetching the pack: ${e.message}`) } })
      const stage = async (name, work) => {
        const began = Date.now()
        const problem = await work()
        client.alive()
        r.stages.push(`${name}:${Date.now() - began}`)
        if (problem) r.problems.push(`${name}: ${problem}`)
      }
      const held = () => {
        if (!modern) return stackLook(client, 36)
        const { itemId, itemCount, components } = client.inventory[36] ?? {}
        const model = components?.find(c => c.type === 'item_model')?.data
        return itemCount ? client.itemNames.get(itemId) + (model ? ` ${model}` : '') : null
      }
      const right = seen => {
        // The first of a version to come gets the server's pack alone.
        if (theirs && seen && !seen.includes(' ')) return true
        if (!pack) return seen && !seen.includes(' ')
        if (byWear(protocol)) return STACK.test(seen)
        return seen?.endsWith(protocol < 768 ? ` ${14000000 + SHARD}` : ' minecraft:amethyst_shard') || (seen === 'amethyst_shard' && protocol >= 755)
      }
      // What a player does on the server they are on now.
      const plays = async (server, name) => {
        const own = new ServerView(server, username)
        await stage(`an item on ${name}`, async () => {
          await own.setSlot(36, 'amethyst_shard', 3)
          await until(() => right(held()), 5000)
          return right(held()) ? null : `an amethyst shard shows as ${held()}`
        })
        await stage(`a walk on ${name}`, async () => {
          const from = { ...at() }
          await client.walkTo(from.x + 3, from.z)
          let there
          const near = async () => { there = await own.data('Pos'); return there && Math.hypot(there[0] - at().x, there[2] - at().z) < 0.5 }
          if (!await until(near, 5000)) return `the server has them at ${there}, and they are at ${at().x}, ${at().z}`
          return Math.abs(at().x - from.x) > 1 ? null : 'they came nowhere'
        })
        await stage(`chat on ${name}`, async () => {
          const text = `hello ${name} ${randomBytes(4).toString('hex')}`
          say(text)
          if (signed && protocol <= UNSIGNED) {
            if (!await until(() => heard.some(t => t.includes('only takes signed chat')), 5000)) return 'they were not told why nobody hears them'
            heard.length = 0
            return said(server, new RegExp(text)) ? 'the server heard them' : null
          }
          if (!await until(() => said(server, new RegExp(`${signed ? '\\]: ' : ''}<${username}> ${text}`)), 5000)) return `the server never heard them${signed ? ' sign it' : ''}`
          return await until(() => heard.some(t => t.includes(text)), 5000) ? null : 'they never saw their own words'
        })
      }
      const arrives = async (server, name, joins, ground_) => {
        const joined = new RegExp(`${username}\\[/${PLAYER_ADDRESS}:\\d+\\] logged in`)
        if (!await until(() => server.proc.lines.filter(l => joined.test(l)).length >= joins, 20000)) return `${name} never let them in with the address Velocity forwards`
        return await until(() => ground() === ground_ && at(), 20000) ? null : `the ground on ${name} is ${ground()}`
      }
      const properties = []
      try {
        const joining = client.connect(60000)
        listen()
        hears()
        client.wire?.on('player_info', p => properties.push(p))
        await stage('login', async () => {
          await joining
          const id = modern ? null : profile(username).id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
          if (id && !said(one, new RegExp(`UUID of player ${username} is ${id}`))) return 'the server has another UUID than the session'
          if (id && client.wire.uuid !== id) return `the player has the UUID ${client.wire.uuid}`
          if (id && !JSON.stringify(properties).includes(profile(username).properties[0].value)) return 'the skin of the account did not come through'
          return arrives(one, 'first', 1, 'grass_block')
        })
        const offered = async (port, name) => {
          const from = r.packs.length
          await until(() => r.packs.length > from || !pack, 1500)
          const mine = r.packs.filter(p => p.url.startsWith(`http://127.0.0.1:${port}/`))
          if (theirs) return r.packs.length ? r.packs.find(p => p.status !== 200) ?? null : 'nobody offered them the pack of the server'
          if (!pack) return r.packs.length ? `offered ${r.packs[0].url}` : null
          if (mine.length !== 1) return `${mine.length} offers of a pack from ${name}, ${r.packs.length} in all`
          return mine[0].status === 200 && mine[0].sha1 === pack.sha1 ? null : `the download gave ${JSON.stringify(mine[0])}`
        }
        await stage('the pack on first', () => offered(first, 'first'))
        await plays(one, 'first')
        await stage('to second', async () => { say('/server second'); return arrives(two, 'second', 1, 'sandstone') })
        // Velocity answers for a player who has the very same pack already, so there may be no second offer.
        r.packsAfterChange = r.packs.length
        await stage('nothing brought along', async () => await until(() => !held(), 3000) ? null : `they still hold ${held()}`)
        await plays(two, 'second')
        await stage('back to first', async () => { say('/server first'); return arrives(one, 'first', 2, 'grass_block') })
        await stage('what they had there', async () => await until(() => right(held()), 5000) ? null : `the shard shows as ${held()}`)
        await plays(one, 'first')
        r.offers = r.packs.length
      } catch (e) {
        r.problems.push(`after ${r.stages.at(-1) ?? 'nothing'}: ${e.message}`)
      }
      await client.quit()
      for (const e of r.parseErrors) r.problems.push(`parse error: ${JSON.stringify(e).slice(0, 300)}`)
      for (const e of r.handlerErrors) r.problems.push(`handler: ${JSON.stringify(e).slice(0, 300)}`)
      report.runs.push(r)
      log(`${r.client}: ${r.problems.length ? `WRONG, ${r.problems.join(' | ').slice(0, 900)}` : 'right'}, ${r.offers} offers of a pack`)
    }
    const waiting = [...clients]
    const next = async () => { while (waiting.length) await visit(waiting.shift()) }
    await Promise.all(Array.from({ length: Number(values['at-once']) }, next))

    // Somebody who says no to a pack they must have.
    if (theirs) {
      const report_ = { parseErrors: [], handlerErrors: [] }
      const refuses = new MineflayerDriver({ port: player, protocol: REFUSES, username: 'Refuses', trace: path.join(logDir, 'refuses.txt'), report: report_, log })
      const joining = refuses.connect(20000).catch(() => {})
      refuses.wire?.on('resource_pack_send', () => refuses.wire.write('resource_pack_receive', { result: 1 }))
      await joining
      if (!await until(() => said(one, /Disconnecting Refuses due to resource pack .* rejection/), 5000)) report.problems.push('a player who said no to the pack was not sent away')
      await refuses.quit()
    }

    // Somebody whose session the service doesn't know.
    const stranger = new MineflayerDriver({ port: player, protocol: 767, username: 'Nobody', trace: path.join(logDir, 'nobody.txt'), report: { parseErrors: [], handlerErrors: [] }, log })
    const refusal = await stranger.connect(20000).then(() => 'let in', e => e.message)
    report.refusal = refusal
    if (!/not logged into your Minecraft account/.test(refusal)) report.problems.push(`a player without a session: ${refusal}`)
    if ([one, two].some(server => said(server, /Nobody/))) report.problems.push('a server heard of the player without a session')
    for (const [name, server] of [['first', one], ['second', two]]) for (const fault of translationFaults(server.proc.lines.join('\n'))) report.problems.push(`${name}: ${fault}`)
    report.profiles = {}
    for (const [name, server] of [['first', one], ['second', two]]) report.profiles[name] = await server.askProfile()
  } catch (e) {
    report.problems.push(e.message)
  } finally {
    for (const r of running.reverse()) await r.stop()
  }
  report.runs.sort((a, b) => a.protocol - b.protocol)
  report.ok = !report.problems.length && report.runs.length === clients.length && report.runs.every(r => !r.problems.length)
  writeJson(values.out, report)
  for (const p of report.problems) log(p)
  return report.ok ? 0 : 1
})
