// Independent 26.2 / 26.3 online test client. Minecraft-protocol handles the
// login exchange, including the client's join POST, and both cipher streams.
// The actual packets and registries come from the requested release's supplement.
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { ModernClient, checkedPacket, encodeFrame } from '../tests/harness/lib/modern-wire.js'
import { World } from '../tests/harness/lib/modern-world.js'
import { serializePacket } from '../tests/harness/lib/protocol.js'
import { loadVersion } from '../tests/harness/lib/versions.js'

const require = createRequire(new URL('../tests/harness/package.json', import.meta.url))
const encrypt = require('minecraft-protocol/src/client/encrypt')
const { createCipher, createDecipher } = require('minecraft-protocol/src/transforms/encryption')

function expect (ok, message) {
  if (!ok) throw new Error(message)
}

class LegacyClient extends ModernClient {
  constructor (protocol, port, attempt) {
    const version = loadVersion(protocol, { prefer: 'supplement' })
    const report = {
      server: { host: '127.0.0.1', port }, username: attempt.name,
      client: {}, parseErrors: [], handlerErrors: []
    }
    super(version, report, null, attempt.observe ?? (() => {}))
    this.attempt = attempt
    this.expectedThreshold = attempt.compression ?? 256
    this.world = new World(version)
    this.message = 'probe-' + randomUUID()
    this.chunks = 0
  }

  // This library plugin consults version only to choose between the two
  // challenge response forms. 1.21.11 uses the same verify-token form as
  // 776/777. It never selects our codec, protocol number or packet IDs.
  authenticate (challenge) {
    expect(challenge.shouldAuthenticate && !this.challenged, 'expected one authenticated challenge')
    this.challenged = true
    const { origin, token, profile } = this.attempt
    expect(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin), 'expected a local mock session service')
    const auth = new EventEmitter()
    auth.version = '1.21.11'
    auth.session = { selectedProfile: { id: profile } }
    auth.write = (name, fields) => {
      try { this.send(name, fields) } catch (err) { this.fail(err) }
    }
    auth.end = () => this.socket.destroy()
    auth.on('error', () => this.fail(new Error('local join failed')))
    auth.setEncryption = secret => {
      if (this.socket.destroyed) return
      this.cipher = createCipher(secret)
      this.decipher = createDecipher(secret)
      this.cipher.on('error', err => this.fail(err))
      this.decipher.on('error', err => this.fail(err))
      this.cipher.pipe(this.socket)
      this.decipher.on('data', bytes => {
        try { super.read(bytes) } catch (err) { this.fail(err) }
      })
    }
    encrypt(auth, { sessionServer: origin, accessToken: token, haveCredentials: true })
    auth.emit('encryption_begin', challenge)
  }

  fail (err) {
    this.failure ??= err
    this.socket.destroy()
  }

  read (bytes) {
    if (this.decipher) this.decipher.write(bytes)
    else super.read(bytes)
  }

  send (name, fields = {}) {
    if (!this.cipher) return super.send(name, fields)
    const payload = serializePacket(this.version, this.state, 'toServer', name, fields)
    const packet = checkedPacket(this.version, this.state, 'toServer', payload)
    expect(packet.name === name, 'wrong serverbound packet')
    this.cipher.write(encodeFrame(payload, this.threshold))
  }

  receive (name, data) {
    expect(!this.refusal, 'packet after refusal')
    if (this.state === 'login') {
      if (name === 'encryption_begin') return this.authenticate(data)
      expect(this.cipher && this.decipher, 'login ended before encryption')
      if (name === 'disconnect') {
        expect(this.threshold < 0 && !this.uuid, 'login advanced before refusal')
        const reason = JSON.parse(data.reason)
        expect(reason?.translate === 'multiplayer.disconnect.unverified_username', 'wrong login refusal')
        this.refusal = true
        this.leaving = true // Wait for the server to close, including any trailing data.
        return
      }
      if (name === 'compress') {
        expect(this.expectedThreshold >= 0 && this.threshold < 0 && data.threshold === this.expectedThreshold, 'unexpected compression threshold')
      } else {
        expect(name === 'success' && this.threshold === this.expectedThreshold, 'incorrect compression state at login success')
        expect(data.uuid === this.attempt.uuid && data.username === this.attempt.name, 'wrong session identity')
      }
    }

    super.receive(name, data)
    this.world.observe(name, data)
    // What the server sends waits for an answer about the textures. This player says no.
    if (name === 'add_resource_pack') this.send('resource_pack_receive', { uuid: data.uuid, result: 1 })
    if (name === 'login') {
      expect(data.onlineMode && !this.play, 'expected one online Play login')
      this.play = true
    }
    if (name === 'position') {
      const pos = {}
      for (const k of ['x', 'y', 'z', 'yaw', 'pitch']) pos[k] = data[k] + (data.flags[k] ? this.position?.[k] ?? 0 : 0)
      this.position = pos
      this.send('teleport_confirm', { teleportId: data.teleportId, ...pos })
      this.send('position_look', { ...pos, flags: { onGround: true } })
      this.send('tick_end')
    }
    if (name === 'map_chunk') this.chunks++
    if (!this.sent && this.play && this.position && this.chunks && this.world.batches) {
      const { x, y, z } = this.position
      const ground = this.world.block({ x: Math.floor(x), y: Math.floor(y) - 1, z: Math.floor(z) })
      if (ground && ground !== 'air') {
        this.send('player_loaded')
        this.send('chat_message', {
          message: this.message, timestamp: BigInt(Date.now()), salt: 0n,
          offset: 0, acknowledged: Buffer.alloc(3), checksum: 1
        })
        this.sent = true
      }
    }
    if (name === 'player_chat' && this.sent && !this.echo && data.senderUuid === this.uuid && data.plainMessage === this.message) {
      this.echo = true
      this.leaving = true
      this.cipher.end()
    }
  }
}

export async function legacySessionClient (protocol, port, attempt, timeoutMs = 20000) {
  expect(protocol === 776 || protocol === 777, 'expected protocol 776 or 777')
  const client = new LegacyClient(protocol, port, attempt)
  const timer = setTimeout(() => client.fail(new Error('timed out in ' + client.state)), timeoutMs)
  try {
    client.connect()
    await client.closed
    if (client.failure) throw client.failure
    expect(client.report.client.announced === protocol, 'wrong handshake protocol')
    expect(client.challenged && client.cipher && client.decipher, 'missing authenticated encryption')
    return {
      announced: client.report.client.announced,
      exact: attempt.matches(),
      identity: client.uuid === attempt.uuid,
      chunks: client.chunks,
      played: Boolean(client.echo && client.play && client.world.batches && client.chunks),
      refused: Boolean(client.refusal && client.state === 'login' && !client.uuid && !client.play && !client.chunks)
    }
  } finally {
    clearTimeout(timer)
    client.socket.destroy()
  }
}
