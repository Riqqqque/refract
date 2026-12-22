// A loopback peer for the client, independent of the Calcite integration run.
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import net from 'node:net'
import test from 'node:test'
import { portsFor } from '../tests/harness/lib/ports.js'
import { clientLibrary, PROTOCOLS } from '../tests/harness/lib/versions.js'
import { startLegacySession } from './legacy-session.mjs'
import { olderSessionClient } from './older-client.mjs'

const require = createRequire(new URL('../tests/harness/package.json', import.meta.url))
const { Client } = require('minecraft-protocol')
const dependency = createRequire(require.resolve('minecraft-protocol'))
const NodeRSA = dependency('node-rsa')
const yggdrasil = dependency('yggdrasil')
// The 776/777 fixture also runs under node --test and takes spare ports 0 and 2.
const ports = process.env.REFRACT_PORT_SLOT ? portsFor(process.env.REFRACT_PORT_SLOT).spare : []

async function peer (socket, protocol, attempt, keys, scenario) {
  const server = new Client(true, clientLibrary(protocol).version)
  server.on('set_protocol', packet => {
    assert.equal(packet.protocolVersion, protocol)
    assert.equal(packet.nextState, 2)
    server.state = 'login'
  })
  server.setSocket(socket)
  const [start] = await once(server, 'login_start')
  assert.equal(start.username, attempt.name)
  assert.notEqual(start.playerUUID, attempt.uuid)
  const refusal = { reason: protocol < 335 ? '{"text":"The server couldn\'t verify your account."}' : '{"translate":"multiplayer.disconnect.unverified_username"}' }
  if (scenario === 'plaintext') return server.write('disconnect', refusal)

  const verifyToken = randomBytes(4)
  const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' })
  server.write('encryption_begin', { publicKey, serverId: '', verifyToken, shouldAuthenticate: scenario !== 'unauthenticated' })
  if (scenario === 'unauthenticated') return
  const [response] = await once(server, 'encryption_begin')
  const token = [759, 760].includes(protocol) ? response.crypto.verifyToken : response.verifyToken
  assert.ok(keys.privateKey.decrypt(token).equals(verifyToken), 'wrong challenge response')
  const secret = keys.privateKey.decrypt(response.sharedSecret)
  server.setEncryption(secret)
  if (scenario === 'no-lookup') return server.write('disconnect', refusal)
  const result = yggdrasil.server({ host: attempt.origin }).hasJoined(attempt.name, '', secret, publicKey)
  if (scenario === 'deny') {
    await assert.rejects(result)
    return server.write('disconnect', refusal)
  }
  const profile = await result
  assert.equal(profile.id, attempt.profile)
  server.write('compress', { threshold: 256 })
  server.compressionThreshold = 256
  server.write('success', {
    username: attempt.name, uuid: scenario === 'wrong-uuid' ? start.playerUUID : attempt.uuid, properties: []
  })
  if (scenario === 'wrong-uuid') return
  const data = require('minecraft-data')(server.version)
  const login = data.loginPacket
  if (protocol >= 764) {
    // Settings can arrive in the same read as the login acknowledgement.
    server.once('login_acknowledged', () => { server.state = 'configuration' })
    const [settings] = await once(server, 'settings')
    assert.equal(settings.viewDistance, 4)
    if (protocol >= 766) {
      for (const entry of Object.values(login.dimensionCodec)) server.write('registry_data', entry)
    } else {
      server.write('registry_data', { codec: login.dimensionCodec })
    }
    server.write('finish_configuration', {})
    server.once('finish_configuration', () => { server.state = 'play' })
    await once(server, 'finish_configuration')
  } else server.state = 'play'
  server.write('login', protocol === 47 ? {
    entityId: 4, gameMode: 0, dimension: 0, difficulty: 0,
    maxPlayers: 10, levelType: 'flat', reducedDebugInfo: false
  } : login)
  server.write('position', {
    x: 0.5, y: 1, z: 0.5, dx: 0, dy: 0, dz: 0, yaw: 0, pitch: 0,
    teleportId: 1, flags: protocol >= 768 ? {} : 0, dismountVehicle: false
  })
  server.write('update_health', { health: 20, food: 20, foodSaturation: 5 })
  if (scenario === 'no-chunks') return
  // The question about the textures, which has to be answered before the server sends the world.
  const offer = { url: 'http://127.0.0.1/a.zip', hash: '0'.repeat(40), forced: false }
  if (protocol >= 765) server.write('add_resource_pack', { ...offer, uuid: attempt.uuid })
  else server.write('resource_pack_send', offer)
  const [answer] = await once(server, 'resource_pack_receive')
  assert.equal(answer.result, 1)
  // A single stone block at the origin. Require the real client to load it.
  if (protocol === 47) {
    const chunkData = Buffer.alloc(8192 + 2048 + 2048 + 256)
    chunkData.writeUInt16LE(1 << 4)
    server.write('map_chunk', { x: 0, z: 0, groundUp: true, bitMap: 1, chunkData })
  } else {
    const Chunk = require('prismarine-chunk')(server.version)
    const column = new Chunk()
    column.setBlockStateId({ x: 0, y: 0, z: 0 }, data.blocksByName.stone.defaultState)
    if (protocol >= 764) server.write('chunk_batch_start', {})
    server.write('map_chunk', {
      x: 0, z: 0, chunkData: column.dump(), ...column.dumpLight(), blockEntities: [], trustEdges: true,
      heightmaps: protocol >= 770 ? [] : { type: 'compound', name: '', value: {} }
    })
    if (protocol >= 764) server.write('chunk_batch_finished', { batchSize: 1 })
  }
  const [chat] = await once(server, protocol < 759 ? 'chat' : 'chat_message')
  assert.match(chat.message, /^probe-/)
  if (protocol < 759) {
    server.write('chat', {
      message: JSON.stringify({ text: `<${attempt.name}> ${chat.message}` }), position: 0, sender: attempt.uuid
    })
  } else {
    const name = JSON.stringify({ text: attempt.name })
    server.write('player_chat', {
      globalIndex: 0, index: 0, senderUuid: attempt.uuid, senderName: name,
      signedChatContent: JSON.stringify({ text: chat.message }), plainMessage: chat.message,
      timestamp: chat.timestamp, salt: 0n, signature: protocol <= 760 ? Buffer.alloc(0) : undefined,
      previousMessages: [], filterType: 0, type: protocol >= 766 ? { chatType: 0 } : 0,
      networkName: protocol >= 765 ? { type: 'string', value: attempt.name } : name
    })
  }
  await once(server, 'end')
}

