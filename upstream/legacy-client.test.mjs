// Local wire fixtures only. The opt-in Calcite run also verifies the host log.
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import net from 'node:net'
import test from 'node:test'
import { readVarInt } from '../tests/harness/lib/framing.js'
import { checkedPacket, decodeFrame, encodeFrame } from '../tests/harness/lib/modern-wire.js'
import { portsFor } from '../tests/harness/lib/ports.js'
import { serializePacket } from '../tests/harness/lib/protocol.js'
import { loadVersion } from '../tests/harness/lib/versions.js'
import { legacySessionClient } from './legacy-client.mjs'
import { startLegacySession } from './legacy-session.mjs'

const require = createRequire(new URL('../tests/harness/package.json', import.meta.url))
const dependency = createRequire(require.resolve('minecraft-protocol'))
const NodeRSA = dependency('node-rsa')
const yggdrasil = dependency('yggdrasil')
const { createCipher, createDecipher } = require('minecraft-protocol/src/transforms/encryption')
const ports = process.env.REFRACT_PORT_SLOT ? portsFor(process.env.REFRACT_PORT_SLOT).spare : []

test('the session service rejects stale, missing, mismatched or duplicate joins', async t => {
  const mock = await startLegacySession(ports[0] ?? 0)
  t.after(() => mock.close())
  const begin = () => mock.begin('Probe776', false)
  const join = a => fetch(a.origin + '/session/minecraft/join', {
    method: 'POST', body: JSON.stringify({ accessToken: a.token, selectedProfile: a.profile, serverId: '-1234abcd' })
  })
  const lookup = (name = 'Probe776', id = '-1234abcd') => fetch(mock.url + '?username=' + name + '&serverId=' + id)
  const previous = begin()
  const fresh = begin()
  assert.equal((await join(previous)).status, 400)
  assert.ok(!fresh.matches())
  for (const request of [() => lookup('Other'), () => lookup('Probe776', '1234abcd')]) {
    const a = begin()
    assert.equal((await join(a)).status, 204)
    assert.equal((await request()).status, 400)
    assert.ok(!a.matches())
  }
  const missing = begin()
  assert.equal((await lookup()).status, 400)
  assert.ok(!missing.matches())
  const a = begin()
  assert.equal((await join(a)).status, 204)
  assert.equal((await lookup()).status, 200)
  assert.ok(a.matches())
  assert.equal((await lookup()).status, 400)
  assert.ok(!a.matches())
})

