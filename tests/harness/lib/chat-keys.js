// A player's chat key, certified by a service key of our own as Mojang certifies that of an account. The server gets
// the service's public half from the local discovery document. Every key is made for one run and never written down.
import { generateKeyPairSync, sign } from 'node:crypto'

/** `publicKey` for the discovery document, and `certify(uuid)` for a player's keys as minecraft-protocol takes them. */
export function chatKeyService () {
  const service = generateKeyPairSync('rsa', { modulusLength: 4096 })
  return {
    publicKey: service.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    certify (uuid) {
      const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
      const expiresOn = new Date(Date.now() + 3600000)
      const der = publicKey.export({ type: 'spki', format: 'der' })
      const expires = Buffer.alloc(8)
      expires.writeBigInt64BE(BigInt(expiresOn.getTime()))
      // 1.19 has the time and the key as text, and newer games the player, the time and the key.
      const text = `${expiresOn.getTime()}-----BEGIN RSA PUBLIC KEY-----\n${der.toString('base64').replace(/.{1,76}/g, '$&\n')}-----END RSA PUBLIC KEY-----\n`
      return {
        public: publicKey,
        private: privateKey,
        expiresOn,
        signature: sign('sha1', Buffer.from(text), service.privateKey),
        signatureV2: sign('sha1', Buffer.concat([Buffer.from(uuid.replaceAll('-', ''), 'hex'), expires, der]), service.privateKey)
      }
    }
  }
}
