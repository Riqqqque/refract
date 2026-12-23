#!/usr/bin/env node
// Every value a server of the newest version can send in play, read by the older games' own code. See "What the games themselves
// read" in docs/dev/TESTING.md.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { defaultCalcite } from '../lib/backend.js'
import { cli, shareOf } from '../lib/cli.js'
import { givenTwice } from '../lib/entity-ids.js'
import { heldTo } from '../lib/strict-state.js'
import { creativeStacks, sentBack } from '../lib/creative-stacks.js'
import { everyValue, isSent } from '../lib/every-value.js'
import { readVarInt } from '../lib/framing.js'
import { channelPackets, clickPackets } from '../lib/channels.js'
import { ownTemp } from '../lib/own-temp.js'
import { repoRoot } from '../lib/paths.js'
import { packetTable, serializePacket } from '../lib/protocol.js'
import { fetchGame } from '../lib/real-client/mojang.js'
import { writeWhole } from '../lib/shared.js'
import { runBoth, TO_CLIENT, TO_SERVER } from '../lib/semantic-prelude.js'
import { everyText } from '../lib/text-places.js'
import { loadVersion, toProtocol } from '../lib/versions.js'

const tool = name => import(pathToFileURL(path.join(repoRoot(), 'tools', 'texts', name)))
const { games, VERSIONS } = await tool('games.mjs')

const NEWEST = 779
/** The first version that is configured before it is in the world. */
const CONFIGURES = 764
/** How `ReadPackets.java` is told where a packet to the server belongs. */
const letter = state => state === 'configuration' ? 'k' : 'u'
const USAGE = `usage: node bin/every-value.js <xlate> [<version> ...] [options]

Makes a packet for every value a server of 26.4.1 can send, sends them through Refract, and has the code of each older game read
what comes out: 1.8 to 26.4, or the versions named. Fails if a game refuses one, or Refract can't translate it.

  --games <folder>   where the games are, or are put when they aren't: jars/ and libraries/. They come from Mojang and may not go
                     in the repository, a cache or an artifact. Without it they are fetched into a folder that is deleted again.
                     A game that said something of the same packets before isn't asked again, and the same Calcite isn't
                     started again for a session: answers/ and sessions/
  --again            do both all the same
  --session <file>   what a server sends as a player joins (tools/texts/session.mjs). Without it Calcite is started for it
  --shown <file>     the test plugin of that name as a .calcite file: the player who joins is shown everything it has
  --packs <names>    our own data packs of those names, with commas (tests/harness/lib/data-pack.js), on the server that is joined
  --packet <regex>   only these packets
  --jobs <n>         games at a time (default 4, each takes one processor and half a GB)
  --part <i>/<n>     every n-th of the games, from the i-th on
  --own              instead, whether each game reads what is made from the schema the bots have of its version: what it can't
                     read at all, the schema has wrong
  --up               the other way: what each of these games can send a server, which 26.4.1's own code reads after Refract
  --out <file>       everything that was refused, as JSON`

const { values, positionals: [xlate, ...wanted] } = cli(USAGE, {
  games: { type: 'string' }, session: { type: 'string' }, shown: { type: 'string' }, packs: { type: 'string' }, packet: { type: 'string' }, jobs: { type: 'string', default: '4' }, again: { type: 'boolean' }, up: { type: 'boolean' }, part: { type: 'string', default: '1/1' }, own: { type: 'boolean' }, out: { type: 'string' }
}, { allowPositionals: true })
if (!xlate) { console.error(USAGE); process.exit(2) }
ownTemp()