// Use minecraft-protocol's server dependencies for a loopback peer. NodeRSA's
// PKCS#1 mode matches the library's server login implementation. No accounts,
// credentials or keys from outside this test are used.
async function peer (socket, protocol, attempt, keys, scenario) {
  const version = loadVersion(protocol, { prefer: 'supplement' })
  let state = 'handshaking'
  let threshold = -1
  let cipher, decipher
  let buffer = Buffer.alloc(0)
  const stream = socket[Symbol.asyncIterator]()
  async function read (name) {
    while (true) {
      const n = readVarInt(buffer)
      if (n && buffer.length >= n.size + n.value) {
        const body = decodeFrame(buffer.subarray(n.size, n.size + n.value), threshold)
        buffer = buffer.subarray(n.size + n.value)
        const packet = checkedPacket(version, state, 'toServer', body)
        assert.equal(packet.name, name)
        return packet.data
      }
      const { done, value } = await stream.next()
      assert.ok(!done, 'ended before ' + name)
      buffer = Buffer.concat([buffer, decipher ? decipher.update(value) : value])
    }
  }
  function send (name, fields = {}) {
    const bytes = encodeFrame(serializePacket(version, state, 'toClient', name, fields), threshold)
    socket.write(cipher ? cipher.update(bytes) : bytes)
  }
  assert.equal((await read('set_protocol')).protocolVersion, protocol)
  state = 'login'
  const start = await read('login_start')
  assert.equal(start.username, attempt.name)
  assert.notEqual(start.playerUUID, attempt.uuid)
  const refusal = { reason: '{"translate":"multiplayer.disconnect.unverified_username"}' }
  if (scenario === 'plaintext') {
    send('disconnect', refusal)
    return
  }
  const verifyToken = randomBytes(4)
  const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' })
  const serverId = ''
  send('encryption_begin', { publicKey, serverId, verifyToken, shouldAuthenticate: true })
  const response = await read('encryption_begin')
  const key = new NodeRSA(keys.privateKey.export({ type: 'pkcs1', format: 'pem' }), 'pkcs1', { environment: 'browser', encryptionScheme: 'pkcs1' })
  assert.ok(key.decrypt(response.verifyToken).equals(verifyToken), 'wrong challenge response')
  const secret = key.decrypt(response.sharedSecret)
  const service = yggdrasil.server({ host: attempt.origin })
  const result = service.hasJoined(attempt.name, serverId, secret, publicKey)
  cipher = createCipher(secret)
  decipher = createDecipher(secret)
  if (scenario === 'deny') {
    await assert.rejects(result)
    send('disconnect', refusal)
    return
  }
  const profile = await result
  assert.equal(profile.id, attempt.profile)
  send('compress', { threshold: 256 })
  threshold = 256
  send('success', { uuid: scenario === 'wrong-uuid' ? start.playerUUID : attempt.uuid, username: attempt.name, properties: [], sessionId: randomUUID() })
  if (scenario === 'wrong-uuid') return
  await read('login_acknowledged')
  state = 'configuration'
  await read('settings')
  const name = 'minecraft:overworld'
  const value = { type: 'compound', value: { min_y: { type: 'int', value: 0 }, height: { type: 'int', value: 16 } } }
  send('registry_data', { id: 'minecraft:dimension_type', entries: [{ key: name, value }] })
  send('finish_configuration')
  await read('finish_configuration')
  state = 'play'
  send('login', {
    entityId: 4, isHardcore: false, worldNames: [name], maxPlayers: 10, viewDistance: 4, simulationDistance: 4,
    reducedDebugInfo: false, enableRespawnScreen: true, doLimitedCrafting: false, onlineMode: true,
    worldState: { name, dimension: 0, hashedSeed: 0n, gamemode: 'survival', previousGamemode: 0, isDebug: false, isFlat: true, portalCooldown: 0, seaLevel: 0 },
    enforcesSecureChat: false
  })
  send('position', { teleportId: 12, x: 0.5, y: 1, z: 0.5, dx: 0, dy: 0, dz: 0, yaw: 0, pitch: 0, flags: {} })
  const teleport = await read('teleport_confirm')
  assert.equal(teleport.teleportId, 12)
  assert.equal(teleport.x, protocol === 776 ? undefined : 0.5)
  await read('position_look')
  await read('tick_end')
  if (scenario === 'no-chunks') return
  send('add_resource_pack', { uuid: attempt.uuid, url: 'http://127.0.0.1/a.zip', hash: '0'.repeat(40), forced: false })
  assert.equal((await read('resource_pack_receive')).result, 1)
  const mask = protocol === 776 ? [] : Buffer.alloc(0)
  send('chunk_batch_start')
  send('map_chunk', {
    x: 0, z: 0, heightmaps: [], chunkData: Buffer.of(16, 0, 0, 0, 0, 1, 0, 0), blockEntities: [],
    skyLightMask: mask, blockLightMask: mask, emptySkyLightMask: mask, emptyBlockLightMask: mask,
    skyLight: [], blockLight: []
  })
  send('chunk_batch_finished', { batchSize: 1 })
  await read('chunk_batch_received')
  await read('player_loaded')
  const chat = await read('chat_message')
  send('player_chat', {
    globalIndex: 0, senderUuid: attempt.uuid, index: 0, plainMessage: chat.message,
    timestamp: chat.timestamp, salt: 0n, previousMessages: [], filterType: 0, type: { chatType: 0 },
    networkName: { type: 'string', value: attempt.name }
  })
}

test('a verified session requires the service UUID, encrypted Play and chunks on each release', async t => {
  const mock = await startLegacySession(ports[0] ?? 0)
  t.after(() => mock.close())
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const server = net.createServer()
  server.listen(ports[2] ?? 0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  for (const protocol of [776, 777]) {
    const errors = {
      plaintext: /login ended before encryption/,
      'wrong-uuid': /wrong session identity/,
      'no-chunks': /unexpected end in play/
    }
    for (const scenario of ['plaintext', 'deny', 'wrong-uuid', 'no-chunks', 'allow']) {
      const attempt = mock.begin('Probe' + protocol, scenario === 'deny')
      const serving = once(server, 'connection').then(async ([socket]) => {
        try { await peer(socket, protocol, attempt, keys, scenario) } finally { socket.end() }
      })
      const client = legacySessionClient(protocol, server.address().port, attempt, 5000)
      const result = errors[scenario] ? assert.rejects(client, errors[scenario]) : client
      const [, evidence] = await Promise.all([serving, result])
      assert.equal(attempt.matches(), scenario !== 'plaintext')
      if (scenario === 'allow' || scenario === 'deny') {
        const allowed = scenario === 'allow'
        assert.deepEqual(evidence, { announced: protocol, exact: true, identity: allowed, chunks: allowed ? 1 : 0, played: allowed, refused: !allowed })
      }
    }
  }
})
