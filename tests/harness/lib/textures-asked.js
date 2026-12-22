// The message about the newer textures on 1.8 (engine/steps/s777_778/invite.calx), end to end: bots that
// read it, click in it as a game does, and come back after the server has started again.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { removeDir, startCalcite } from './backend.js'
import { looksOf, stateId } from './block-looks.js'
import { repoRoot } from './paths.js'
import { portsFor } from './ports.js'
import { faultLines } from './survival/diagnostics.js'
import { MineflayerDriver } from './survival/driver-mineflayer.js'
import { ServerView } from './survival/server.js'
import { READY_WITHIN, dressedItem, shown, stackLook, until } from './textures.js'
import { below } from '../../../tools/textures/mappings.js'

const PROTOCOL = 47
// What a 1.8 game can send in one line, a click's command included.
const LONGEST_LINE = 100

const WARNING = /1\.8\.7 to 1\.8\.9 has a bug\. The game crashes .* server-resource-packs\./
const CLOSED = /closed last time/
const ON = /Newer textures are on\./

const LITTER = 'leaf_litter[facing=south,segment_amount=3]'
const LITTER_AT = { x: 2, y: -60, z: 3 }
// With the pack it is what the table says, such as a pressure plate at one of its powers.
function dressedLitter () {
  const id = below(PROTOCOL)[looksOf(PROTOCOL).get(stateId(LITTER))]
  return `${id >> 4}:${id & 15}`
}
const ITEM = ['leaf_litter', 343]

// The texts of a chat message in order, and what a click on each part does.
export function readChat (json) {
  const parts = []
  const walk = part => {
    if (typeof part === 'string') return parts.push({ text: part })
    if (part.text) parts.push({ text: part.text, click: part.clickEvent, hover: part.hoverEvent })
    for (const more of part.extra ?? []) walk(more)
  }
  walk(JSON.parse(json))
  return { text: parts.map(p => p.text).join(''), clicks: parts.filter(p => p.click).map(p => ({ on: p.text, ...p.click })) }
}

class Player {
  constructor ({ username, port, backend, logDir, log, visit }) {
    this.report = { answer: `asked, ${username} ${visit}`, problems: [], parseErrors: [], handlerErrors: [], offers: 0, chat: [] }
    this.username = username
    this.backend = backend
    this.clicks = new Map()
    this.answer = 'yes'
    this.client = new MineflayerDriver({ port, protocol: PROTOCOL, username, trace: path.join(logDir, `${username}-${visit}.txt`), report: this.report, log })
  }

  check (what, ok) {
    if (!ok) this.report.problems.push(what)
  }

  async join () {
    const started = Date.now()
    const joined = this.client.connect(45000)
    const { wire } = this.client
    wire.on('chat', ({ message, position }) => {
      const line = readChat(message)
      this.report.chat.push(line.text)
      for (const click of line.clicks) {
        this.clicks.set(click.on, click)
        if (click.action === 'run_command' && click.value.length > LONGEST_LINE) this.report.problems.push(`${click.value} is too long to click`)
      }
      if (position !== 0 && position !== 1) this.report.problems.push(`${line.text} is over the hotbar`)
    })
    wire.on('resource_pack_send', async offer => {
      this.report.offers++
      const reply = result => wire.write('resource_pack_receive', { hash: offer.hash, result })
      reply(3)
      if (this.answer !== 'yes') return
      try {
        this.check(`the pack at ${offer.url} is not the one offered`, await sha1Of(offer.url) === offer.hash)
        reply(0)
      } catch (e) {
        this.report.problems.push(`fetching the pack: ${e.message}`)
      }
    })
    await joined
    this.report.times = { spawn: Date.now() - started }
    await sleep(1500)
  }

  // Clicks on a part of a message, as the game does: it sends the command as a line of chat.
  async click (label) {
    const click = this.clicks.get(label)
    if (!click) return this.report.problems.push(`nothing to click that says ${label}`)
    if (click.action === 'run_command') this.client.wire.write('chat', { message: click.value })
    await sleep(700)
    return click.value
  }

  async type (message) {
    this.client.wire.write('chat', { message })
    await sleep(700)
  }

  // How many messages of Refract's there have been that say `what`.
  said (what) {
    return this.report.chat.filter(line => what.test(line)).length
  }

  // Whether the game is sent the looks of the pack, in the chunks it got at join and in its inventory.
  async wears (dressed, chunks = dressed) {
    const block = shown(this.client, LITTER_AT)
    this.check(`leaf litter in a chunk is ${block}`, (block === dressedLitter()) === chunks)
    const server = new ServerView(this.backend, this.username)
    await server.order(`clear ${this.username}`)
    await server.setSlot(36, ITEM[0], 3)
    await until(() => stackLook(this.client, 36), 5000)
    const item = stackLook(this.client, 36)
    this.check(`leaf litter in the inventory is ${item}`, item && (item === dressedItem(ITEM, PROTOCOL)) === dressed)
  }

