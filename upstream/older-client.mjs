// 1.8 through 26.1.2. Use the ordinary minecraft-protocol client for the
// entire exchange, including the challenge form specific to 1.19/1.19.2.
// Mineflayer decodes the spawn column and handles movement and chat.
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { checkedPacket } from '../tests/harness/lib/modern-wire.js'
import { clientLibrary, loadVersion } from '../tests/harness/lib/versions.js'

const require = createRequire(new URL('../tests/harness/package.json', import.meta.url))
const { Client } = require('minecraft-protocol')
const { createBot } = require('mineflayer')

function expect (ok, message) {
  if (!ok) throw new Error(message)
}

// FullPacketParser normally logs partial reads and trailing bytes and continues.
// Fail this connection instead. Check login before the library advances state.
class ProbeClient extends Client {
  setSerializer (state) {
    super.setSerializer(state)
    const parser = this.deserializer
    const parse = parser.parsePacketBuffer.bind(parser)
    parser.parsePacketBuffer = bytes => {
      let packet
      try { packet = parse(bytes) } catch (err) {
        throw new Error(`invalid ${state} packet: ${err.message}`)
      }
      expect(packet.metadata.size === bytes.length, 'trailing bytes in ' + packet.data.name)
      this.inspectPacket(state, packet.data.name, packet.data.params)
      return packet
    }
  }
}

export async function olderSessionClient (protocol, port, attempt, timeoutMs = 20000) {
  expect(Number.isInteger(protocol) && protocol >= 47 && protocol <= 775, 'expected protocol 47 through 775')
  expect(/^http:\/\/127\.0\.0\.1:\d+$/.test(attempt.origin), 'expected a local mock session service')
  const compression = attempt.compression ?? 256
  const version = loadVersion(protocol)
  const lib = clientLibrary(protocol)
  const message = 'probe-' + randomUUID()
  let announced, challenged, identity, play, spawned, positioned, sent, echo, unheard, refused, failure
  let refusals = 0
  let chunks = 0

  function inspect (state, name, data) {
    expect(!refused, 'packet after refusal')
    if (state === 'login') {
      if (name === 'encryption_begin') {
        expect(!challenged && (protocol < 766 || data.shouldAuthenticate), 'expected one authenticated challenge')
        challenged = true
        // Login Start carries an unrelated UUID where available. Only the
        // local join POST and the server's lookup know the selected profile.
        client.session = { selectedProfile: { id: attempt.profile } }
        return
      }
      expect(challenged && client.cipher && client.decipher, 'login ended before encryption')
      expect(attempt.matches(), 'missing or mismatched session lookup')
      if (name === 'disconnect') {
        expect(client.compressionThreshold < 0 && !identity, 'login advanced before refusal')
        // 1.8 to 1.11.2 don't know the key, so Refract sends them the words.
        const reason = JSON.parse(data.reason)
        expect(protocol < 335 ? /couldn't verify your account/.test(reason?.text) : reason?.translate === 'multiplayer.disconnect.unverified_username', 'wrong login refusal')
        refused = true
        return
      }
      if (name === 'compress') {
        expect(compression >= 0 && client.compressionThreshold < 0 && data.threshold === compression, 'unexpected compression threshold')
        return
      }
      expect(name === 'success' && !identity && Math.max(-1, client.compressionThreshold) === compression, 'incorrect compression state at login success')
      expect(data.username === attempt.name && data.uuid === attempt.uuid, 'wrong session identity')
      identity = true
      return
    }
    expect(identity && name !== 'kick_disconnect' && name !== 'disconnect', 'unexpected disconnect in ' + state)
    attempt.observe?.(name, data)
    // Refract asks about its textures once they are made, and what the server sends waits for the answer. This player says no.
    if (name === 'resource_pack_send' || name === 'add_resource_pack') {
      client.write('resource_pack_receive', { hash: data.hash, uuid: data.uuid, result: 1 })
    }
    if (name === 'login') {
      expect(state === 'play' && !play && client.uuid === attempt.uuid, 'expected one verified Play login')
      play = true
    }
  }

  const options = {
    Client: ProbeClient, host: '127.0.0.1', port, username: attempt.name, version: lib.version,
    clientSettings: { viewDistance: 4 }, hideErrors: true,
    sessionServer: attempt.origin, haveCredentials: true, accessToken: attempt.token,
    auth (client, options) {
      client.username = attempt.name
      client.uuid = randomUUID()
      if (attempt.keys) client.profileKeys = attempt.keys
      // Includes the harness's documented 1.14.2 supplement. Inspect the
      // serialized bytes with the target schema even for a shared codec.
      options.protocolVersion = lib.announce
      client.serializer.once('data', bytes => {
        const packet = checkedPacket(version, 'handshaking', 'toServer', bytes)
        expect(packet.name === 'set_protocol' && packet.data.nextState === 2, 'expected a login handshake')
        announced = packet.data.protocolVersion
      })
      client.inspectPacket = inspect
    }
  }
  const bot = createBot(options)
  const client = bot._client
  function fail (err) {
    failure ??= err
    client.socket.destroy()
  }
  bot.on('error', fail)
  bot.once('spawn', () => { spawned = true })
  bot.once('forcedMove', () => { positioned = true })
  bot.on('messagestr', (text, type, _, sender) => {
    // Where the server wants chat signed, it answers a game that can't with why. Whoever is told so has to stay in.
    // The same goes for a command with words of their own, and every other command works.
    if (attempt.keys && sent && /only takes signed chat/.test(text)) {
      refusals++
      if (refusals === 1) bot.chat('/me waves')
      if (refusals === 2) bot.chat('/help')
      return
    }
    if (refusals === 2 && !unheard && text.startsWith('/')) {
      unheard = true
      setTimeout(() => bot.quit(), 1000)
      return
    }
    if (!sent || echo || type !== 'chat' || !text.includes(message)) return
    if (sender ? sender !== attempt.uuid : !text.includes(attempt.name)) return
    echo = true
    bot.quit()
  })
  // Wait for the client plugins before connecting, including on fast loopback.
  await new Promise(resolve => bot.once('inject_allowed', resolve))
  options.connect(client)
  const timer = setTimeout(() => fail(new Error('timed out in ' + client.state)), timeoutMs)
  const poll = setInterval(() => {
    if (failure || !play || !spawned || !positioned || sent) return
    try {
      const ground = bot.blockAt(bot.entity.position.offset(0, -1, 0))
      if (!ground || ground.name === 'air') return
      chunks = bot.world.getColumns().length
      if (chunks > 0) {
        sent = true
        bot.chat(message)
      }
    } catch (err) { fail(err) }
  }, 50)
  try {
    await new Promise(resolve => client.socket.once('close', resolve))
    if (failure) throw failure
    expect(!client.splitter.buffer.length, 'connection ended during a frame')
    expect(announced === protocol, 'wrong handshake protocol')
    expect(challenged && client.cipher && client.decipher, 'missing authenticated encryption')
    expect(refused || echo || unheard, 'unexpected end in ' + client.state)
    return {
      announced, exact: attempt.matches(), identity: Boolean(identity), chunks,
      played: Boolean(play && chunks && echo),
      ...(unheard ? { unheard } : {}),
      refused: Boolean(refused && client.state === 'login' && !identity && !play && !chunks)
    }
  } finally {
    clearTimeout(timer)
    clearInterval(poll)
    client.socket.destroy()
  }
}
