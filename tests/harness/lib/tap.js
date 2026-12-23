// A relay between the proxy and the backend that parses every packet going either way with the
// backend version's schema, as `validate` does, and copies the bytes on untouched. It shows what
// the proxy really sends the server after translation, which the bot can't see.
//
// It follows the connection the way vanilla does: the handshake's intent; login until
// `login_acknowledged`; configuration until `finish_configuration` each way; play, and back to
// configuration on `start_configuration` / `configuration_acknowledged`. Compression: from 26.4
// (778) `setup_compression` takes effect after `login_acknowledged`, both ways; before that it
// takes effect at once (the server's packets after it, and the client's once it has seen it).
// Encryption is not followed: the backend runs offline behind Velocity forwarding, so it never
// asks for it, and a stream that turns encrypted shows up as packets that don't parse.

import net from 'node:net'
import zlib from 'node:zlib'
import { loadVersion } from './versions.js'
import { limitedLog } from './proc.js'
import { parsePacket } from './protocol.js'
import { readVarInt } from './framing.js'

const MAX_FAILURES = 50

class Side {
  constructor (dir) {
    this.dir = dir // 'toServer' or 'toClient'
    this.buf = Buffer.alloc(0)
    this.state = 'handshaking'
    this.compressed = false
  }
}

/**
 * Starts the relay on `listenPort` (0 for any free port), forwarding to `backendPort`. Options: `version` (the backend's
 * protocol), `traceFile` (one line per packet: time, direction, state, name, size, and the error
 * of one that fails). Resolves to `{ port, report(), close() }`.
 */
export async function startTap ({ listenPort, backendPort, host = '127.0.0.1', version, traceFile = null }) {
  const versionData = loadVersion(version, { prefer: 'supplement' })
  const t0 = Date.now()
  const trace = traceFile ? limitedLog(traceFile) : null
  const summary = {
    version: versionData.protocol,
    connections: 0,
    serverbound: { total: 0, failed: 0, byName: {} },
    clientbound: { total: 0, failed: 0, byName: {} },
    failures: [],
    streamErrors: []
  }
  const sockets = new Set()

  const record = (side, payload) => {
    const r = parsePacket(versionData, side.state, side.dir, payload)
    const ok = r.parsed && r.consumed
    const tally = side.dir === 'toServer' ? summary.serverbound : summary.clientbound
    tally.total++
    const name = r.name ?? `0x${(r.id ?? -1).toString(16)}`
    const key = `${side.state}/${name}`
    tally.byName[key] = (tally.byName[key] ?? 0) + 1
    if (!ok) {
      tally.failed++
      if (summary.failures.length < MAX_FAILURES) {
        summary.failures.push({ bound: side.dir === 'toServer' ? 'serverbound' : 'clientbound', state: side.state, id: r.id, name: r.name, size: r.size, error: r.error })
      }
    }
    if (trace) {
      const dir = side.dir === 'toServer' ? 'C>S' : 'S>C'
      trace.line(`${String(Date.now() - t0).padStart(6)} ${dir} ${side.state} ${name} ${r.size}${ok ? '' : ` FAIL ${r.error}`}`)
    }
    return { name: r.name, data: ok ? r.data : null }
  }

  // Applies what a packet does to the connection's states, after it has been recorded in the
  // state it was sent in.
  const follow = (conn, side, name, data) => {
    const { up, down } = conn
    if (side.dir === 'toServer') {
      if (side.state === 'handshaking' && name === 'set_protocol' && data) {
        const next = data.nextState === 1 ? 'status' : 'login'
        conn.protocol = data.protocolVersion
        up.state = next
        down.state = next
      } else if (side.state === 'login' && name === 'login_acknowledged') {
        up.state = 'configuration'
        if (conn.threshold !== null && conn.protocol >= 778) {
          up.compressed = true
          down.compressed = true
        }
      } else if (side.state === 'configuration' && name === 'finish_configuration') {
        up.state = 'play'
      } else if (side.state === 'play' && name === 'configuration_acknowledged') {
        up.state = 'configuration'
      }
    } else {
      if (side.state === 'login' && name === 'setup_compression' && data) {
        conn.threshold = data.threshold
        if (conn.protocol < 778 && data.threshold >= 0) {
          down.compressed = true
          up.compressed = true
        }
      } else if (side.state === 'login' && name === 'success') {
        down.state = 'configuration'
      } else if (side.state === 'configuration' && name === 'finish_configuration') {
        down.state = 'play'
      } else if (side.state === 'play' && name === 'start_configuration') {
        down.state = 'configuration'
      }
    }
  }

  // Takes whole frames off the front of `side.buf` and records each.
  const drain = (conn, side) => {
    for (;;) {
      let len
      try { len = readVarInt(side.buf, 0) } catch (e) { return stop(conn, side, e.message) }
      if (len === null || side.buf.length < len.size + len.value) return
      let payload = side.buf.subarray(len.size, len.size + len.value)
      side.buf = side.buf.subarray(len.size + len.value)
      if (side.compressed) {
        const dataLen = readVarInt(payload, 0)
        if (dataLen === null) return stop(conn, side, 'a compressed frame without its data length')
        payload = payload.subarray(dataLen.size)
        if (dataLen.value !== 0) {
          try { payload = zlib.inflateSync(payload) } catch (e) { return stop(conn, side, `a frame that doesn't inflate: ${e.message}`) }
        }
      }
      const { name, data } = record(side, payload)
      follow(conn, side, name, data)
    }
  }

  // A stream the tap can no longer follow: it stops parsing that side but keeps relaying.
  const stop = (conn, side, why) => {
    summary.streamErrors.push(`${side.dir === 'toServer' ? 'serverbound' : 'clientbound'} in ${side.state}: ${why}`)
    side.broken = true
  }

  const server = net.createServer((client) => {
    summary.connections++
    const conn = { up: new Side('toServer'), down: new Side('toClient'), threshold: null, protocol: version }
    const backend = net.connect(backendPort, host)
    sockets.add(client)
    sockets.add(backend)
    const relay = (from, to, side) => {
      from.on('data', (chunk) => {
        to.write(chunk)
        if (side.broken) return
        side.buf = Buffer.concat([side.buf, chunk])
        drain(conn, side)
      })
      from.on('end', () => to.end())
      from.on('close', () => { to.destroy(); sockets.delete(from) })
      from.on('error', () => to.destroy())
    }
    relay(client, backend, conn.up)
    relay(backend, client, conn.down)
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(listenPort, host, resolve)
  })
  return {
    port: server.address().port,
    report () {
      return { ...summary, ok: summary.serverbound.failed === 0 && summary.clientbound.failed === 0 && summary.streamErrors.length === 0 }
    },
    async close () {
      for (const s of sockets) s.destroy()
      await new Promise(resolve => server.close(resolve))
      trace?.close()
    }
  }
}
