// A player on an ordinary evening: builds, digs, opens chests, fights, flies off to new land, goes to the Nether, leaves and comes back.
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { frame } from '../framing.js'
import { hit } from '../survival/entities.js'
import { hasPack, takePacks } from '../survival/packs.js'
import { driverFor } from '../survival/run.js'
import { fly, roam } from './land.js'
import { WALK, streetOf } from './town.js'

/** The floor of the village stands at this height, over all but the highest mountains. */
export const FLOOR = 140
const WIDE = 11
const APART = 8
const EDGE = 40
export const homeOf = n => ({ x: (n % WIDE - 5) * APART, y: FLOOR + 1, z: (Math.floor(n / WIDE) % WIDE - 5) * APART })
export const PORTAL = { x: 0, y: FLOOR + 1, z: EDGE + 4 }

/** The same numbers in each run. */
export function numbers (seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// How often each is done, of all that is done.
const EVENING = { build: 4, chest: 3, fight: 3, stroll: 3, fly: 3, land: 1, nether: 1 }

export class EveningPlayer {
  /**
   * `ask(command)` runs a console command and returns its feedback. With `record`, a folder, a 26.4.1 player keeps what the
   * server sent on each visit there, for `xlate --state join --bound clientbound`, and what they were doing.
   */
  constructor ({ n, protocol, port, ask, log, stay = 240, only = null, packs = false, record = null }) {
    Object.assign(this, { n, protocol, port, ask, log, stay, packs, record, name: `Eve${n}`, home: homeOf(n), random: numbers(n + 1), flights: 0 })
    this.report = { name: this.name, protocol, joins: 0, joinMs: [], bytes: 0, did: {}, failed: {}, lost: [], far: 0, parseErrors: [], handlerErrors: [] }
    this.plan = only?.includes('town') ? ['town'] : Object.entries(EVENING).filter(([what]) => !only || only.includes(what)).flatMap(([what, often]) => Array(often).fill(what))
  }

  async join () {
    const { protocol, port, name, report, log } = this
    const client = this.client = new (driverFor(protocol))({ port, protocol, username: name, trace: null, report, log })
    const observe = client.observe
    this.worlds = 0
    client.observe = (packet, data) => {
      if (packet === 'respawn') this.worlds++
      // A long evening is not to fill the memory with what a stage of the survival suite looks back at.
      for (const list of [client.packets, client.texts, client.collects, client.read]) if (list.length > 200) list.splice(0, 150)
      return observe.call(client, packet, data)
    }
    const start = Date.now()
    if (this.record && protocol === 779) this.keep(client, path.join(this.record, `${name}-${report.joins + 1}`))
    const connecting = client.connect(60000)
    const offers = this.packs ? takePacks(client) : []
    await connecting
    if (this.packs && hasPack(protocol) && !await this.until(() => offers[0]?.done, 10000)) throw new Error('was offered no pack')
    if (offers[0]?.error) throw new Error(`the pack: ${offers[0].error}`)
    report.joinMs.push(Date.now() - start)
    report.joins++
    if (report.joins === 1) {
      await this.ask(`effect give ${name} minecraft:resistance infinite 2 true`)
      await this.ask(`effect give ${name} minecraft:saturation infinite 0 true`)
      for (const [slot, item] of [['hotbar.0', 'cobblestone 64'], ['hotbar.1', 'diamond_pickaxe'], ['hotbar.2', 'iron_sword'], ['armor.chest', 'elytra'], ['armor.head', 'iron_helmet'], ['armor.legs', 'iron_leggings']]) {
        await this.ask(`item replace entity ${name} ${slot} with minecraft:${item}`)
      }
    }
    // Who left in the town is in it again.
    if (!this.packs || report.joins === 1) return this.goHome()
    if (!await this.until(() => client.block({ ...floor(client.position()), y: FLOOR })?.air === false, 15000)) throw new Error('the town was not there again')
    await sleep(1500)
    await this.goHome()
  }

  /** Leaves, and adds up what the server sent. */
  async quit () {
    const { client } = this
    this.report.bytes += (client.wire ?? client.client)?.socket?.bytesRead ?? 0
    this.client = null
    await client.quit()
  }

  keep (client, file) {
    const out = fs.createWriteStream(file + '.bin')
    let sent = 0
    this.doing = [[0, 'join']]
    this.note = what => { this.doing.push([sent, what]) }
    client.client.keep = (state, payload) => { if (state === 'configuration' || state === 'play') { out.write(frame(payload)); sent++ } }
    client.client.closed.then(() => { this.note('end'); out.end(); fs.writeFileSync(file + '.json', JSON.stringify(this.doing)) })
  }

  async goHome () {
    const { client, home } = this
    await this.ask(`execute in minecraft:overworld run tp ${this.name} ${home.x + 0.5} ${home.y} ${home.z + 0.5} 0 0`)
    if (!await this.until(() => { const p = client.position(); return Math.hypot(p.x - home.x - 0.5, p.z - home.z - 0.5) < 1 && Math.abs(p.y - home.y) < 1 && client.block({ ...home, y: FLOOR })?.air === false }, 15000)) throw new Error('never got home')
    await sleep(300)
  }

  async until (ready, ms) {
    for (const end = Date.now() + ms; ; await sleep(50)) {
      this.client.alive()
      if (ready()) return true
      if (Date.now() > end) return false
    }
  }

  async build () {
    const { client, home } = this
    await this.ask(`item replace entity ${this.name} hotbar.0 with minecraft:cobblestone 64`)
    await client.select(0)
    const row = [-2, -1, 0, 1, 2].map(dx => ({ x: home.x + dx, y: FLOOR, z: home.z + 2 }))
    for (const p of row) { await client.place(p, 1); await sleep(250) }
    await client.select(1)
    let dug = 0
    for (const p of row) {
      const on = { ...p, y: p.y + 1 }
      if (!await this.until(() => client.block(on)?.air === false, 2000)) continue
      await client.dig(on, { ms: client.digMs(on) })
      dug++
      await sleep(300)
    }
    if (dug < row.length) throw new Error(`${row.length - dug} of ${row.length} blocks were never there`)
  }

  async chest () {
    const { client, home } = this
    await client.use({ x: home.x, y: home.y, z: home.z - 2 }, 3)
    if (!await this.until(() => client.screen, 4000)) throw new Error('the chest never opened')
    const { screen } = client
    for (const [slot, button, mode] of [[0, 0, 0], [5, 0, 0], [5, 0, 0], [0, 0, 0], [1, 0, 1], [2, 1, 0], [2, 0, 0]]) {
      await client.clickAs(slot, button, mode, screen)
      await sleep(200)
    }
    await client.closeWindow()
    await sleep(200)
  }

  async fight () {
    const { client, home } = this
    await client.select(2)
    const at = { x: home.x + 0.5, y: home.y, z: home.z + 3.5 }
    await this.ask(`summon minecraft:zombie ${at.x} ${at.y} ${at.z} {Tags:["${this.name}"]}`)
    let id = null
    if (!await this.until(() => { id = client.entityAt(at, 2, 'zombie'); return id != null }, 4000)) throw new Error('the zombie was never seen')
    for (const end = Date.now() + 20000; client.hasEntity(id) && Date.now() < end; await sleep(650)) { client.alive(); hit(client, id) }
    const killed = !client.hasEntity(id)
    await this.ask(`kill @e[type=minecraft:zombie,tag=${this.name}]`)
    if (!killed) throw new Error('the zombie was never beaten')
  }

  async stroll () {
    const { client, home } = this
    // Along the street in front of the houses, where nothing stands.
    const street = home.z + 4.5
    const far = Math.max(-EDGE, Math.min(EDGE, home.x + (this.random() < 0.5 ? -1 : 1) * (15 + this.random() * 20)))
    await client.walkTo(home.x + 3.5, home.z + 0.5, undefined, 4000)
    await client.walkTo(home.x + 3.5, street, undefined, 4000)
    await client.walkTo(far, street, undefined, 12000, { run: true })
    await client.walkTo(home.x + 3.5, street, undefined, 12000, { run: true })
    await this.goHome()
  }

  /** Into the town, twice along its street at a run, and out again, so that all of it comes anew the next time. */
  async town () {
    const { client } = this
    const { x, z } = await this.enter()
    for (const to of [x + WALK, x]) await client.walkTo(to, z, undefined, 20000, { run: true })
    await this.goHome()
  }

  async enter () {
    const { client } = this
    const { x, y, z } = streetOf(this.n)
    await this.ask(`tp ${this.name} ${x} ${y} ${z} -90 0`)
    if (!await this.until(() => client.position().x > x - 2 && client.block({ x: Math.floor(x), y: FLOOR, z: Math.floor(z) })?.air === false, 10000)) throw new Error('the town never came')
    await sleep(1500)
    return { x, z }
  }

  /** The way to land this player hasn't seen. */
  away () { return ((this.n * 137.5 + this.flights++ * 53) % 360) - 180 }

  async fly () {
    if (this.protocol < 107) return this.land()
    const { client, home } = this
    const yaw = this.away()
    await this.ask(`tp ${this.name} ${home.x + 0.5} ${FLOOR + 60} ${home.z + 0.5} ${yaw} 20`)
    if (!await this.until(() => client.position().y > FLOOR + 40, 5000)) throw new Error('never got up into the air')
    const far = await fly(client, yaw, 25000)
    this.report.far += far
    if (far < 50) throw new Error(`flew only ${far.toFixed(0)} blocks`)
    await roam(client, yaw, 8000, this.random)
    await this.goHome()
  }

  /** On foot over land of its own. */
  async land () {
    const { client } = this
    let answer
    for (let tries = 0; tries < 5; tries++) {
      const a = this.away() * Math.PI / 180
      const far = 150 + this.random() * 350
      answer = await this.ask(`spreadplayers ${Math.round(Math.cos(a) * far)} ${Math.round(Math.sin(a) * far)} 0 48 false ${this.name}`)
      // Out at sea there is nowhere to stand.
      if (!/could not spread/i.test(answer.join(' '))) break
    }
    if (!await this.until(() => client.position().y < FLOOR && client.block({ ...client.position(), ...floor(client.position()) }), 15000)) throw new Error(`never came down on land: ${answer.join(' ').slice(0, 120)}`)
    await sleep(500)
    this.report.far += await roam(client, this.away(), 30000, this.random)
    await this.goHome()
  }

  async nether () {
    const { client } = this
    const side = this.random() < 0.5 ? 0.5 : 1.5
    await this.ask(`tp ${this.name} ${PORTAL.x + side} ${PORTAL.y} ${PORTAL.z - 2.5} 0 0`)
    await this.until(() => Math.abs(client.position().z - PORTAL.z + 2.5) < 1, 5000)
    await sleep(500)
    const before = this.worlds
    await client.walkTo(PORTAL.x + side, PORTAL.z + 0.5, undefined, 4000)
    if (!await this.until(() => this.worlds > before, 15000)) { await this.goHome(); throw new Error('the portal took the player nowhere') }
    await sleep(10000)
    await this.goHome()
    if (this.worlds < before + 2) throw new Error('never told of the way back')
  }

  /** Plays until `end`, or until `stop()`. Every `stay` seconds or so the player leaves and comes back. */
  async play (stop, joined = () => {}) {
    const { report } = this
    let leaves = Date.now() + this.stay * 1000 * (0.5 + this.random())
    while (!stop()) {
      try {
        if (!this.client || this.client.ended) { await this.join(); joined() }
        if (Date.now() > leaves) {
          if (this.packs) await this.enter()
          await this.quit()
          leaves = Date.now() + this.stay * 1000 * (0.7 + this.random() * 0.6)
          await sleep(5000 + this.random() * 10000)
          continue
        }
        const what = this.plan[Math.floor(this.random() * this.plan.length)]
        this.note?.(what)
        try {
          await this[what]()
          report.did[what] = (report.did[what] ?? 0) + 1
        } catch (e) {
          if (!this.client.ended) { (report.failed[what] ??= []).push(e.message); await this.goHome() } else throw e
        }
        await sleep(500 + this.random() * 2000)
      } catch (e) {
        report.lost.push({ at: Date.now(), why: String(this.client?.ended ?? e.message).slice(0, 300) })
        if (this.client) await this.quit().catch(() => {})
        await sleep(3000)
      }
    }
    if (this.client) await this.quit().catch(() => {})
    return report
  }
}

const floor = p => ({ x: Math.floor(p.x), y: Math.floor(p.y) - 1, z: Math.floor(p.z) })
