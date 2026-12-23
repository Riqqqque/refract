// The newer sounds end to end: a server whose plugin fetches the recordings from Mojang when a player comes, makes the pack and has the server
// hand it out, and bots that take it, refuse it or lose it. It shows what a client is told to play and that its pack has the right
// recordings. What a game plays says only its own log (docs/dev/REAL_CLIENTS.md, `hears`).
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { removeDir, startCalcite } from './backend.js'
import { repoRoot } from './paths.js'
import { portsFor } from './ports.js'
import { READY, SEVERAL_PACKS, SOUNDS_MADE as MADE } from './real-client/packs.js'
import { faultLines } from './survival/diagnostics.js'
import { MineflayerDriver } from './survival/driver-mineflayer.js'
import { ModernDriver } from './survival/driver-modern.js'
import { READY_WITHIN, until } from './textures.js'
import { gameVersionOf } from './versions.js'
import { Jar } from '../../../tools/textures/jar.js'
import { read } from '../../../tools/textures/sounds.js'

/** What the plugin says when it couldn't make a pack with sounds. */
const NOT_MADE = /hear the closest old sounds for newer ones: (.*)/
/** What it says after a start, when the packs from before are up again. */
const UP = /Newer sounds are ready for players on/
/** A call that took too long, so nothing it did has happened. Making a pack goes on after one, but late. */
const DROPPED = /Plugin refract ran over its time budget/
/** How long making one may take on a slow line. */
export const MADE_WITHIN = 120000

const FAILED = 1 + 1
const DECLINED = 1
const LOADED = 0

/**
 * Joins as a game of `protocol` that says `answers(offer)` about each pack it is offered, and hears it as the server plays the sound `newer`.
 * Gives the offers, each with its pack, and `heard`, the names of the sounds.
 */
async function visit ({ protocol, port, backend, logDir, log, username, newer, answers = () => LOADED, stays = async () => {} }) {
  const report = { protocol, parseErrors: [], handlerErrors: [] }
  const modern = protocol > 775
  const client = new (modern ? ModernDriver : MineflayerDriver)({ port, protocol, username, trace: path.join(logDir, `${username}.txt`), report, log })
  const [offers, heard] = [[], []]
  const packet = (name, p) => {
    if (name === 'resource_pack_send' || name === 'add_resource_pack') offers.push(take(p))
    // A client of 1.19.3 and later is told the name in place of the number, an older one in a packet of its own.
    const sound = { named_sound_effect: () => p.soundName, custom_sound_effect: () => p.soundName, sound_effect: () => p.sound?.data?.soundName ?? p.sound?.soundName ?? p.soundEvent?.resource }[name]?.()
    if (sound) heard.push(sound)
  }
  const take = async offer => {
    const reply = result => (modern ? client.client.send.bind(client.client) : client.wire.write.bind(client.wire))('resource_pack_receive', { hash: offer.hash, uuid: offer.uuid, result })
    const result = answers(offer)
    if (result === DECLINED) { reply(DECLINED); return { ...offer, result } }
    reply(3)
    const bytes = result === LOADED ? Buffer.from(await (await fetch(offer.url)).arrayBuffer()) : null
    reply(result)
    return { ...offer, result, bytes, sha1: bytes && crypto.createHash('sha1').update(bytes).digest('hex') }
  }
  if (modern) {
    client.observe = function (name, p) { packet(name, p); return ModernDriver.prototype.observe.call(this, name, p) }
  }
  const joined = client.connect(60000)
  if (!modern) for (const name of ['resource_pack_send', 'add_resource_pack', 'named_sound_effect', 'custom_sound_effect', 'sound_effect']) client.wire.on(name, p => packet(name, p))
  try {
    await joined
    await until(() => offers.length, 10000)
    // A second one comes right behind, or not at all.
    await sleep(1000)
    const packs = await Promise.all(offers)
    await sleep(500)
    backend.command(`playsound minecraft:${newer} master ${username} ~ ~ ~`)
    await sleep(700)
    await stays()
    client.alive()
    return { packs: offers.length === packs.length ? packs : await Promise.all(offers), heard, faults: [...faultLines(backend.proc.lines, username), ...report.parseErrors.map(e => JSON.stringify(e)), ...report.handlerErrors.map(e => JSON.stringify(e))] }
  } finally {
    await client.quit()
  }
}

