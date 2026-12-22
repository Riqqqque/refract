// Send a count for everything 26.4.1 counts through the whole chain to every client, each count another
// number, and see that the client reads each under the name of the same thing and none twice. A client
// keeps the last count it gets for a thing, so the count of a stand-in would hide the thing's own.
import { frame, splitFrames } from '../lib/framing.js'
import { parsePacket, serializePacket } from '../lib/protocol.js'
import { before } from '../lib/semantic-sweep.js'
import { registry } from '../lib/semantics.js'
import { translate } from '../lib/sweep.js'
import { loadVersion, PROTOCOLS, toProtocol } from '../lib/versions.js'

const [xlate, ...clients] = process.argv.slice(2)
if (!xlate) throw new Error('usage: statistics.js path/to/xlate [clients ...]')
const NEWEST = Math.max(...PROTOCOLS)
const KINDS = [...registry('stat_type', NEWEST).values()]
// The registry each kind of statistic counts in.
const COUNTED = { mined: 'block', killed: 'entity_type', killed_by: 'entity_type', custom: 'custom_stat' }
const registryOf = kind => COUNTED[kind] ?? 'item'
// Renamed without a line in the tables' own list, which has no custom statistics: 1.17's name and 1.16.5's.
const CUSTOM = { play_time: 'play_one_minute' }
// No list has 1.13's custom statistics. They are 1.14's up to `open_shulker_box`.
const namesOf = (counted, protocol) => {
  const all = registry(counted, protocol)
  return all ? [...all.values()] : [...registry(counted, 477).values()].slice(0, 58)
}
// 1.13.2's kinds of mob are in the order of 1.14's without a number for these. Nothing is killed by them.
const UNCOUNTED = ['firework_rocket']

const entries = []
const sent = []
KINDS.forEach((kind, categoryId) => {
  for (const [statisticId, name] of registry(registryOf(kind), NEWEST)) {
    sent.push({ kind, name })
    entries.push({ categoryId, statisticId, value: sent.length })
  }
})
const input = frame(serializePacket(loadVersion(NEWEST), 'play', 'toClient', 'statistics', { entries }))

// What `protocol` calls a thing the newest version calls `name`, or null if it lacks it.
function nameIn (protocol, kind, name) {
  const counted = registryOf(kind)
  for (const lo of PROTOCOLS.filter(p => p >= protocol && p < NEWEST).sort((a, b) => b - a)) {
    const has = namesOf(counted, lo)
    name = has.includes(name) ? name : counted === 'custom_stat' ? CUSTOM[name] : before(counted, lo, name)
    if (!has.includes(name)) return null
  }
  return name
}

for (const protocol of clients.length ? clients.map(toProtocol) : PROTOCOLS) {
  const version = loadVersion(protocol)
  const errors = []
  const got = splitFrames(translate(xlate, protocol, input)).flatMap(({ payload }) => {
    const r = parsePacket(version, 'play', 'toClient', payload)
    if (!r.consumed || r.name !== 'statistics') throw new Error(protocol + ': ' + (r.error || 'not a statistics packet'))
    return r.data.entries
  })
  const told = new Map()
  for (const entry of got) {
    const kind = KINDS[entry.categoryId]
    const name = protocol < 393 ? entry.name : `${kind} ${namesOf(registryOf(kind), protocol)[entry.statisticId]}`
    if (told.has(name)) errors.push(`${name} is counted twice`)
    told.set(name, entry.value)
  }
  // Before 1.13 several things share a name and their counts are one sum (`steps.s340_393.entry_test`).
  if (protocol >= 393) {
    sent.forEach(({ kind, name }, i) => {
      const here = nameIn(protocol, kind, name)
      if (here === null || (protocol <= 404 && kind.startsWith('killed') && UNCOUNTED.includes(here))) return
      const count = told.get(`${kind} ${here}`)
      if (count !== i + 1) errors.push(`${kind} ${here} is ${count === undefined ? 'missing' : `the count of ${sent[count - 1].kind} ${sent[count - 1].name}`}`)
      told.delete(`${kind} ${here}`)
    })
    for (const name of told.keys()) errors.push(`${name} is told, and the server has no such count`)
  }
  if (errors.length) {
    console.error(protocol, errors.length, JSON.stringify(errors.slice(0, 8)))
    process.exitCode = 1
  } else console.log(protocol, got.length, 'PASS')
}
