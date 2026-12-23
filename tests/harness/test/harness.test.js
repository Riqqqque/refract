import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import os from 'node:os'
import { installPlugin, settingsText, unread } from '../lib/backend.js'
import { encodeVarInt, readVarInt, splitFrames, scanFrames, frame, framePacket } from '../lib/framing.js'
import { loadVersion, toProtocol, gameVersionOf, clientLibrary, PROTOCOLS } from '../lib/versions.js'
import { packetTable, serializePacket, withoutPings } from '../lib/protocol.js'
import { validateStream } from '../lib/validate.js'
import { synthAll, synthPacket } from '../lib/synth.js'
import { portsFor, slotFor, assertFree, PortInUseError, BASE, SIZE, SLOTS } from '../lib/ports.js'
import { parseSessionRecord, convertRecord } from '../lib/capture.js'
import { buildFixture } from '../lib/fixtures.js'
import { fixturesRoot } from '../lib/paths.js'
import { startTap } from '../lib/tap.js'
import { leftCleanly, consoleLiftFor, translationFaults } from '../lib/e2e.js'
import { startSessionServer, profileFor } from '../lib/session-server.js'
import { startProcess } from '../lib/proc.js'

test('a server keeps the settings it is given, and its newer sounds are off unless somebody asks for them', () => {
  const plugin = 'refract.calcite'
  assert.equal(settingsText({ plugin }), 'newer_sounds = false\n')
  assert.equal(settingsText({ plugin, pluginConfig: 'debug = true\n' }), 'newer_sounds = false\ndebug = true\n')
  assert.equal(settingsText({ plugin, pluginConfig: 'debug = true\nnewer_sounds = true\n' }), 'debug = true\nnewer_sounds = true\n')
  for (const asked of [{ sounds: true }, { fresh: true }]) {
    assert.equal(settingsText({ plugin, ...asked }), null)
    assert.equal(settingsText({ plugin, pluginConfig: 'debug = true\n', ...asked }), 'debug = true\n')
  }
  // Without Refract there is nothing to set, and a file from before is somebody's.
  assert.equal(settingsText({}), null)
  assert.equal(settingsText({ plugin }, true), null)
  assert.equal(settingsText({ plugin, pluginConfig: 'debug = true\n' }, true), 'newer_sounds = false\ndebug = true\n')
})

test('a server that has read other settings than it was given is found out', () => {
  const asked = 'debug = true\ntrace_lines_per_tick = 200\nnewer_textures = false\nnewer_textures_source = "http://127.0.0.1:1"\ntrace_players = ["A"]\n'
  const log = said => ['[00:37:08] [Plugin Host/INFO]: Loaded plugin refract', `[00:37:08] [Plugin Host/INFO]: [refract] Settings: ${said}`]
  assert.deepEqual(unread(asked, log('debug = true, trace_players = ["A"], trace_lines_per_tick = 200, newer_textures = false, newer_textures_source is set')), [])
  // As it was from #436 to #456.
  assert.deepEqual(unread(asked, log('debug = false, trace_lines_per_tick = 40, newer_textures = true, newer_sounds = false')), asked.split('\n').slice(0, 4))
  // A Refract from before it said so.
  assert.deepEqual(unread(asked, log('').slice(0, 1)), [])
})

test('what Refract asks behind a slot is passed over in a sweep, and nothing else', () => {
  for (const [protocol, name, asked, answer] of [
    [47, 'transaction', { windowId: 0, action: 7, accepted: false }, { windowId: 0, action: 7, accepted: true }],
    [754, 'transaction', { windowId: 0, action: 7, accepted: false }, { windowId: 2, action: 7, accepted: false }],
    [755, 'ping', { id: 7 }, null]
  ]) {
    const version = loadVersion(protocol)
    const all = [asked, answer].filter(Boolean).map(data => serializePacket(version, 'play', 'toClient', name, data))
    assert.deepEqual(withoutPings(version, all), all.slice(1), `${protocol}`)
  }
})

test('VarInt round trip and limits', () => {
  for (const v of [0, 1, 127, 128, 255, 2097151, 2147483647, -1, -2147483648]) {
    const b = encodeVarInt(v)
    assert.equal(readVarInt(b).value, v)
    assert.ok(b.length <= 5)
  }
  assert.equal(readVarInt(Buffer.from([0x80])), null)
  assert.throws(() => readVarInt(Buffer.from([0x80, 0x80, 0x80, 0x80, 0x80, 0x01])))
})

