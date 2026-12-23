// A local stand-in for Mojang's session server, for online-mode logins through the proxy
// (`proxy.session-server` in its config). It answers `hasJoined` the way the real one does for a
// player who joined: 200 and the profile, UUID without hyphens. It trusts every name, so it
// proves that the proxy asks and reads the answer, not that the client really joined.

import http from 'node:http'
import { nameToMcOfflineUUID } from 'minecraft-protocol/src/datatypes/uuid.js'

/** The profile the server gives `name`: its offline UUID, so it matches what offline mode gives. */
export function profileFor (name) {
  return { id: nameToMcOfflineUUID(name).replace(/-/g, ''), name, properties: [] }
}

/**
 * Starts the server on 127.0.0.1:`port`. With `keys` (chat-keys.js), Calcite takes its key for players' chat keys from here, when it
 * is started with `args`. `refuse` names players it answers 204 for (vanilla's
 * "didn't join"), and `profile` gives the profile of any other. Every request is kept in `requests`: path, username and
 * serverId.
 */
export function startSessionServer ({ port, refuse = [], profile = profileFor, keys }) {
  const requests = []
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    const json = body => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    if (keys && url.pathname === '/keys') return json({ profilePropertyKeys: [], playerCertificateKeys: [{ publicKey: keys.publicKey }] })
    if (keys && url.pathname === '/discovery') {
      return json({
        environment: 'test',
        discovery: {
          session: { endpoints: { verify: { uri: `http://127.0.0.1:${port}/session/minecraft/hasJoined` } } },
          authentication: { endpoints: { getPublicKeys: { uri: `http://127.0.0.1:${port}/keys`, validUris: [] } } },
          player: null
        }
      })
    }
    const username = url.searchParams.get('username')
    const serverId = url.searchParams.get('serverId')
    requests.push({ path: url.pathname, username, serverId })
    if (url.pathname !== '/session/minecraft/hasJoined' || !username || serverId === null) {
      res.writeHead(400).end()
      return
    }
    if (refuse.includes(username)) {
      res.writeHead(204).end()
      return
    }
    json(profile(username))
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${port}/session/minecraft/hasJoined`,
        args: [`-Dminecraft.api.discovery.host=http://127.0.0.1:${port}/discovery`],
        requests,
        close: () => new Promise((r) => server.close(() => r()))
      })
    })
  })
}