  async leave () {
    if (this.client.ended) this.report.problems.push(this.client.ended)
    this.report.problems.push(...faultLines(this.backend.proc.lines, this.username), ...this.report.parseErrors.map(e => `parse error: ${JSON.stringify(e)}`), ...this.report.handlerErrors.map(e => `handler: ${JSON.stringify(e)}`))
    await this.client.quit()
  }
}

async function sha1Of (url) {
  const response = await fetch(url)
  return crypto.createHash('sha1').update(Buffer.from(await response.arrayBuffer())).digest('hex')
}

// What each player does the first time, and what they find the second time, when the server has been
// started again in between.
const PLAYERS = {
  // Makes the folder and turns the pack on.
  async Folder (first, p, pack) {
    if (first) {
      p.check('the message is not there once', p.said(WARNING) === 1)
      await p.wears(false)
      await p.click('[Make the folder]')
      p.check('no word about the folder', p.said(/name it exactly server-resource-packs/) === 1)
      p.check('the pack was offered too early', p.report.offers === 0)
      await p.click('[I made it, turn the textures on]')
      await until(() => p.said(ON), 5000)
      p.check('the pack is not on after the click', p.report.offers === 1 && p.said(ON) === 1)
      return await p.wears(true, false)
    }
    p.check(`${p.report.offers} offers`, p.report.offers === 1)
    p.check('told again', p.said(WARNING) === 0 && p.said(ON) === 0)
    await p.wears(true)
  },
  // Puts the pack in by hand.
  async Hand (first, p, pack) {
    if (first) {
      await p.click('[Download it myself]')
      const url = await p.click('[Download the pack]')
      p.check(`${url} is not the pack`, !!url && await sha1Of(url) === pack.sha1)
      await p.click("[I'm using it now]")
      p.check('no answer', p.said(ON) === 1)
      return await p.wears(true, false)
    }
    p.check('told or offered again', p.said(WARNING) === 0 && p.report.offers === 0)
    await p.wears(true)
  },
  async No (first, p) {
    if (first) {
      await p.click('[No thanks]')
      p.check('no answer', p.said(/change your mind/) === 1)
      return
    }
    p.check('told or offered again', p.said(WARNING) === 0 && p.report.offers === 0)
    await p.wears(false)
    await p.type('/refract textures')
    p.check('the command says nothing', p.said(WARNING) === 1)
  },
  // Says nothing, and is asked again.
  async Later (first, p) {
    p.check('the message is not there once', p.said(WARNING) === 1)
  },
  // Its game closes on the pack.
  async Crash (first, p) {
    if (first) {
      p.answer = 'crash'
      await p.click('[Make the folder]')
      return await p.click('[I made it, turn the textures on]')
    }
    p.check('offered again', p.report.offers === 0)
    p.check('not told why', p.said(CLOSED) === 1)
    await p.wears(false)
  }
}

/** The message on a server with Refract as it comes: what each of `PLAYERS` sees and gets, on two visits. */
export async function runAsked ({ task, plugin, calcite, logDir, log }) {
  const { backend: port } = portsFor(task)
  fs.mkdirSync(logDir, { recursive: true })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-asked-'))
  const pack = JSON.parse(fs.readFileSync(path.join(repoRoot(), 'tools', 'textures', 'made.json'))).packs.find(p => p.protocols.includes(PROTOCOL))
  const report = { protocol: PROTOCOL, ok: false, runs: [] }
  try {
    for (const first of [true, false]) {
      const visit = first ? 'first' : 'again'
      const backend = await startCalcite({ port, calcite, dir, keep: true, gamemode: 'creative', copyLogTo: path.join(logDir, `${visit}.log`), ...(first && { plugin }) })
      try {
        if (!await until(() => backend.proc.lines.some(l => /Newer textures are ready/.test(l)), READY_WITHIN)) throw new Error('the plugin has no packs')
        const shared = new ServerView(backend, 'Refract')
        await shared.order('forceload add 0 0 15 15')
        await shared.setBlock(LITTER_AT, LITTER)
        for (const [name, does] of Object.entries(PLAYERS)) {
          const player = new Player({ username: `Refract${name}`, port, backend, logDir, log, visit })
          try {
            await player.join()
            await does(first, player, pack)
          } catch (e) {
            player.report.problems.push(e.message)
          }
          await player.leave()
          report.runs.push(player.report)
        }
      } finally {
        await backend.stop()
      }
    }
  } finally {
    await removeDir(dir)
  }
  report.ok = report.runs.length === 2 * Object.keys(PLAYERS).length && report.runs.every(r => r.problems.length === 0)
  return report
}
