// One offline connection. The supplement provides the wire codec in both
// directions, including login options and the version-specific teleport reply.
import fs from 'node:fs'
import net from 'node:net'
import { deflateSync, inflateSync } from 'node:zlib'
import { randomUUID } from 'node:crypto'
import { encodeVarInt, frame, readVarInt } from './framing.js'
import { parsePacket, serializePacket } from './protocol.js'
import { Known } from './strict-state.js'
import { textFaults } from './strict-text.js'

const MAX_PACKET = 8388608

export function encodeFrame (payload, threshold) {
  if (threshold < 0) return frame(payload)
  return frame(payload.length < threshold
    ? Buffer.concat([Buffer.of(0), payload])
    : Buffer.concat([encodeVarInt(payload.length), deflateSync(payload)]))
}

export function decodeFrame (body, threshold) {
  if (threshold < 0) return body
  const size = readVarInt(body)
  if (!size || size.value < 0 || size.value > MAX_PACKET) throw new Error('invalid uncompressed length')
  const data = body.subarray(size.size)
  if (!size.value) return data
  if (size.value < threshold) throw new Error('compressed packet below threshold')
  const payload = inflateSync(data, { maxOutputLength: size.value })
  if (payload.length !== size.value) throw new Error('wrong inflated length')
  return payload
}

export function checkedPacket (version, state, bound, payload) {
  const p = parsePacket(version, state, bound, payload)
  if (p.error || !p.consumed) throw new Error(`${state} ${bound} ${p.name ?? p.id}: ${p.error}`)
  return p
}

function detail (name, data) {
  if (['map_chunk', 'tags', 'registry_data', 'declare_commands', 'declare_recipes', 'advancements', 'update_light'].includes(name)) return ''
  if (data == null) return ''
  return JSON.stringify(data, (_, v) => typeof v === 'bigint' ? String(v) : v).slice(0, 500)
}

export class ModernClient {
  constructor (version, report, trace, observe) {
    this.version = version
    this.report = report
    this.observe = observe
    this.state = 'handshaking'
    this.threshold = -1
    this.buffer = Buffer.alloc(0)
    this.start = Date.now()
    this.trace = trace ? fs.openSync(trace, 'w') : null
    this.socket = new net.Socket()
    this.socket.setNoDelay()
    this.socket.on('error', err => { this.failure ??= err })
    this.closed = new Promise(resolve => this.socket.once('close', () => {
      this.report.ended = this.leaving ? 'client quit' : 'socket closed'
      if (this.buffer.length) this.failure ??= new Error('connection ended during a frame')
      if (!this.leaving) this.failure ??= new Error('unexpected end in ' + this.state)
      if (this.trace !== null) fs.closeSync(this.trace)
      resolve()
    }))
    this.socket.on('data', chunk => {
      try {
        this.read(chunk)
      } catch (err) {
        this.failure = err
        this.socket.destroy()
      }
    })
  }

  log (way, name, data) {
    if (this.trace !== null) fs.writeSync(this.trace, `${Date.now() - this.start} ${way} ${this.state} ${name} ${detail(name, data)}\n`)
  }

  connect () {
    const { server: { host, port }, username } = this.report
    this.socket.connect(port, host)
    this.send('set_protocol', { protocolVersion: this.version.protocol, serverHost: host, serverPort: port, nextState: 2 })
    this.state = 'login'
    this.send('login_start', { username, playerUUID: randomUUID() })
  }

  send (name, fields = {}) {
    if (this.failure) throw this.failure
    // A final chunk batch or keepalive can arrive after our FIN. Still parse and
    // observe it, but the write half of the socket has already closed.
    if (this.leaving && this.socket.writableEnded) return
    const payload = serializePacket(this.version, this.state, 'toServer', name, fields)
    const packet = checkedPacket(this.version, this.state, 'toServer', payload)
    if (packet.name !== name) throw new Error('serialized the wrong packet for ' + name)
    this.socket.write(encodeFrame(payload, this.threshold))
    if (name === 'set_protocol') this.report.client.announced = packet.data.protocolVersion
    this.log('C>S', name, packet.data)
  }

  read (chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk])
    while (this.buffer.length) {
      let packet
      try {
        const length = readVarInt(this.buffer)
        if (!length) return
        if (length.value <= 0 || length.value > 0x1fffff) throw new Error('invalid frame length')
        const end = length.size + length.value
        if (this.buffer.length < end) return
        const payload = decodeFrame(this.buffer.subarray(length.size, end), this.threshold)
        this.buffer = this.buffer.subarray(end)
        packet = checkedPacket(this.version, this.state, 'toClient', payload)
      } catch (err) {
        this.report.parseErrors.push({ state: this.state, error: err.message })
        throw err
      }
      // This client reads any text; the game doesn't, and would be gone.
      for (const error of textFaults(this.version.protocol, this.state, packet.name, packet.data)) this.report.parseErrors.push({ kind: 'a text the game refuses', state: this.state, name: packet.name, error })
      this.known ??= new Known(this.version)
      if (this.state === 'play') for (const error of this.known.faults(packet.name, packet.data)) this.report.parseErrors.push({ kind: 'something the game fails on', state: this.state, name: packet.name, error })
      this.log('S>C', packet.name, packet.data)
      try {
        this.receive(packet.name, packet.data)
      } catch (err) {
        this.report.handlerErrors.push({ event: packet.name, error: err.message })
        throw err
      }
    }
  }

  receive (name, data) {
    if (name === 'disconnect' || name === 'kick_disconnect') {
      this.report.kicked = detail(name, data)
      this.observe(name, data)
      throw new Error('kicked: ' + this.report.kicked)
    }
    if (name === 'compress') this.threshold = data.threshold
    // As the game does with a question it doesn't know, such as a proxy's.
    if (name === 'login_plugin_request') this.send('login_plugin_response', { messageId: data.messageId, data: undefined })
    if (name === 'setup_compression') this.deferred = data.threshold
    if (name === 'success') {
      if (data.username !== this.report.username) throw new Error('wrong profile at login')
      this.uuid = data.uuid
      this.send('login_acknowledged')
      // From 778 the acknowledgement itself is still uncompressed.
      if (data.options & 2) {
        if (!(this.deferred >= 0)) throw new Error('compression enabled without a threshold')
        this.threshold = this.deferred
      }
      this.state = 'configuration'
      this.send('settings', {
        locale: 'en_us', viewDistance: 4, chatFlags: 0, chatColors: true, skinParts: 127,
        mainHand: 1, enableTextFiltering: false, enableServerListing: true, particleStatus: 'all'
      })
    }
    if (name === 'select_known_packs') this.send(name, { packs: [] })
    if (name === 'finish_configuration') {
      this.send(name)
      this.state = 'play'
    }
    // A proxy sends its player to another server.
    if (name === 'start_configuration') {
      this.send('configuration_acknowledged')
      this.state = 'configuration'
    }
    if (name === 'keep_alive') this.send(name, data)
    if (name === 'ping') this.send('pong', data)
    if (name === 'chunk_batch_finished') this.send('chunk_batch_received', { chunksPerTick: 8 })
    this.observe(name, data)
  }
}