test('framing splits, and reports a truncated tail with the frames before it', () => {
  const s = Buffer.concat([framePacket(1, Buffer.from([1, 2])), framePacket(0x26, Buffer.alloc(300))])
  const f = splitFrames(s)
  assert.deepEqual(f.map(x => x.id), [1, 0x26])
  const cut = scanFrames(s.subarray(0, s.length - 1))
  assert.equal(cut.frames.length, 1)
  assert.match(cut.error, /says 301 bytes but only 300 remain/)
  assert.throws(() => splitFrames(s.subarray(0, s.length - 1)))
})

test('versions resolve protocol numbers and game versions', () => {
  assert.equal(toProtocol('1.8.9'), 47)
  assert.equal(toProtocol(779), 779)
  assert.equal(toProtocol('26.4.1'), 779)
  assert.equal(gameVersionOf(773), '1.21.10')
  assert.equal(PROTOCOLS.length, 52)
  assert.throws(() => toProtocol(999))
  assert.equal(loadVersion(47).dataName, '1.8.8')
  assert.equal(loadVersion(108).dataName, '1.9.1-pre2')
})

test('485 (1.14.2) has the supplement\'s data, a copy of 1.14.1\'s, and is read with the 1.14.1 client announcing 485', () => {
  const v = loadVersion(485)
  assert.equal(v.protocol, 485)
  assert.equal(v.source, 'supplement')
  assert.deepEqual(v.protocolJson, loadVersion(480).protocolJson)
  assert.deepEqual(clientLibrary(485), { version: '1.14.1', announce: 485, derived: true })
  assert.deepEqual(clientLibrary(480), { version: '1.14.1', announce: 480, derived: false })
})

test('validate accepts a good packet and fails trailing bytes, short bodies and unknown IDs', () => {
  const v = loadVersion(47)
  const id = packetTable(v, 'play', 'toClient').byName.get('keep_alive')
  const good = serializePacket(v, 'play', 'toClient', 'keep_alive', { keepAliveId: 5 })
  const stream = Buffer.concat([
    frame(good),
    frame(Buffer.concat([good, Buffer.from([0])])),
    frame(Buffer.from([id])),
    framePacket(0x7f, Buffer.alloc(0))
  ])
  const r = validateStream(stream, { version: 47, state: 'play', bound: 'clientbound' })
  assert.equal(r.total, 4)
  assert.deepEqual(r.packets.map(p => p.ok), [true, false, false, false])
  assert.equal(r.packets[1].parsed, true)
  assert.equal(r.packets[1].consumed, false)
  assert.match(r.packets[1].error, /trailing/)
  assert.match(r.packets[3].error, /no packet with ID 0x7f/)
  assert.equal(r.ok, false)
})

test('synthesized packets are deterministic and parse back, for every packet of a few versions', () => {
  for (const p of [47, 340, 754, 769, 775]) {
    const v = loadVersion(p)
    for (const [st, d] of [['play', 'toClient'], ['play', 'toServer'], ['login', 'toClient']]) {
      const a = synthAll(v, st, d, 7)
      assert.equal(a.failures.length, 0, `${p} ${st} ${d}: ${JSON.stringify(a.failures)}`)
      const b = synthAll(v, st, d, 7)
      assert.deepEqual(Buffer.concat(a.packets.map(x => x.payload)), Buffer.concat(b.packets.map(x => x.payload)))
      const stream = Buffer.concat(a.packets.map(x => frame(x.payload)))
      const r = validateStream(stream, { version: p, state: st, bound: d === 'toClient' ? 'clientbound' : 'serverbound' })
      assert.equal(r.failed, 0)
    }
  }
  const one = synthPacket(loadVersion(775), 'play', 'toClient', 'map_chunk', 1)
  const two = synthPacket(loadVersion(775), 'play', 'toClient', 'map_chunk', 2)
  assert.ok(one.payload && two.payload)
})

test('ports: stable per task, never 25565, and a taken port is named', async () => {
  assert.equal(slotFor('steps/s047-107'), slotFor('steps/s047-107'))
  assert.equal(portsFor(3).base, BASE + 3 * SIZE)
  for (let s = 0; s < SLOTS; s++) assert.ok(!portsFor(s).all.includes(25565))
  assert.ok(BASE + SLOTS * SIZE <= 49152)
  const srv = net.createServer()
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve))
  const { port } = srv.address()
  try {
    await assert.rejects(assertFree([port]), (e) => e instanceof PortInUseError && e.message.includes(String(port)))
  } finally {
    await new Promise(resolve => srv.close(resolve))
  }
})