/** What is wrong with the pack a client got, which has the recordings of `want` and, if it is the only one, all of the textures' pack too. */
export function packFaults (bytes, want, textures) {
  const pack = new Jar('sounds', '', bytes)
  const out = []
  for (const { file, sha1 } of want.files) {
    const name = `assets/refract/sounds/${file}.ogg`
    if (!pack.files.has(name)) out.push(`${file} isn't in it`)
    else if (crypto.createHash('sha1').update(pack.readPath(name)).digest('hex') !== sha1) out.push(`${file} isn't what Mojang has`)
  }
  const list = JSON.parse(pack.readPath('assets/refract/sounds.json'))
  if (JSON.stringify(Object.keys(list)) !== JSON.stringify(want.sounds)) out.push(`it lists ${Object.keys(list).length} sounds, not ${want.sounds.length}`)
  for (const [sound, { sounds }] of Object.entries(list)) {
    for (const { name } of sounds) if (name.startsWith('refract:') && !pack.files.has(`assets/refract/sounds/${name.slice(8)}.ogg`)) out.push(`${sound} plays ${name}, which isn't there`)
  }
  const other = new Jar('textures', '', textures)
  const theirs = want.protocols[0] < SEVERAL_PACKS ? [...other.files.keys()] : ['pack.mcmeta']
  for (const name of theirs) if (!pack.files.has(name) || !pack.readPath(name).equals(other.readPath(name))) out.push(`${name} of the textures isn't in it as it was`)
  const more = pack.files.size - want.files.length - theirs.length - 1
  if (more) out.push(`it has ${more} files too many`)
  return out
}

/**
 * A new server, and a player of each of `protocols` who comes, goes and comes back. The first visit has the pack without sounds and is asked
 * nothing more. From the second one on they get the sounds, also after the server was stopped and started, when nothing is fetched again.
 */
