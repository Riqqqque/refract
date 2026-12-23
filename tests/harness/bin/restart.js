#!/usr/bin/env node
// Players on every version stand on one server while it restarts under them, and go on playing. "Through a restart" in
// docs/dev/TESTING.md.
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { anyone } from '../lib/anyone.js'
import { startCalcite } from '../lib/backend.js'
import { cli, run, writeJson } from '../lib/cli.js'
import { translationFaults } from '../lib/e2e.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { portsFor, taskFrom } from '../lib/ports.js'
import { JOINED, oneOfBoth, ownPack, packFor, serveOwn } from '../lib/real-client/packs.js'
import { MineflayerDriver } from '../lib/survival/driver-mineflayer.js'
import { ServerView } from '../lib/survival/server.js'
import { READY_WITHIN, takePacks, until } from '../lib/textures.js'
import { startVelocity } from '../lib/velocity.js'
import { gameVersionOf, PROTOCOLS, toProtocol } from '../lib/versions.js'

// The oldest version Velocity's signed forwarding lets in.
const FIRST_BEHIND_VELOCITY = 393
// The server's own version, whose player the new process takes over as it stands.
const OWN = 779
// Up to 1.20.1 a game keeps its tab list as it joins again.
const KEEPS_LIST = 763
// 1.20.2 lets go of its resource packs when it goes back to configuration.
const FORGETS_PACKS = 764
const TOOK_OVER = /Took over (\d+|no) players?/
// Until then the old process still has its part in it.
const LET_GO = /so this one lets go/