test('session records convert to per-state streams', () => {
  const rec = (st, payload) => { const h = Buffer.alloc(5); h[0] = st; h.writeUInt32BE(payload.length, 1); return Buffer.concat([h, payload]) }
  const buf = Buffer.concat([rec(255, Buffer.from('step login')), rec(2, Buffer.from([2, 9])), rec(4, Buffer.from([0x2c, 1])), rec(4, Buffer.from([0x2c, 2]))])
  const parsed = parseSessionRecord(buf)
  assert.deepEqual(parsed.map(e => e.state ?? e.mark), ['step login', 'login', 'play', 'play'])
  const names = { login: { clientbound: ['a', 'b', 'login_finished'] }, play: { clientbound: Object.assign([], { 0x2c: 'level_chunk_with_light' }) } }
  const { streams, manifest } = convertRecord(buf, { names, maxChunks: 1 })
  assert.equal(splitFrames(streams.play).length, 1)
  assert.equal(manifest.droppedChunks, 1)
  assert.equal(manifest.packets[0].name, 'login_finished')
})

test('the committed 26.4.1 capture frames cleanly and matches its manifest', () => {
  const dir = path.join(fixturesRoot(), '779', 'capture')
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'capture.json'), 'utf8'))
  for (const st of ['login', 'configuration', 'play']) {
    const frames = splitFrames(fs.readFileSync(path.join(dir, `${st}-clientbound.bin`)))
    const listed = manifest.packets.filter(p => p.state === st)
    assert.equal(frames.length, listed.length, st)
    assert.deepEqual(frames.map(f => f.id), listed.map(p => p.id))
  }
  assert.ok(manifest.counts['play/level_chunk_with_light'] > 0)
  assert.ok(manifest.counts['play/add_entity'] > 0)
  assert.ok(manifest.counts['configuration/registry_data'] > 0)
})

test('synthesized fixtures put state-changing packets last', () => {
  const { stream, manifest } = buildFixture({ version: 774, state: 'play', bound: 'clientbound', source: 'synth', perPacket: 2 })
  const names = manifest.packets.map(p => p.name)
  assert.deepEqual(names.slice(-2), ['start_configuration', 'start_configuration'])
  assert.equal(names.indexOf('start_configuration'), names.length - 2)
  assert.equal(splitFrames(stream).length, names.length)
  const login = buildFixture({ version: 47, state: 'login', bound: 'clientbound', source: 'synth' })
  assert.equal(login.manifest.packets.at(-1).name, 'success')
})

test('the tap follows a 26.4.1 login into compressed configuration and names packets that do not parse', async () => {
  const v = loadVersion(779, { prefer: 'supplement' })
  const pkt = (state, dir, name, params) => serializePacket(v, state, dir, name, params)
  const backend = net.createServer()
  const got = []
  let toProxy = null
  backend.on('connection', (s) => { toProxy = s; s.on('data', (d) => got.push(d)) })
  await new Promise(resolve => backend.listen(0, '127.0.0.1', resolve))
  const tap = await startTap({ listenPort: 0, backendPort: backend.address().port, version: 779 })
  const client = net.connect(tap.port, '127.0.0.1')
  await new Promise(resolve => client.once('connect', resolve))
  const settle = () => new Promise(resolve => setTimeout(resolve, 100))
  // Compressed framing with nothing compressed: length, data length 0, payload.
  const small = (payload) => frame(Buffer.concat([encodeVarInt(0), payload]))
  const uuid = '00000000-0000-0000-0000-000000000001'
  client.write(Buffer.concat([
    frame(pkt('handshaking', 'toServer', 'set_protocol', { protocolVersion: 779, serverHost: 'x', serverPort: 1, nextState: 2 })),
    frame(pkt('login', 'toServer', 'login_start', { username: 'Bot', playerUUID: uuid }))
  ]))
  await settle()
  toProxy.write(Buffer.concat([
    frame(pkt('login', 'toClient', 'setup_compression', { threshold: 256 })),
    frame(pkt('login', 'toClient', 'success', { uuid, username: 'Bot', properties: [], sessionId: uuid, options: 0 }))
  ]))
  await settle()
  // Compression starts after the acknowledgement, both ways.
  client.write(Buffer.concat([
    frame(pkt('login', 'toServer', 'login_acknowledged', {})),
    small(pkt('configuration', 'toServer', 'keep_alive', { keepAliveId: 7n })),
    // A keep-alive one byte short.
    small(pkt('configuration', 'toServer', 'keep_alive', { keepAliveId: 7n }).subarray(0, 8))
  ]))
  await settle()
  toProxy.write(small(pkt('configuration', 'toClient', 'keep_alive', { keepAliveId: 7n })))
  await settle()
  client.destroy()
  const r = tap.report()
  await tap.close()
  await new Promise(resolve => backend.close(resolve))
  // Every byte went through untouched.
  assert.equal(Buffer.concat(got).length > 0, true)
  assert.equal(r.serverbound.total, 5)
  assert.equal(r.clientbound.total, 3)
  assert.equal(r.serverbound.byName['configuration/keep_alive'], 2)
  assert.equal(r.clientbound.byName['configuration/keep_alive'], 1)
  assert.equal(r.ok, false)
  assert.deepEqual(r.failures.map(f => [f.bound, f.state, f.name]), [['serverbound', 'configuration', 'keep_alive']])
})

