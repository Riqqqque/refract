// Sends each version a text with everything 26.4.1 can put in one, in every place a text can stand, and reads what
// arrives as strictly as that version's own game (`strict-text.js`).
import { loadVersion } from './versions.js'
import { parsePacket, serializePacket } from './protocol.js'
import { TO_CLIENT, runBoth, runWhole } from './semantic-prelude.js'
import { textFaults } from './strict-text.js'
import { bytes, tag } from './text-cases.js'
import { BEFORE, EVERYTHING, NEWEST, SENT, places } from './text-places.js'
import { framePacket, readVarInt, splitFrames } from './framing.js'
import { translate } from './sweep.js'

const pack = (state, name, fields) => ({ way: TO_CLIENT, payload: serializePacket(loadVersion(NEWEST), state, 'toClient', name, fields) })

/** Places older games have nothing for, and the first that does. */
const SINCE = {
  'a dialog of a data pack': 771, 'a dialog': 771, 'a dialog while configuring': 771, 'the name of an enchantment': 767, 'a test block': 770,
  'a server link': 767, 'a server link while configuring': 767, 'a boss bar': 107, 'a boss bar\'s new name': 107, 'the message of the day': 759,
  'a suggestion\'s tooltip': 393, 'a named chest\'s data': 393, 'an advancement': 335, 'an advancement\'s icon': 335
}

/** `[where: what is wrong]` for the client of `protocol`. */
export async function sweepPlaces (xlate, protocol) {
  const version = loadVersion(protocol)
  const out = []
  const all = places(EVERYTHING)
  const read = (state, packets, results) => {
    const arrived = new Map()
    packets.forEach(([where], i) => {
      out.push(...results[i].problems.map(p => `${where}: ${p.message}`))
      const mine = results[i].out.filter(o => o.way === TO_CLIENT)
      for (const { payload } of mine) {
        const r = parsePacket(version, state, 'toClient', payload)
        arrived.set(r.name, (arrived.get(r.name) ?? 0) + 1)
        if (!r.consumed) out.push(`${where}: ${r.name}: ${r.error}`)
        else out.push(...textFaults(protocol, state, r.name, r.data).map(f => `${where}: ${r.name}.${f}`))
      }
      results[i].arrived = mine.length > 0
    })
    // The large ones may wait, and go out with one that was sent after them.
    packets.forEach(([where, , name], i) => {
      if (!results[i].arrived && !(protocol < SINCE[where]) && !arrived.has(name)) out.push(`${where}: nothing arrived`)
    })
  }
  if (protocol >= 764) {
    const early = all.filter(([, state]) => state === 'configuration')
    read('configuration', early, await runBoth(xlate, NEWEST, protocol, 'configuration', early.map(([, s, n, d]) => pack(s, n, d))))
  }
  const late = all.filter(([, state]) => state === 'play')
  read('play', late, (await runWhole(xlate, protocol, [...BEFORE.map(b => pack(...b)), ...late.map(([, s, n, d]) => pack(s, n, d))])).slice(BEFORE.length))
  return out
}

/** Each text alone, as a chat message: what is wrong with them, and from 1.20.3 on the bytes of the texts that arrive. */
export function sweepTexts (xlate, protocol) {
  const version = loadVersion(protocol)
  const chat = pack('play', 'system_chat', { content: tag('a'), isActionBar: false }).payload
  const { value: id, size } = readVarInt(chat)
  const messages = SENT.map(([, text]) => framePacket(id, Buffer.concat([bytes(text), Buffer.from([0])])))
  const frames = splitFrames(translate(xlate, protocol, Buffer.concat(messages)))
  const out = frames.length === SENT.length ? [] : [`${frames.length} of ${SENT.length} messages arrived`]
  const texts = frames.map(({ payload }, i) => {
    const r = parsePacket(version, 'play', 'toClient', payload)
    if (!r.consumed) out.push(`${SENT[i][0]}: ${r.error}`)
    else out.push(...textFaults(protocol, 'play', r.name, r.data).map(f => `${SENT[i][0]}: ${f}`))
    return payload.subarray(size, payload.length - 1)
  })
  return { faults: out, texts: protocol >= 765 ? texts : [] }
}