const protocols = shareOf(wanted.length ? wanted.map(toProtocol) : Object.keys(VERSIONS).map(Number).filter(p => values.own || p < NEWEST).reverse(), values.part)
for (const p of protocols) if (!VERSIONS[p]) throw new Error(`there are no names for the code of protocol ${p}`)
const only = values.packet ? new RegExp(values.packet) : null
const hex = c => c.payload.toString('hex')
const at = c => `${c.packet} ${c.at}`
/** The same, and which of the forms a value there can have. */
const form = c => /[?#@]$|^metadata\[\]\.type$/.test(c.at) || (typeof c.pick === 'string' && isNaN(c.pick)) ? `${at(c)} ${plainly(c.pick)}` : at(c)
const plainly = pick => typeof pick === 'object' ? JSON.stringify(pick) : String(pick)

/** Runs `fn` on each of `list`, `jobs` at a time. */
async function each (list, fn) {
  const todo = [...list]
  await Promise.all(Array.from({ length: Number(values.jobs) }, async () => { while (todo.length) await fn(todo.shift()) }))
}

/**
 * The packets of a session, as `ReadPackets.java` takes them, and as a client of `protocol` answers them. It says `greeting` as the
 * server configures it.
 */
function joining (session, protocol, greeting = []) {
  const last = session.findLastIndex(l => l[0] === 'c')
  return session.flatMap((line, i) => {
    const packet = { way: TO_CLIENT, payload: Buffer.from(line.slice(2), 'hex') }
    if (i !== last || protocol < 764) return [packet]
    return [...greeting, packet, { way: TO_SERVER, payload: serializePacket(loadVersion(protocol), 'configuration', 'toServer', 'finish_configuration', {}) }]
  })
}

/** What Refract makes of `packets` for a client of `protocol`: the lines for its game, which packet each came from, and the faults. */
async function translated (session, protocol, cases) {
  const join = joining(session, protocol)
  const results = await runBoth(xlate, NEWEST, protocol, 'join', [...join, ...cases.map(c => ({ way: TO_CLIENT, payload: c.payload }))])
  const lines = []
  const from = []
  const faults = []
  const twice = givenTwice(loadVersion(protocol))
  const held = heldTo(loadVersion(protocol))
  let state = protocol >= 764 ? 'c' : 'p'
  results.forEach((r, i) => {
    const own = cases[i - join.length] ?? null
    for (const p of r.problems) faults.push([own, `Refract: ${p.kind} ${p.message}`])
    for (const o of r.out) {
      if (o.way !== TO_CLIENT) continue
      lines.push(`${state} ${o.payload.toString('hex')}`)
      from.push(own)
      // The cases give their entities any number.
      const id = state === 'p' && !own ? twice(o.payload) : null
      if (id !== null) faults.push([own, `two entities get the ID ${id}`])
      if (state === 'p' && !own) for (const said of held(o.payload)) faults.push([own, `once it is read: ${said}`])
    }
    if (join[i]?.way === TO_SERVER) state = 'p'
  })
  return { lines, from, faults }
}

/** Each place there is a fault at, with the values there and what was said of the first. */
function byPlace (faults) {
  const places = new Map()
  for (const [c, said] of faults) {
    const place = c ? at(c) : 'the join itself'
    if (!places.has(place)) places.set(place, { place, picks: [], why: said.slice(0, 400) })
    if (c) places.get(place).picks.push(plainly(c.pick))
  }
  return [...places.values()]
}

/** The cases the newest game reads as they are. A number it takes for another one no server sends. */
async function readable (all, session) {
  // To look at the join alone.
  if (!all.length) return { good: [], none: [] }
  const start = session.filter(l => l[0] === 'c')
  const answers = (await ask(VERSIONS[NEWEST], 'ReadPackets.java', [...start, ...all.map(c => `p ${hex(c)}`)], 'again')).slice(start.length)
  const made = new Map(all.map(c => [hex(c), c]))
  const good = all.filter((c, i) => {
    if (!answers[i].startsWith('ok')) return false
    const taken = made.get(answers[i].slice(3))
    // To take away what an item doesn't have says nothing there, and everything to a game that lacks that component.
    return !taken || taken === c || hex(taken) === hex(c) || taken.packet !== c.packet || /removeComponents/.test(c.at)
  })
  const places = new Set(good.map(form))
  const none = [...new Set(all.map(form))].filter(p => !places.has(p))
  return { good, none, why: p => answers[all.findIndex(c => form(c) === p)] }
}

/** What a server sends as a player joins. No two are the same, so in a folder that stays it stays too, or no game would get the same again. */
async function joinOf (sessions) {
  const { recordSession } = await tool('session.mjs')
  const calcite = defaultCalcite()
  const shows = { shown: values.shown, dataPacks: values.packs?.split(',') }
  if (!sessions || !calcite) return recordSession(shows)
  const sum = crypto.createHash('sha256').update(JSON.stringify([loadVersion(NEWEST, { prefer: 'supplement' }).protocolJson, shows.dataPacks]))
  for (const f of [calcite, ...['tools/texts/session.mjs', 'tests/harness/lib/backend.js', 'tests/harness/lib/data-pack.js'].map(f => path.join(repoRoot(), f)), ...values.shown ? [values.shown] : []]) sum.update(fs.readFileSync(f))
  const file = path.join(sessions, `${sum.digest('hex')}.txt`)
  if (!fs.existsSync(file)) writeWhole(file, (await recordSession(shows)).join('\n') + '\n')
  return fs.readFileSync(file, 'utf8').trim().split('\n')
}

const folder = values.games ?? fs.mkdtempSync(path.join(os.tmpdir(), 'games-'))
const [jars, libraries] = ['jars', 'libraries'].map(n => path.join(folder, n))
/** A folder in that one for what the next run can use, unless nothing stays or nothing is to be used. */
const kept = name => values.games && !values.again ? path.join(folder, name) : undefined
let ask
const report = {}
try {
  const began = Date.now()
  const passed = () => `${Math.round((Date.now() - began) / 1000)} s`
  for (const p of new Set([NEWEST, ...protocols])) await fetchGame(VERSIONS[p], jars, libraries)
  ask = games(jars, libraries, { answers: kept('answers') }).ask
  const session = values.session ? fs.readFileSync(values.session, 'utf8').trim().split('\n') : await joinOf(kept('sessions'))
  console.log(`the games and a session after ${passed()}`)

  if (values.own) {
    await each(protocols, async p => {
      const { cases } = everyValue(loadVersion(p, { prefer: p === NEWEST ? 'supplement' : undefined }), { only })
      const start = p === NEWEST ? { lines: session } : await translated(session, p, [])
      const answers = (await ask(VERSIONS[p], 'ReadPackets.java', [...start.lines, ...cases.map(c => `p ${hex(c)}`)])).slice(start.lines.length)
      const read = new Set(cases.filter((_, i) => answers[i] === 'ok').map(form))
      report[p] = [...new Map(cases.flatMap((c, i) => read.has(form(c)) ? [] : [[form(c), answers[i]]]))].map(([place, why]) => ({ place, why }))
      console.log(`${VERSIONS[p]}: ${cases.length} packets, ${report[p].length} places it can't read at all`)
    })
  } else if (values.up) {
    await each(protocols, async p => {
      const version = loadVersion(p)
      const states = p >= CONFIGURES ? ['configuration', 'play'] : ['play']
      const made = states.map(state => everyValue(version, { only, direction: 'toServer', state }))
      const [single, unmade] = ['cases', 'unmade'].map(what => made.flatMap(m => m[what]))
      const stacks = !only || only.test('set_creative_slot') ? [...sentBack(version, everyValue(version, { only: /^set_slot$/ }).cases), ...creativeStacks(version)] : []
      for (const c of new Map(stacks.filter(c => c.failed).map(c => [c.at, c])).values()) console.log(`${VERSIONS[p]}, not made: ${c.packet} ${c.at}: ${c.failed}`)
      const clicks = !only || only.test('custom_click_action') ? clickPackets(version) : []
      const channels = !only || only.test('custom_payload') ? channelPackets(version) : []
      const cases = [...single, ...channels, ...clicks, ...stacks.filter(c => !c.failed)].filter(isSent)
      for (const u of unmade) console.log(`${VERSIONS[p]}, not made: ${u.packet} ${u.where}: ${u.why}`)
      // What the game's own server can't read, no player of it sends.
      const start = await translated(session, p, [])
      const own = (await ask(VERSIONS[p], 'ReadPackets.java', [...start.lines, ...cases.map(c => `${letter(c.state)} ${hex(c)}`)])).slice(start.lines.length)
      const good = cases.filter((_, i) => own[i] === 'ok')
      const places = new Set(good.map(form))
      for (const [place, why] of new Map(cases.map((c, i) => [form(c), own[i]]))) if (!places.has(place)) console.log(`${VERSIONS[p]}, none of it read by itself: ${place}: ${why.slice(0, 160)}`)
      const [early, late] = [true, false].map(first => good.filter(c => (c.state === 'configuration') === first).map(c => ({ way: TO_SERVER, payload: c.payload, case: c })))
      const all = [...joining(session, p, early), ...late]
      const results = await runBoth(xlate, NEWEST, p, 'join', all)
      const faults = []
      const lines = []
      const from = []
      results.forEach((r, i) => {
        const own = all[i].case
        if (!own) return
        for (const f of r.problems) faults.push([own, `Refract: ${f.kind} ${f.message}`])
        for (const o of r.out) if (o.way === TO_SERVER) { lines.push(`${letter(own.state)} ${o.payload.toString('hex')}`); from.push(own) }
      })
      const answers = (await ask(VERSIONS[NEWEST], 'ReadPackets.java', [...session, ...lines])).slice(session.length)
      const names = Object.fromEntries(['configuration', 'play'].map(state => [state, packetTable(loadVersion(NEWEST, { prefer: 'supplement' }), state, 'toServer').byId]))
      answers.forEach((a, i) => { if (a !== 'ok') faults.push([from[i], `${names[from[i].state].get(readVarInt(Buffer.from(lines[i].slice(2, 14), 'hex')).value)} ${a}`]) })
      report[p] = byPlace(faults)
      console.log(`${VERSIONS[p]}: ${good.length} of ${cases.length} packets are its own, ${lines.length} come out, ${faults.length ? `${faults.length} REFUSED` : 'all read'}, after ${passed()}`)
    })
  } else {
    const { cases, unmade } = everyValue(loadVersion(NEWEST, { prefer: 'supplement' }), { only })
    const all = [...cases, ...everyText(loadVersion(NEWEST)).filter(c => !only || only.test(c.packet))]
    for (const u of unmade) console.log(`not made: ${u.packet} ${u.where}: ${u.why}`)
    const { good, none, why } = await readable(all, session)
    console.log(`${good.length} of ${all.length} packets are read by ${VERSIONS[NEWEST]} itself, after ${passed()}`)
    for (const place of none) if (!why(place).startsWith('ok')) console.log(`none of it read by ${VERSIONS[NEWEST]}: ${place}: ${why(place).slice(0, 160)}`)
    await each(protocols, async p => {
      const { lines, from, faults } = await translated(session, p, good)
      const answers = await ask(VERSIONS[p], 'ReadPackets.java', lines)
      const names = packetTable(loadVersion(p), 'play', 'toClient').byId
      answers.forEach((a, i) => { if (a !== 'ok') faults.push([from[i], `${names.get(readVarInt(Buffer.from(lines[i].slice(2, 14), 'hex')).value)} ${a}`]) })
      report[p] = byPlace(faults)
      console.log(`${VERSIONS[p]}: ${lines.length} packets, ${faults.length ? `${faults.length} REFUSED` : 'all read'}${answers.before ? ' the last time it got the same' : ''}, after ${passed()}`)
    })
  }
} finally {
  if (!values.games) fs.rmSync(folder, { recursive: true, force: true })
}
if (values.out) fs.writeFileSync(values.out, JSON.stringify(report, null, 1) + '\n')
for (const [p, places] of Object.entries(report)) {
  for (const { place, picks, why } of places) console.log(`${VERSIONS[p]}  ${place}${picks ? ` [${picks.length}: ${picks.slice(0, 8).join(', ').slice(0, 120)}]` : ''}\n    ${why.slice(0, 220)}`)
}
if (!values.own && Object.values(report).some(places => places.length)) process.exitCode = 1