const USAGE = `usage: node bin/restart.js (--task <name> | --slot <n>) [options]

Players of every version join one Calcite with Refract, each with something in their hand and a pig beside them. Then \`restart\` is
typed, and typed again. Each time every one of them must be on still, with what they held, see the world, the pig, their neighbour
and the whole tab list, walk, be heard and see a block change. Nobody may be offered a resource pack that their game has, and 1.20.2
must be, as it lets go of its packs on the way. Calcite restarts in place on Linux and macOS only.

  --clients <a,b,...>  client versions, default every one
  --times <n>          how often the server restarts, default 2. With 0 it runs on Windows too, to try the check itself
  --own-pack           the server has a resource pack of its own. Up to 1.20.2 Refract makes one of that and its own first
  --velocity           put a Velocity in offline mode in front, with the versions from 1.13 on. It needs Java 25
  --at-once <n>        how many join at the same time, default 6
  --plugin <path>      default build/plugin/refract.calcite
  --calcite <exe>      default $REF/calcite-server/calcite/calcite
  --log-dir <dir>      default tests/harness/.cache/restart/<time>
  --out <file>         where the report goes (default standard output)`

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' },
    slot: { type: 'string' },
    clients: { type: 'string' },
    times: { type: 'string', default: '2' },
    'own-pack': { type: 'boolean', default: false },
    velocity: { type: 'boolean', default: false },
    'at-once': { type: 'string', default: '6' },
    plugin: { type: 'string', default: path.join(repoRoot(), 'build', 'plugin', 'refract.calcite') },
    calcite: { type: 'string' },
    'log-dir': { type: 'string', default: path.join(cacheRoot(), 'restart', String(Date.now())) },
    out: { type: 'string' }
  })
  const log = m => process.stderr.write(`[restart] ${m}\n`)
  if (process.platform === 'win32' && Number(values.times)) throw new Error('Calcite restarts in place on Linux and macOS only: bots.js restart.js --github runs it there')
  const ports = portsFor(taskFrom(values)).all
  const port = values.velocity ? ports[1] : ports[0]
  const logDir = values['log-dir']
  fs.mkdirSync(logDir, { recursive: true })
  const clients = [...new Set([...(values.clients?.split(',').map(s => toProtocol(s.trim())) ?? PROTOCOLS.filter(p => !values.velocity || p >= FIRST_BEHIND_VELOCITY)), OWN])]
  const secret = values.velocity ? randomBytes(16).toString('hex') : null
  const report = { ok: false, logDir, problems: [], took: [], runs: [] }
  // Whose files it changes doesn't matter to a bot, so all get the same.
  const theirs = values['own-pack'] && ownPack('1.16.5', { items: ['copper_nugget'] })
  const files = theirs && await serveOwn(portsFor(taskFrom(values)).spare[0], theirs)
  const server = await startCalcite({
    port: ports[0],
    forwardingSecret: secret,
    calcite: values.calcite,
    plugin: values.plugin,
    gamemode: 'survival',
    copyLogTo: path.join(logDir, 'server.log'),
    properties: { 'max-players': 100, ...files?.properties },
    calciteProperties: secret ? { 'plugin-resource-pack-url': `http://127.0.0.1:${ports[0]}/` } : {}
  })
  const proxy = secret && await startVelocity({ port, backendPort: ports[0], secret, copyLogTo: path.join(logDir, 'velocity.log') }).catch(async e => { await server.stop(); await files?.stop(); throw e })
  const lines = () => server.proc.lines
  const count = line => lines().filter(l => line.test(l)).length
  const names = clients.map(p => `R${p}`)
  // Whose game gets the server's own pack and Refract's in one. On 1.8 that takes a setting.
  const both = protocol => { const pack = files && protocol > 47 && packFor(gameVersionOf(protocol)); return pack && oneOfBoth(pack) ? pack : null }
  // Does something for each of `all`, a few at a time.
  const each = async (all, what) => {
    const waiting = [...all]
    await Promise.all(Array.from({ length: Number(values['at-once']) }, async () => { while (waiting.length) await what(waiting.shift()) }))
  }

  const player = (protocol, i) => {
    const username = `R${protocol}`
    const r = { client: gameVersionOf(protocol), protocol, problems: [], parseErrors: [], handlerErrors: [], back: [] }
    // What the game's own tab list has, by what it is sent.
    const listed = new Map()
    let logins = 0
    let offers = 0
    const packet = (name, p) => {
      if (name === 'login') { logins++; r.back.push(Date.now()) }
      if (name === 'start_configuration' && protocol > KEEPS_LIST) listed.clear()
      if (name === 'player_info') {
        for (const e of p.data) {
          const id = e.uuid ?? e.UUID
          if (p.action === 'remove_player' || p.action === 4) listed.delete(id)
          else if (e.name ?? e.player?.name) listed.set(id, e.name ?? e.player.name)
        }
      }
      if (name === 'player_remove') for (const id of p.players) listed.delete(id)
    }
    const bot = anyone({ packet, port, protocol, username, trace: path.join(logDir, `${username}.txt`), report: r, log })
    const { client, modern } = bot
    const own = new ServerView(server, username)
    const x = i * 3 + 0.5
    const holds = 1 + i % 60
    const held = () => {
      if (!modern) { const s = client.bot.inventory.slots[36]; return s ? `${s.name} x${s.count}` : 'nothing' }
      const s = client.inventory[36]
      return s?.itemCount ? `${client.itemNames.get(s.itemId).replace('minecraft:', '')} x${s.itemCount}` : 'nothing'
    }
    const near = (p, q, far) => p && q && Math.hypot(p.x - q.x, p.z - q.z) < far
    const seen = () => modern
      ? [...client.world.mobs.values()].map(m => ({ name: m.kind?.name, position: m }))
      : Object.values(client.bot.entities).filter(e => e !== client.bot.entity).map(e => ({ name: e.name ?? e.type, position: e.position }))
    const sees = (name, at) => seen().some(e => e.name?.toLowerCase() === name && near(e.position, at, 1.5))

    /** Everything a player notices, after `when`. */
    const plays = async (when, round) => {
      const wrong = what => r.problems.push(`${when}: ${what}`)
      const wait = async (check, what) => { if (!await until(check, 15000)) wrong(typeof what === 'function' ? what() : what) }
      let there
      await wait(async () => {
        const p = await own.data('Pos')
        there = p && { x: p[0], z: p[2] }
        return near(bot.at(), there, 0.5)
      }, () => `the server has them at ${JSON.stringify(there)}, and they are at ${JSON.stringify(bot.at())}`)
      await wait(() => bot.ground() === 'grass_block' || bot.ground() === 'grass', () => `they stand on ${bot.ground()}`)
      await wait(() => held() === `diamond x${holds}`, () => `they hold ${held()}, not diamond x${holds}`)
      await wait(() => sees('pig', { x, z: 3.5 }), () => `no pig beside them, but ${JSON.stringify(seen().slice(0, 5).map(e => e.name))}`)
      const beside = clients.length > 1 && (i ? i - 1 : 1) * 3 + 0.5
      if (beside) await wait(() => seen().some(e => e.name === 'player' && near(e.position, { x: beside, z: 0.5 }, 1.5)), 'their neighbour is not there')
      await wait(() => [...listed.values()].sort().join() === [...names].sort().join(), () => `the tab list has ${listed.size} of ${names.length}: not ${names.filter(n => ![...listed.values()].includes(n)).slice(0, 5)}, too many ${[...listed.values()].filter(n => !names.includes(n)).slice(0, 5)}`)
      const text = `${when.replaceAll(' ', '-')} ${randomBytes(4).toString('hex')}`
      bot.say(text)
      await wait(() => lines().some(l => l.includes(`<${username}> ${text}`)), 'the server does not hear them')
      await wait(() => bot.heard.some(t => t.includes(text)), 'they do not see their own words')
      // A block that changes after the server came back.
      const pos = { x: Math.floor(x), y: -60, z: 5 + round }
      await own.setBlock(pos, 'gold_block')
      const block = () => modern ? client.block(pos) : client.bot.blockAt(client.toClient(pos))
      await wait(() => block()?.name.replace('minecraft:', '') === 'gold_block', () => `the block set there shows as ${block()?.name}`)
      const to = round % 2 ? 0.5 : -1.5
      await client.walkTo(x, to)
      await wait(async () => { const p = await own.data('Pos'); return p && Math.abs(p[2] - to) < 0.7 }, 'the server did not see them walk')
      await client.walkTo(x, 0.5)
    }

    return {
      r,
      bot,
      logins: () => logins,
      offers: () => offers,
      async joins () {
        const pack = takePacks(client, taken => {
          offers++
          taken.then(({ url }) => { if (both(protocol) && url === files.properties['resource-pack']) r.problems.push("offered the server's own pack without the newer textures") },
            e => r.problems.push(`fetching the pack: ${e.message}`))
        })
        const joining = client.connect(60000)
        pack()
        bot.listen()
        await joining
        await own.order(`tp ${username} ${x} -60 0.5 0 0`)
        await own.setSlot(36, 'diamond', holds)
        await own.order(`summon pig ${x} -60 3.5 {NoAI:1b,PersistenceRequired:1b}`)
      },
      async plays (when, round) {
        try {
          client.alive()
          await plays(when, round)
          client.alive()
        } catch (e) {
          r.problems.push(`${when}: ${e.message}`)
        }
      }
    }
  }

  const players = clients.map(player)
  try {
    if (!await until(() => count(/Newer textures are ready/), READY_WITHIN)) throw new Error('the plugin made no packs')
    // The first visitor with a game has the pack of both made for those after them.
    const first = [...new Map(clients.filter(both).map(p => [both(p).protocols[0], p])).values()].map(protocol =>
      new MineflayerDriver({ port, protocol, username: `First${protocol}`, trace: path.join(logDir, `First${protocol}.txt`), report: { parseErrors: [], handlerErrors: [] }, log }))
    await each(first, async bot => {
      const pack = takePacks(bot, taken => taken.catch(() => {}))
      const joining = bot.connect(20000)
      pack()
      try { await joining } catch (e) { report.problems.push(`the first visitor on ${gameVersionOf(bot.protocol)}: ${e.message}`) }
    })
    if (!await until(() => count(JOINED) >= first.length, 30000)) report.problems.push(`the server's own pack and Refract's were made one for only ${count(JOINED)} of ${first.length} games`)
    for (const bot of first) await bot.quit()
    await each(players, async p => { try { await p.joins() } catch (e) { p.r.problems.push(`joining: ${e.message}`) } })
    const everyone = (when, round) => Promise.all(players.map(p => p.plays(when, round)))
    await everyone('at first', 0)
    log(`${players.length} players are on, ${players.filter(p => p.r.problems.length).length} with something wrong already`)
    for (let round = 1; round <= Number(values.times); round++) {
      const when = `after restart ${round}`
      const [took, gone] = [count(TOOK_OVER), count(LET_GO)]
      const [before, had] = [players.map(p => p.logins()), players.map(p => p.offers())]
      const began = Date.now()
      server.command('restart')
      if (!await until(() => count(TOOK_OVER) > took || !server.proc.alive(), 60000)) throw new Error(`${when}: no new process took over`)
      if (!server.proc.alive()) throw new Error(`${when}: the server ended, so it did not restart in place`)
      const over = Date.now() - began
      await until(() => players.every((p, i) => p.r.protocol === OWN || p.logins() > before[i] || p.bot.client.ended), 30000)
      players.forEach((p, i) => { if (p.r.protocol !== OWN && !p.bot.client.ended && p.logins() === before[i]) p.r.problems.push(`${when}: they were never sent into the game again`) })
      const back = players.filter(p => p.r.protocol !== OWN).map(p => p.r.back.at(-1) - began)
      report.took.push({ round, over, back: { first: Math.min(...back), last: Math.max(...back) }, players: TOOK_OVER.exec(lines().filter(l => TOOK_OVER.test(l)).at(-1))[1] })
      log(`${when}: a new process after ${over} ms, everyone in the game again after ${Math.max(...back)} ms`)
      await everyone(when, round)
      players.forEach((p, i) => {
        const more = p.offers() - had[i]
        if (more && p.r.protocol !== FORGETS_PACKS) p.r.problems.push(`${when}: offered ${more} resource pack(s) that their game has`)
        if (!more && had[i] && p.r.protocol === FORGETS_PACKS) p.r.problems.push(`${when}: not offered the resource pack that their game let go of`)
      })
      if (!await until(() => count(LET_GO) > gone, 60000)) report.problems.push(`${when}: the old process did not let go`)
      const on = await new ServerView(server, names[0]).ask('list')
      if (!on.some(l => l.includes(`There are ${players.length} of`))) report.problems.push(`${when}: the server says ${on.join(' / ')}`)
    }
    for (const p of players) await p.bot.client.quit()
    if (!await until(() => names.every(n => lines().some(l => l.includes(`${n} left the game`))), 10000)) report.problems.push('somebody never left')
    for (const fault of translationFaults(lines().join('\n'))) report.problems.push(fault)
    for (const line of lines()) if (/crash-reports|faulted|was disabled|over budget|Restart failed|RESTART FAILED|has to join again/i.test(line)) report.problems.push(line)
  } catch (e) {
    report.problems.push(e.message)
  } finally {
    for (const p of players) await p.bot.client.quit().catch(() => {})
    await proxy?.stop()
    await server.stop()
    await files?.stop()
  }
  for (const { r } of players) {
    for (const e of r.parseErrors) r.problems.push(`parse error: ${JSON.stringify(e).slice(0, 300)}`)
    for (const e of r.handlerErrors) r.problems.push(`handler: ${JSON.stringify(e).slice(0, 300)}`)
    report.runs.push(r)
    log(`${r.client}: ${r.problems.length ? `WRONG, ${r.problems.join(' | ').slice(0, 900)}` : 'right'}`)
  }
  report.ok = !report.problems.length && report.runs.every(r => !r.problems.length)
  writeJson(values.out, report)
  for (const p of report.problems) log(p)
  return report.ok ? 0 : 1
})
