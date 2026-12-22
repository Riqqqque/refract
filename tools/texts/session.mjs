// node tools/texts/session.mjs <file> : writes everything a server of the newest version sends a client that knows none of its data
// packs, up to the first moment in the world, one packet a line: `c` or `p` for the state, a space, and its bytes in hexadecimal.
// The values of its registries are Mojang's, so the file stays outside the repository. Needs Calcite, as tests/harness/bin/capture.js does.
import fs from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { startCalcite } from '../../tests/harness/lib/backend.js'
import { portsFor } from '../../tests/harness/lib/ports.js'
import { ModernClient } from '../../tests/harness/lib/modern-wire.js'
import { serializePacket } from '../../tests/harness/lib/protocol.js'
import { loadVersion } from '../../tests/harness/lib/versions.js'

/** What the test plugin `shown` shows a player, in an order that leaves some of it there as the rest comes. */
const SHOWN = ['holograms', 'people', 'displays', 'sidebar', 'scores', 'team', 'players', 'bars', 'blocks', 'border', 'question', 'less', 'camera', 'nothing']

/** Those lines. With `shown`, that plugin as a .calcite file, the player is then shown everything it has. */
export async function recordSession ({ shown } = {}) {
  const { backend: port } = portsFor('texts-session')
  const server = await startCalcite({ port, beside: shown ? [shown] : [] })
  const version = loadVersion(779, { prefer: 'supplement' })
  const lines = []
  let seen = 0
  try {
    const client = new ModernClient(version, { client: {}, server: { host: '127.0.0.1', port }, username: 'Refract', parseErrors: [], handlerErrors: [] }, null, (name, data) => {
      // The client is a state ahead when it tells of the packet that moves it on.
      const state = name === 'finish_configuration' ? 'configuration' : client.state
      if (name === 'success') return
      if (name !== 'update_time' && name !== 'keep_alive') seen++
      if (state === 'configuration' || state === 'play') lines.push(`${state[0]} ${serializePacket(version, state, 'toClient', name, data).toString('hex')}`)
    })
    client.connect()
    await sleep(4000)
    for (const what of shown ? SHOWN : []) {
      seen = 0
      client.send('chat_command', { command: `see ${what}` })
      await sleep(400)
      if (!seen) throw new Error(`the test plugin has nothing to see for ${what}`)
    }
    if (client.failure) throw client.failure
    client.leaving = true
    client.socket.end()
  } finally {
    await server.stop()
  }
  return lines
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2]
  if (!file) { console.error('usage: node tools/texts/session.mjs <file>'); process.exit(2) }
  const lines = await recordSession()
  fs.writeFileSync(file, lines.join('\n') + '\n')
  console.log(lines.length, 'packets')
}
