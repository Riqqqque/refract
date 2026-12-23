import assert from 'node:assert/strict'
import { createPublicKey, createVerify } from 'node:crypto'
import test from 'node:test'
import { startAccount, takesAccount, takesChatKey } from '../lib/real-client/account.js'
import { portsFor } from '../lib/ports.js'

test('our login service knows one player, lets them in once for each join and certifies their chat key', async () => {
  const account = await startAccount(portsFor('account-test').backend, 'Somebody')
  const { origin, id, token } = account.client
  try {
    const post = (path, body) => fetch(origin + path, { method: 'POST', body: JSON.stringify(body) })
    const joined = (name, serverId) => fetch(`${origin}/session/minecraft/hasJoined?username=${name}&serverId=${serverId}`)
    assert.equal((await joined('Somebody', 'abc')).status, 204)
    assert.equal((await post('/session/minecraft/join', { accessToken: 'another', selectedProfile: id, serverId: 'abc' })).status, 403)
    assert.equal((await post('/session/minecraft/join', { accessToken: token, selectedProfile: id, serverId: 'abc' })).status, 204)
    assert.equal((await joined('Else', 'abc')).status, 204)
    assert.deepEqual(await (await joined('Somebody', 'abc')).json(), { id, name: 'Somebody', properties: [] })
    assert.equal((await joined('Somebody', 'abc')).status, 204)

    const { keyPair, publicKeySignatureV2, expiresAt } = await (await post('/player/certificates', {})).json()
    const der = (text) => Buffer.from(text.replace(/-----[^-]+-----/g, ''), 'base64')
    const key = der(keyPair.publicKey)
    assert.equal(createPublicKey({ key, format: 'der', type: 'spki' }).asymmetricKeyType, 'rsa')
    const { playerCertificateKeys: [service] } = await (await fetch(origin + '/keys')).json()
    const expires = Buffer.alloc(8)
    expires.writeBigInt64BE(BigInt(Date.parse(expiresAt)))
    const signed = createVerify('sha1').update(Buffer.concat([Buffer.from(id, 'hex'), expires, key]))
    assert.ok(signed.verify({ key: Buffer.from(service.publicKey, 'base64'), format: 'der', type: 'spki' }, publicKeySignatureV2, 'base64'))
    assert.ok(account.asked.every(a => !a.includes(id) && !a.includes(token)))
  } finally { await account.close() }
})

test('only games that can be told of a service of ours are played with one', () => {
  assert.deepEqual(['1.8.9', '1.15.2', '1.16.5', '1.19.2', '1.21.11', '26.3'].map(takesAccount), [false, false, true, true, true, false])
  const keyed = ['1.18.2', '1.19', '1.19.2', '1.19.3', '1.19.4', '1.20.1']
  assert.deepEqual(keyed.map(v => takesChatKey(v)), [true, true, true, false, false, true])
  assert.deepEqual(keyed.map(v => takesChatKey(v, { behindVelocity: true })), [true, false, false, false, false, true])
})