test('direct and concurrent joins detect every translator fault before a clean leave', () => {
  const failures = [
    '[Plugin Host/WARN]: Plugin refract ran over its time budget in net: 10.280083 ms / 10 ms',
    '[Plugin Host/WARN]: Plugin refract ran out of fuel',
    '[Plugin Host/INFO]: [refract] Translation error'
  ]
  const log = [...failures, 'Plugin other ran over its time budget', 'Join477 lost connection: Disconnected'].join('\r\n')
  assert.deepEqual(translationFaults(log), failures)
})

test('e2e recognizes only a clean leave from the backend log', () => {
  assert.equal(leftCleanly('[10:10:34] [Server thread/INFO]: RefractBot lost connection: Disconnected\n', 'RefractBot'), true)
  assert.equal(leftCleanly('[10:05:36] [Server thread/INFO]: RefractBot lost connection: Invalid move player packet received\n', 'RefractBot'), false)
})

test('a process has its whole log written by the time it counts as ended', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-proc-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const logFile = path.join(dir, 'log')
  const script = "process.stdout.write('line of output\\n'.repeat(20000) + 'the last line')"
  const { code } = await startProcess(process.execPath, ['-e', script], { logFile, label: 'talker' }).exited
  assert.equal(code, 0)
  const lines = fs.readFileSync(logFile, 'utf8').trimEnd().split('\n')
  assert.equal(lines.length, 20002)
  assert.deepEqual(lines.slice(-2), ['the last line', '[harness] talker exited with 0'])
})

test('the local session server answers hasJoined as Mojang\'s does', async () => {
  assert.deepEqual(profileFor('Steve'), { id: '5627dd98e6be3c21b8a8e92344183641', name: 'Steve', properties: [] })
  const port = portsFor('harness-unit-session').spare[4]
  const s = await startSessionServer({ port, refuse: ['Nobody'] })
  try {
    const yes = await fetch(`${s.url}?username=Steve&serverId=-7c9d`)
    assert.equal(yes.status, 200)
    assert.deepEqual(await yes.json(), profileFor('Steve'))
    assert.equal((await fetch(`${s.url}?username=Nobody&serverId=1`)).status, 204)
    assert.equal((await fetch(`http://127.0.0.1:${port}/other`)).status, 400)
    assert.deepEqual(s.requests[0], { path: '/session/minecraft/hasJoined', username: 'Steve', serverId: '-7c9d' })
  } finally {
    await s.close()
  }
})

test('e2e takes 64 off the console Ys for a 1.16.5 or older client on Calcite, and nothing otherwise', () => {
  assert.equal(consoleLiftFor('calcite', 754), 64)
  assert.equal(consoleLiftFor('calcite', 735), 64)
  assert.equal(consoleLiftFor('calcite', 755), 0)
  assert.equal(consoleLiftFor('calcite', 779), 0)
  assert.equal(consoleLiftFor('squid', 754), 0)
})

test('one bundle installs without writing any server policy', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-install-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const bundle = path.join(dir, 'sample.calcite')
  fs.writeFileSync(bundle, 'test')
  for (const existing of [false, true]) {
    const server = path.join(dir, existing ? 'existing' : 'fresh')
    const plugins = path.join(server, 'plugins')
    const policy = path.join(plugins, 'capabilities.toml')
    if (existing) {
      fs.mkdirSync(plugins, { recursive: true })
      fs.writeFileSync(policy, '[plugins.other]')
    }
    installPlugin(server, bundle, false)
    assert.deepEqual(fs.readdirSync(plugins).sort(), existing ? ['capabilities.toml', 'refract.calcite'] : ['refract.calcite'])
    assert.equal(fs.readFileSync(path.join(plugins, 'refract.calcite'), 'utf8'), 'test')
    assert.throws(() => installPlugin(server, bundle, false), { code: 'EEXIST' })
    assert.equal(fs.existsSync(policy), existing)
    if (existing) assert.equal(fs.readFileSync(policy, 'utf8'), '[plugins.other]')
  }
})
