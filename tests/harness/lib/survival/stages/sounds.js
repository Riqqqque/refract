// The sounds the server tells the client to play or stop. The client must hear the sound itself if it has it,
// by number or by name, else what is nearest, and nothing where nothing is near.
import { at } from '../context.js'
import { listen } from '../player.js'
import { load } from '../../../../../tools/registries/lists.mjs'

const SOURCES = ['master', 'music', 'record', 'weather', 'block', 'hostile', 'neutral', 'player', 'ambient', 'voice', 'ui']
/** The sources a client knows: `ui` came with 1.21.6. An older one disconnects on it. */
export const sourcesOf = protocol => protocol >= 771 ? SOURCES : SOURCES.slice(0, 10)

const plain = name => name.replace(/^minecraft:/, '')

/** `{ source, sound }` of a packet that stops sounds, or null. 1.9 to 1.12.2 use a plugin message; 1.8 has none. */
export function stopped (protocol, name, p) {
  if (name === 'stop_sound') {
    const source = p.source === undefined ? null : typeof p.source === 'string' ? p.source : sourcesOf(protocol)[p.source] ?? `unknown (${p.source})`
    return { source, sound: p.sound ? plain(p.sound) : null }
  }
  if (name !== 'custom_payload' || p.channel !== 'MC|StopSound') return null
  const [source, sound] = strings(p.data)
  return { source: source || null, sound: sound ? plain(sound) : null }
}

function strings (data) {
  const out = []
  for (let at = 0; at < data.length;) {
    const length = data[at]
    out.push(data.subarray(at + 1, at + 1 + length).toString())
    at += 1 + length
  }
  return out
}

/** What a client hears for a packet, by the names of `list`, its game's own; null for another packet. */
export function played (list, name, p, protocol) {
  if (name === 'named_sound_effect') return plain(p.soundName)
  if (name !== 'sound_effect' && name !== 'entity_sound_effect') return null
  const event = p.sound ?? p.soundId
  if (typeof event === 'number') {
    // In 1.19.3 and 1.19.4 it is one more than the sound's own number, which the library doesn't know of this packet.
    const number = name === 'entity_sound_effect' && [761, 762].includes(protocol) ? event - 1 : event
    return list[number] ?? `number ${number}`
  }
  return event.soundId !== undefined ? list[event.soundId] ?? `number ${event.soundId}` : plain(event.data.soundName)
}

// The first protocol a name holds from, the newest first; null is silence. 1.19.3 has the sounds of cherry wood and the
// sniffer among its files, and 1.20.4 the armadillo's and the vault's, all without a number.
const HEARD = {
  'block.note_block.harp': { 393: 'block.note_block.harp', 107: 'block.note.harp', 47: 'note.harp' },
  'block.cherry_wood_door.open': { 761: 'block.cherry_wood_door.open', 107: 'block.wooden_door.open', 47: 'random.door_open' },
  'entity.armadillo.eat': { 765: 'entity.armadillo.eat', 107: 'entity.generic.eat', 47: 'random.eat' },
  'block.vault.activate': { 765: 'block.vault.activate', 47: null },
  'entity.cow.hurt': { 107: 'entity.cow.hurt', 47: 'mob.cow.hurt' },
  'entity.sniffer.hurt': { 761: 'entity.sniffer.hurt', 210: 'entity.polar_bear.hurt', 107: 'entity.cow.hurt', 47: 'mob.cow.hurt' }
}

/** What a client of `protocol` is to hear for the newest version's `sound`. */
export function wanted (protocol, sound) {
  const from = Object.keys(HEARD[sound]).map(Number).filter(p => p <= protocol)
  return HEARD[sound][Math.max(...from)]
}

/**
 * A pressure plate under a cow. The server has it click as loud and as high as the game's own list of sounds says, and that is 0.3 and 0.6
 * since 1.19.3 and all of it before (`tools/textures/loudness.js`), so an older game has to be told.
 */
const PLATE = { 393: 'block.stone_pressure_plate.click_on', 107: 'block.stone_pressureplate.click_on', 47: 'random.click' }
const IN_ITS_LIST = 761

export default {
  name: 'sounds',
  timeoutMs: 45000,
  async run (ctx) {
    const { server, client, protocol, username } = ctx
    const list = load('sound').get(protocol)?.list ?? []
    const heard = []; const stops = []; const clicks = []
    const stop = listen(client, (name, p) => {
      const sound = played(list, name, p, protocol); if (sound) heard.push(sound)
      // The pitch is a byte up to 1.9.4, and 63 is 1 there.
      if (Object.values(PLATE).includes(sound)) clicks.push([p.volume, p.pitch / (protocol < 210 ? 63 : 1)].map(n => Math.round(n * 10) / 10).join(' and '))
      const s = stopped(protocol, name, p); if (s) stops.push(s)
    })
    const hears = async (what, sound, make) => {
      const want = wanted(protocol, sound)
      heard.length = 0
      await make()
      // Nobody can wait for silence. Half a second is ten times what a sound takes.
      if (want) await ctx.until(() => heard.includes(want), 3000)
      else await ctx.idle(500)
      if (want ? !heard.includes(want) : heard.length) ctx.problem(`${what} is heard as ${heard.join(', ') || 'nothing'}, not ${want ?? 'nothing'}`, ctx.packets(/sound/))
    }
    try {
      // By name, as a plugin plays them.
      for (const sound of ['block.note_block.harp', 'block.cherry_wood_door.open', 'entity.armadillo.eat', 'block.vault.activate']) {
        await hears(`${sound}, played by name,`, sound, () => server.ask(`playsound minecraft:${sound} block ${username}`))
      }
      // By number, as the game plays them.
      const { x, y, z } = client.position()
      for (const mob of ['cow', 'sniffer']) {
        await server.order(`summon ${mob} ${x} ${y} ${z + 3} {NoAI:1b,Tags:["heard"]}`)
        await hears(`a ${mob} that is hurt`, `entity.${mob}.hurt`, () => server.ask(`damage @e[tag=heard,limit=1] 1 minecraft:generic`))
        await server.ask('kill @e[tag=heard]')
      }
      const plate = at(3, 0, 3)
      await ctx.put(plate, 'stone_pressure_plate')
      clicks.length = 0
      await server.ask(`summon cow ${plate.x + 0.5} ${plate.y} ${plate.z + 0.5} {NoAI:1b,Tags:["heard"]}`)
      await ctx.until(() => clicks.length, 3000)
      const loud = protocol >= IN_ITS_LIST ? '1 and 1' : '0.3 and 0.6'
      if (clicks[0] !== loud) ctx.problem(`a pressure plate has ${clicks[0] ?? 'none'} of its loudness and pitch, not ${loud}`, ctx.packets(/sound/))
      await server.ask('kill @e[tag=heard]')
      for (const [source, sound] of [['record', 'block.note_block.harp'], ['ui', 'entity.cow.hurt']]) {
        stops.length = 0
        await server.ask(`stopsound ${username} ${source} minecraft:${sound}`)
        if (protocol === 47) continue
        await ctx.until(() => stops.length, 3000)
        const want = { source: sourcesOf(protocol).includes(source) ? source : 'master', sound: wanted(protocol, sound) }
        const got = stops[0]
        if (got?.source !== want.source || got.sound !== want.sound) ctx.problem(`stopping ${sound} of ${source} reaches the client as ${JSON.stringify(got ?? null)}, not ${JSON.stringify(want)}`)
      }
      return { summary: `${Object.keys(HEARD).length} sounds as they are to be` }
    } finally {
      stop()
      await server.ask('kill @e[tag=heard]')
    }
  }
}