export async function runSounds ({ protocols, task, plugin, calcite, logDir, log }) {
  const { backend: port } = portsFor(task)
  fs.mkdirSync(logDir, { recursive: true })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-sounds-'))
  const made = JSON.parse(fs.readFileSync(path.join(repoRoot(), 'tools', 'textures', 'made.json'))).packs
  const [report, tables] = [{ ok: false, problems: [], runs: [], dropped: 0 }, read()]
  const files = path.join(dir, 'plugins', 'refract', 'files', 'textures')
  let backend
  const start = async (name, options) => {
    backend = await startCalcite({ port, calcite, dir, keep: true, sounds: true, copyLogTo: path.join(logDir, `${name}.log`), ...options })
    if (!await until(() => count(READY), READY_WITHIN)) throw new Error(`${name}: the packs did not come`)
  }
  const count = line => backend.proc.lines.filter(l => line.test(l)).length
  // One after another where the server makes something, so that what the log says is about this one.
  const each = async (when, one, atOnce = 3) => {
    const waiting = [...protocols]
    const next = async () => { while (waiting.length) await turn(when, one, waiting.shift()) }
    await Promise.all(Array.from({ length: atOnce }, next))
  }
  const turn = async (when, one, protocol) => {
    const run = { protocol, answer: `${when}, ${gameVersionOf(protocol)}`, problems: [] }
    const table = tables.find(t => t.protocols.includes(protocol))
    const textures = made.find(p => p.protocols.includes(protocol)).sha1
    const several = protocol >= SEVERAL_PACKS
    const base = { protocol, port, backend, logDir, log, newer: table.sounds[0], username: `${when.replace(/\W/g, '').slice(0, 9)}${protocol}` }
    try {
      const { packs, heard, faults } = await one({ ...base, several, run, textures })
      run.problems.push(...faults)
      // `with` is what the client ends up with.
      const taken = packs.filter(p => p.result === LOADED)
      const hears = heard.includes(`refract:${base.newer}`)
      const withSounds = taken.find(p => p.sha1 !== textures)
      if (hears !== Boolean(withSounds)) run.problems.push(`${withSounds ? 'it has the sounds' : 'it has no sounds'}, and is told to play ${heard.join(', ') || 'nothing'}`)
      if (withSounds) {
        run.kb = Math.round(withSounds.bytes.length / 1000)
        if (withSounds.hash !== withSounds.sha1) run.problems.push(`the pack was said to be ${withSounds.hash} and is ${withSounds.sha1}`)
        run.problems.push(...packFaults(withSounds.bytes, table, fs.readFileSync(path.join(files, `${textures}.zip`))).slice(0, 5))
      }
      run.offers = packs.map(p => p.sha1 === textures || p.hash === textures ? 'textures' : 'sounds').join(' ')
    } catch (e) {
      run.problems.push(e.message)
    }
    log(`  ${run.answer}: ${run.problems.join(' | ') || 'ok'} (${run.offers}${run.kb ? `, ${run.kb} KB` : ''}${run.madeAfter ? `, made in ${run.madeAfter} ms` : ''})`)
    report.runs.push(run)
  }
  const expect = (run, packs, want) => {
    const got = packs.map(p => p.hash === run.textures ? 'textures' : 'sounds').join(' ')
    if (got !== want) run.problems.push(`it was offered ${got || 'nothing'}, not ${want}`)
  }
  try {
    await start('first', { plugin })
    await each('the first visit', async ({ several, run, textures, ...o }) => {
      const before = count(MADE)
      const began = Date.now()
      const seen = await visit({ ...o, stays: async () => { if (!await until(() => count(MADE) > before || count(NOT_MADE), MADE_WITHIN)) run.problems.push('no pack was made') } })
      run.madeAfter = Date.now() - began
      expect({ ...run, textures, problems: run.problems }, seen.packs, 'textures')
      return seen
    }, 1)
    for (const l of backend.proc.lines) { const why = NOT_MADE.exec(l)?.[1]; if (why) report.problems.push(why) }
    const back = async ({ several, run, textures, ...o }) => {
      const seen = await visit(o)
      expect({ ...run, textures, problems: run.problems }, seen.packs, several ? 'textures sounds' : 'sounds')
      return seen
    }
    report.dropped = count(DROPPED)
    await each('the second visit', back)
    await each('a no', async ({ several, run, textures, ...o }) => {
      const seen = await visit({ ...o, answers: () => DECLINED })
      expect({ ...run, textures, problems: run.problems }, seen.packs, several ? 'textures sounds' : 'sounds')
      return seen
    })
    await each('a pack that is lost', async ({ several, run, textures, ...o }) => {
      const seen = await visit({ ...o, answers: offer => offer.hash === textures ? LOADED : FAILED })
      // Up to 1.20.2 the one without the sounds comes in its place.
      expect({ ...run, textures, problems: run.problems }, seen.packs, several ? 'textures sounds' : 'sounds textures')
      return seen
    })
    await backend.stop()
    await start('again')
    if (!await until(() => count(UP), READY_WITHIN)) report.problems.push('the packs from before were not put up again')
    await each('after a restart', back)
    if (count(MADE)) report.problems.push('packs were made again after a restart')
    await backend.stop()
    await start('off', { pluginConfig: 'newer_sounds = false\n' })
    await each('turned off', async ({ several, run, textures, ...o }) => {
      const seen = await visit(o)
      expect({ ...run, textures, problems: run.problems }, seen.packs, 'textures')
      return seen
    })
  } catch (e) {
    report.problems.push(e.stack)
  } finally {
    await backend?.stop()
    await removeDir(dir)
  }
  report.ok = report.problems.length === 0 && report.runs.length === 6 * protocols.length && report.runs.every(r => r.problems.length === 0)
  return report
}
