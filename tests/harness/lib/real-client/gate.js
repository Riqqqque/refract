// The door the client knocks on. It passes every byte on as it came, and does two things a direct
// connection cannot: it lets the client in only once `open` resolves, and it can make each way
// some milliseconds late, like a player who is not in the same building.
//
// The first matters from 1.14 to 1.19.4. Told to join at start, those clients connect while their
// textures and models are still loading. On a slow machine the world arrives first and the client
// crashes in its own renderer, on Mojang's own server as well. Once open it stays open: only the first
// connection waits.
//
// The game also fetches the server's resource packs here, on connections of their own: `packs` lists
// them, or adds them to the list it is given. With `losePacks` they aren't there. Refract reads a pack in parts, and the
// game asks for all of it, so a request for a part isn't the game's.

import net from 'node:net'

const PACK = /^GET \/([0-9a-f]{40}\.zip) (?![^]*\r\nrange:)/i

/** Sends what `from` says to `to`, `ms` late, in order. */
function carry (from, to, ms) {
  if (!ms) { from.pipe(to); return }
  from.on('data', (chunk) => setTimeout(() => { if (!to.destroyed) to.write(chunk) }, ms))
  from.on('end', () => setTimeout(() => to.end(), ms))
}

export async function startGate ({ port, to, latencyMs = 0, open = async () => {}, losePacks = false, packs = [] }) {
  const sockets = new Set()
  let opened
  const gate = net.createServer(async (client) => {
    sockets.add(client)
    client.setNoDelay(true)
    client.on('error', () => client.destroy())
    client.pause()
    await (opened ??= open())
    if (client.destroyed) return
    if (losePacks) {
      // Paused in the event itself: what came while the door was shut follows in the same breath.
      const first = await new Promise((resolve) => {
        client.once('data', (bytes) => { client.pause(); resolve(bytes) })
        client.once('close', () => resolve(null))
        client.resume()
      })
      if (!first) return
      const asked = PACK.exec(first.toString('latin1'))
      if (asked) {
        packs.push(asked[1])
        client.end('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
        return
      }
      client.unshift(first)
    }
    const server = net.connect({ host: '127.0.0.1', port: to })
    sockets.add(server)
    server.setNoDelay(true)
    server.on('error', () => client.destroy())
    client.on('close', () => server.destroy())
    server.on('close', () => setTimeout(() => client.destroy(), latencyMs))
    client.once('data', (first) => {
      const asked = PACK.exec(first.toString('latin1'))
      if (asked) packs.push(asked[1])
    })
    carry(client, server, latencyMs)
    carry(server, client, latencyMs)
    client.resume()
  })
  await new Promise((resolve, reject) => { gate.once('error', reject); gate.listen(port, '127.0.0.1', resolve) })
  return {
    port: gate.address().port,
    packs,
    /** Hangs up on everybody. One who still waits at the door is not let in afterwards, however late their leaving shows. */
    hangUp: () => { for (const s of sockets) s.destroy() },
    stop: () => new Promise((resolve) => { for (const s of sockets) s.destroy(); gate.close(resolve) })
  }
}
