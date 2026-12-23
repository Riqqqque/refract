// node tools/texts/session.mjs <file> : writes everything a server of the newest version sends a client that knows none of its data
// packs, up to the first moment in the world, one packet a line: `c` or `p` for the state, a space, and its bytes in hexadecimal.
// The values of its registries are Mojang's, so the file stays outside the repository. Needs Calcite, as tests/harness/bin/capture.js does.
import fs from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { startCalcite } from '../../tests/harness/lib/backend.js'
import { WORLDS } from '../../tests/harness/lib/data-pack.js'
import { portsFor } from '../../tests/harness/lib/ports.js'
import { ModernClient } from '../../tests/harness/lib/modern-wire.js'
import { serializePacket } from '../../tests/harness/lib/protocol.js'
import { loadVersion } from '../../tests/harness/lib/versions.js'

/** What the test plugin `shown` shows a player, in an order that leaves some of it there as the rest comes. */
const SHOWN = ['holograms', 'people', 'displays', 'sidebar', 'scores', 'team', 'players', 'bars', 'blocks', 'border', 'question', 'less', 'camera', 'nothing']

/** What of our own data packs a player can hold, and hear and see beside them. */
const OWN = [
  'item replace entity Refract hotbar.0 with diamond_sword[enchantments={"my:lumber":3,"minecraft:sharpness":1}]',
  'item replace entity Refract hotbar.1 with mace[enchantments={"my:quiet":1}]',
  'item replace entity Refract hotbar.2 with enchanted_book[stored_enchantments={"my:light":200}]',
  'item replace entity Refract hotbar.3 with music_disc_13[jukebox_playable="my:harvest"]',
  'item replace entity Refract hotbar.4 with painting[painting/variant="my:sunset"]',
  'item replace entity Refract hotbar.5 with goat_horn[instrument="my:bell"]',
  'item replace entity Refract hotbar.6 with shield[banner_patterns=[{pattern:"my:wheat",color:"red"},{pattern:"minecraft:creeper",color:"blue"}]]',
  'item replace entity Refract armor.chest with iron_chestplate[trim={material:"my:jade",pattern:"my:leaf"}]',
  'execute at Refract run summon painting ~ ~ ~3 {variant:"my:sunset",facing:2b}',
  'execute at Refract run summon wolf ~2 ~ ~ {variant:"my:red",NoAI:1b}',
  'execute at Refract run summon cat ~3 ~ ~ {variant:"my:red",NoAI:1b}',
  'execute at Refract run summon cow ~4 ~ ~ {variant:"my:red",sound_variant:"my:low",NoAI:1b}',
  'execute at Refract run summon pig ~5 ~ ~ {variant:"my:red",NoAI:1b}',
  'execute at Refract run summon chicken ~6 ~ ~ {variant:"my:red",NoAI:1b}',
  'execute at Refract run summon frog ~7 ~ ~ {variant:"my:red",NoAI:1b}',
  'damage Refract 1 my:thorn',
  'dialog show Refract my:welcome',
  'advancement grant Refract everything',
  'recipe give Refract my:club'
]
/** The same for the pack with newer names in every place. */
const NEWER = [
  'item replace entity Refract hotbar.0 with diamond_sword[enchantments={"new:spread":3,"new:single":1,"new:far_sight":1,"new:loud":1,"new:busy":2}]',
  'item replace entity Refract hotbar.1 with music_disc_13[jukebox_playable="new:storm"]',
  'item replace entity Refract hotbar.2 with painting[painting/variant="new:storm"]',
  'item replace entity Refract hotbar.3 with goat_horn[instrument="new:howl"]',
  'item replace entity Refract armor.chest with iron_chestplate[trim={material:"new:ice",pattern:"new:ice"}]',
  'execute at Refract run summon wolf ~2 ~ ~ {sound_variant:"new:cold",NoAI:1b}',
  'execute at Refract run summon chicken ~3 ~ ~ {sound_variant:"new:cold",NoAI:1b}',
  'execute at Refract run summon painting ~ ~ ~3 {variant:"new:storm",facing:2b}',
  'dialog show Refract new:items'
]

/**
 * Those lines. With `shown`, that plugin as a .calcite file, the player is then shown everything it has. With `dataPacks`, our own data
 * packs of those names (lib/data-pack.js), the player gets what `mine` and `newer` add and is sent through the worlds of `mine`.
 */
export async function recordSession ({ shown, dataPacks } = {}) {
  const { backend: port } = portsFor(`texts-session-${process.pid}`)
  const server = await startCalcite({ port, beside: shown ? [shown] : [], dataPacks })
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
    if (dataPacks?.includes('newer')) {
      for (const command of NEWER) server.command(command)
      await sleep(1500)
    }
    if (dataPacks?.includes('mine')) {
      for (const command of OWN) server.command(command)
      await sleep(1500)
      for (const [name, { feet }] of [...Object.entries(WORLDS), ['minecraft:overworld', { feet: 0 }]]) {
        seen = 0
        server.command(`execute in ${name} run tp Refract 8.5 ${feet} 8.5`)
        for (let waited = 0; seen < 20 && waited < 10000; waited += 100) await sleep(100)
        await sleep(1200)
        if (seen < 20) throw client.failure ?? new Error(`the player isn't in ${name}: ${seen} packets`)
      }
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
