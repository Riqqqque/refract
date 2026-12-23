// A server in online mode with Mojang's own client on it, without an account: a login service of our own knows the one
// made-up player, as Mojang's does a real one. The client and the server ask it because they are started with its
// address, which both have a setting for. Nothing goes to Mojang, and the keys are made for the run.

import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import http from 'node:http'
import { chatKeyService } from '../chat-keys.js'
import { toProtocol } from '../versions.js'
import { expect } from './player.js'

/** The newest version whose chat 26.4.1 can't check, 1.19.2: what the game signs there, it signs in another way. */
const UNSIGNED = 760

/** Older games have Mojang's address written into them, and newer ones ignore the settings for it. */
export const takesAccount = (version) => /^1\./.test(version) && toProtocol(version) >= 754

/**
 * Whether a chat key that our service signs is taken. 1.19.3 and 1.19.4 look at the keys of everyone in the player list, their own
 * too, with Mojang's key, which is in their files, and leave when it doesn't fit. Velocity does the same with the key that 1.19 to
 * 1.19.2 log in with, and refuses them. 1.20 and newer ask the service which key to look with.
 */
export const takesChatKey = (version, { behindVelocity = false } = {}) => {
  const protocol = toProtocol(version)
  return protocol < (behindVelocity ? 759 : 761) || protocol > 762
}

const json = (res, body) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
/** A key as the game reads one. */
const pem = (key, type, name) => `-----BEGIN RSA ${name} KEY-----\n${key.export({ type, format: 'der' }).toString('base64').replace(/.{1,76}/g, '$&\n')}-----END RSA ${name} KEY-----\n`

/**
 * The service for the player `name`, on `port`, or on a free one with 0. `client` is what the game is started with and `server` what Calcite is.
 * `asked` has the paths they asked for, without what was in the questions. Without `chatKey` the player gets none.
 */
export async function startAccount (port, name, { chatKey = true } = {}) {
  const uuid = randomUUID()
  const token = randomUUID()
  const id = uuid.replaceAll('-', '')
  const keys = chatKeyService()
  const asked = []
  let origin
  let joining = null
  const profile = { id, name, properties: [] }
  const allowed = { enabled: true }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    let body = ''
    for await (const part of req) if ((body += part).length > 65536) return req.destroy()
    const what = `${req.method} ${url.pathname.replace(id, '<id>').replace(uuid, '<id>')}`
    asked.push(what)
    switch (what) {
      case 'POST /session/minecraft/join': {
        const { accessToken, selectedProfile, serverId } = JSON.parse(body)
        if (accessToken !== token || String(selectedProfile).replaceAll('-', '') !== id) return res.writeHead(403).end()
        joining = serverId
        return res.writeHead(204).end()
      }
      case 'GET /session/minecraft/hasJoined':
        if (!joining || url.searchParams.get('username') !== name || url.searchParams.get('serverId') !== joining) return res.writeHead(204).end()
        joining = null
        return json(res, profile)
      case 'GET /session/minecraft/profile/<id>': return json(res, profile)
      case 'GET /player/attributes':
        return json(res, { privileges: { onlineChat: allowed, multiplayerServer: allowed, multiplayerRealms: allowed, telemetry: { enabled: false } }, profanityFilterPreferences: { profanityFilterOn: false } })
      case 'GET /privileges': return json(res, { privileges: { onlineChat: allowed, multiplayerServer: allowed, multiplayerRealms: allowed } })
      case 'GET /privacy/blocklist': return json(res, { blockedProfiles: [] })
      case 'POST /player/certificates': {
        if (!chatKey) return res.writeHead(404).end()
        const k = keys.certify(uuid)
        return json(res, {
          keyPair: { privateKey: pem(k.private, 'pkcs8', 'PRIVATE'), publicKey: pem(k.public, 'spki', 'PUBLIC') },
          publicKeySignature: k.signature.toString('base64'),
          publicKeySignatureV2: k.signatureV2.toString('base64'),
          expiresAt: k.expiresOn.toISOString(),
          refreshedAfter: new Date(k.expiresOn.getTime() - 600000).toISOString()
        })
      }
      case 'GET /publickeys':
      case 'GET /keys': return json(res, { profilePropertyKeys: [], playerCertificateKeys: [{ publicKey: keys.publicKey }] })
      // Calcite asks here where to find the rest.
      case 'GET /discovery':
        return json(res, {
          environment: 'test',
          discovery: {
            session: { endpoints: { verify: { uri: `${origin}/session/minecraft/hasJoined` } } },
            authentication: { endpoints: { getPublicKeys: { uri: `${origin}/keys`, validUris: [] } } },
            player: null
          }
        })
      default: return res.writeHead(404).end()
    }
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  origin = `http://127.0.0.1:${server.address().port}`
  return {
    asked,
    client: { origin, id, token },
    server: { args: [`-Dminecraft.api.discovery.host=${origin}/discovery`], properties: { 'online-mode': true } },
    close: () => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)) }
  }
}

/**
 * Whether the others see what the player writes. `enforced` is the server's `enforce-secure-profile`. Up to 1.19.2 the
 * answer is no while it is on, and the player and the server's log have to say so.
 */
export function onlineChat (version, enforced) {
  const signs = toProtocol(version) > UNSIGNED
  return async (t) => {
    const { client, server } = t
    // The server marks what nobody signed.
    const seen = (from, text) => server.lines.slice(from).find(l => l.endsWith(text))
    const write = async (text, shown, name) => {
      const from = server.lines.length
      await client.say(text)
      await t.sleep(2000)
      t.shot(name)
      const line = seen(from, shown)
      if (enforced && !signs) {
        expect(!line, `the server took it: ${line}`)
        expect(server.lines.slice(from).some(l => /Failed to update secure chat state|requires signable arguments/.test(l)), 'the server says nothing about it')
      } else {
        expect(line, 'nobody sees it')
        expect(line.includes('[Not Secure]') !== signs, `it is ${signs ? 'not ' : ''}signed: ${line}`)
      }
    }
    await t.check('write something', () => write('Hello everybody', `<${t.name}> Hello everybody`, 'after writing something'))
    await t.check('write a command with words in it', () => write('/me waves', `* ${t.name} waves`, 'after a command with words'))
    await t.check('write another command', async () => {
      await client.say('/help')
      await t.sleep(1500)
      t.shot('after another command')
    })
    await t.check('join again', () => t.leaveAndJoin())
    await t.check('the log says who can\'t chat, once and only where it happens', async (notes) => {
      notes.times = server.lines.filter(l => /can't chat on this server/.test(l)).length
      expect(notes.times === (enforced && !signs ? 1 : 0), `${notes.times} times`)
    })
  }
}