test('direct encrypted challenges use each release handshake and require a verified session', async t => {
  const mock = await startLegacySession(ports[4] ?? 0)
  t.after(() => mock.close())
  const server = net.createServer()
  server.listen(ports[5] ?? 0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const keys = {
    publicKey: pair.publicKey,
    privateKey: new NodeRSA(pair.privateKey.export({ type: 'pkcs1', format: 'pem' }), 'pkcs1', {
      environment: 'browser', encryptionScheme: 'pkcs1'
    })
  }
  async function exchange (protocol, scenario, error) {
    const attempt = mock.begin('Probe' + protocol, scenario === 'deny')
    const serving = once(server, 'connection').then(async ([socket]) => {
      try { await peer(socket, protocol, attempt, keys, scenario) } finally { socket.end() }
    })
    const client = olderSessionClient(protocol, server.address().port, attempt, 5000)
    const [, evidence] = await Promise.all([serving, error ? assert.rejects(client, error) : client])
    assert.equal(attempt.matches(), !['plaintext', 'unauthenticated', 'no-lookup'].includes(scenario))
    if (!error) {
      const allowed = scenario === 'allow'
      assert.deepEqual(evidence, { announced: protocol, exact: true, identity: allowed, chunks: allowed ? 1 : 0, played: allowed, refused: !allowed })
    }
  }
  await exchange(47, 'plaintext', /login ended before encryption/)
  await exchange(775, 'unauthenticated', /expected one authenticated challenge/)
  await exchange(760, 'no-lookup', /missing or mismatched session lookup/)
  await exchange(775, 'wrong-uuid', /wrong session identity/)
  await exchange(47, 'no-chunks', /unexpected end in play/)
  for (const protocol of [47, 758, 759, 760, 764, 775]) await exchange(protocol, 'allow')
  for (const protocol of PROTOCOLS.filter(p => p <= 775)) await exchange(protocol, 'deny')
})
