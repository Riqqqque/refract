// What a scenario works with: the world around the client, the player's hands, pictures of the
// screen and the server's own answers. Positions are relative to the middle of the scene: x is
// east, z is south and y 0 is the height of the player's feet on the grass.

import path from 'node:path'
import { chatPoint } from './chat.js'
import { GUI_SCALE, sleep } from './client.js'
import { timeOfDay } from './logs.js'

const EYES = 1.62

/** The yaw and pitch that look from `from`'s eyes at `to`. */
export function aim (from, to) {
  const dx = to[0] - from[0]
  const dy = to[1] - (from[1] + EYES)
  const dz = to[2] - from[2]
  const yaw = -Math.atan2(dx, dz) * 180 / Math.PI
  const pitch = -Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI
  // Adding 0 turns -0 into 0.
  return [Math.round(yaw * 100) / 100 + 0, Math.round(pitch * 100) / 100 + 0]
}

/**
 * Where the middle of a slot is on the screen, for an open player inventory, chest or crafting table. The table
 * has a `grid` of nine and a `result`.
 */
export function slotPoint (display, screen, slot, { rows = 3 } = {}) {
  const width = 176
  const height = screen === 'chest' ? 114 + rows * 18 : 166
  const left = Math.floor((Math.floor(display.width / GUI_SCALE) - width) / 2)
  const top = Math.floor((Math.floor(display.height / GUI_SCALE) - height) / 2)
  let x, y
  if (screen === 'chest' && slot.chest !== undefined) {
    x = 8 + (slot.chest % 9) * 18
    y = 18 + Math.floor(slot.chest / 9) * 18
  } else if (slot.grid !== undefined) {
    x = 30 + (slot.grid % 3) * 18
    y = 17 + Math.floor(slot.grid / 3) * 18
  } else if (slot.result !== undefined) {
    x = 124
    y = 35
  } else {
    // The player's own slots sit at the bottom: three rows and the hotbar under them.
    const base = height - 82
    if (slot.hotbar !== undefined) { x = 8 + slot.hotbar * 18; y = base + 58 } else {
      x = 8 + (slot.main % 9) * 18
      y = base + Math.floor(slot.main / 9) * 18
    }
  }
  return [(left + x + 8) * GUI_SCALE, (top + y + 8) * GUI_SCALE]
}

/** The point so many interface pixels right of and below the middle of the screen. */
export function fromMiddle (display, [x, y]) {
  return [display.width / 2 + x * GUI_SCALE, display.height / 2 + y * GUI_SCALE]
}

/**
 * `lost` gives the line that says the player is out of the game, if one does. `fits` tells whether a picture with places
 * shows what was recorded, and `lateMs` is how long a game on a busy machine may take to draw what the server has told it.
 */
export function makePlayer ({ client, server, display, shotsDir, report, log, question, lost = () => null, fits = () => true, lateMs = 8000 }) {
  const name = client.name
  const y0 = server.feet
  const block = (p) => `${p[0]} ${p[1] + y0} ${p[2]}`
  let shots = 0
  const nextShot = (label) => {
    // A file name has 255 letters at most, and an item with all its components more.
    const file = `${String(++shots).padStart(2, '0')}-${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 200)}.png`
    report.shots.push(file)
    return file
  }
  const t = {
    isOut: () => Boolean(lost()),
    client,
    server,
    display,
    sleep,
    log,
    name,
    command: server.command,
    /** Answers the game's question about a pack, which has to be there. */
    question,
    /** A block position for a command. */
    at: block,

    /** Puts the player at `from`, looking at `to`, a point. */
    async stand (from, to) {
      const [yaw, pitch] = aim(from, to)
      server.command(`tp ${name} ${from[0]} ${from[1] + y0} ${from[2]} ${yaw} ${pitch}`)
      await sleep(500)
    },

    /** The pictures with `places`, for `looksOf`. */
    judged: [],
    /** The ones a person has to look at. */
    toSee: [],

    /** A picture of the client's screen, for a person to look at. */
    shot (label) {
      const file = nextShot(label)
      display.shot(path.join(shotsDir, file))
      t.toSee.push(file)
      return file
    },

    /**
     * A picture with `places` in it that always look the same, which are compared with what was recorded (looks.js). Then
     * nobody has to look at it, unless something `moves` in it. One that doesn't fit is taken again for some seconds,
     * because a game on a busy machine draws late. A look that is wrong doesn't come right by that.
     */
    async judge (label, places, { moves = false } = {}) {
      const shot = { label, file: nextShot(label), places }
      const began = Date.now()
      while (true) {
        display.shot(path.join(shotsDir, shot.file))
        shot.lateMs = Date.now() - began
        if (fits(shot) || shot.lateMs > lateMs) break
        await sleep(300)
      }
      t.judged.push(shot)
      if (moves) t.toSee.push(shot.file)
    },

    /** The times of day at which the player came into another world, or left the server's. */
    worldChanges: [],
    worldChanged () { t.worldChanges.push(timeOfDay()) },

    /** Whether the server has `name` at a position. */
    async has (p, what) {
      return (await server.ask(`execute if block ${block(p)} minecraft:${what}`, /Test (passed|failed)/)).includes('passed')
    },
    async test (condition) {
      return (await server.ask(`execute if ${condition}`, /Test (passed|failed)/)).includes('passed')
    },
    /** How many of an item the player has, by the server's count. */
    async count (item) {
      const m = /Found (\d+) matching/.exec(await server.ask(`clear ${name} minecraft:${item} 0`, /Found \d+ matching|No items were found/))
      return m ? Number(m[1]) : 0
    },
    async until (what, ready, timeoutMs) {
      const began = Date.now()
      while (!await ready()) {
        if (Date.now() - began > timeoutMs) throw new Error(`${what} did not happen within ${timeoutMs} ms`)
        await sleep(100)
      }
      return Date.now() - began
    },
    /** Points at `label` in the chat, which has to be open, and clicks. Pictures of before and after. */
    async clickInChat (label) {
      display.pointer(...chatPoint(display, client.lines, label))
      await sleep(400)
      t.shot(`on ${label}`)
      await client.leftClick()
      await sleep(1000)
      display.pointer(5, 5)
      await sleep(300)
      t.shot(`clicked ${label}`)
    },
    async give (slot, item) {
      server.command(`item replace entity ${name} ${slot} with minecraft:${item}`)
      await sleep(400)
    },
    /**
     * Opens the inventory and compares which slots hold something on the screen with which hold
     * something on the server. Throws with the slots that differ.
     */
    async sameInventory (label) {
      display.key('e')
      await sleep(900)
      display.pointer(5, 5)
      await sleep(400)
      const file = path.join(shotsDir, t.shot(`${label} inventory`))
      display.key('Escape')
      await sleep(400)
      const slots = [...Array(27).keys()].map(main => ({ main })).concat([...Array(9).keys()].map(hotbar => ({ hotbar })))
      const looks = slots.map(slot => {
        const [x, y] = slotPoint(display, 'inventory', slot)
        return display.pixels(file, x - 8 * GUI_SCALE, y - 8 * GUI_SCALE, 16 * GUI_SCALE, 16 * GUI_SCALE)
      })
      // An empty slot is the look most slots share. Scenarios leave most of them empty.
      const times = new Map()
      for (const look of looks) times.set(look, (times.get(look) ?? 0) + 1)
      const [empty, n] = [...times].sort((a, b) => b[1] - a[1])[0]
      if (n < slots.length / 2) throw new Error('the inventory did not open, or it is too full to compare')
      const wrong = []
      for (const [i, slot] of slots.entries()) {
        const where = slot.main === undefined ? `hotbar.${slot.hotbar}` : `inventory.${slot.main}`
        const seen = looks[i] !== empty
        if (seen !== await t.test(`items entity ${name} ${where} *`)) wrong.push(`${where} looks ${seen ? 'full' : 'empty'}`)
      }
      if (wrong.length) throw new Error(`the client and the server disagree: ${wrong.join(', ')}`)
    },
    /** Clicks a slot of the open window. */
    async click (screen, slot, button = 1, options) {
      await t.clickAt(slotPoint(display, screen, slot, options), button, options)
    },
    /** Clicks a point of the screen `times` times in a row, with a key held if `held` names one. */
    async clickAt (point, button = 1, { held, times = 1 } = {}) {
      display.pointer(...point)
      await sleep(200)
      if (held) display.keyDown(held)
      for (let n = 0; n < times; n++) {
        if (n) await sleep(50)
        display.buttonDown(button)
        await sleep(times > 1 ? 40 : 80)
        display.buttonUp(button)
      }
      if (held) display.keyUp(held)
      await sleep(400)
    },
    /**
     * Clicks one slot after another, `gap` ms from one to the next, as somebody who sorts a chest does. With a
     * `label`, a picture is taken late in each gap: what the player sees before the next click.
     */
    async quick (screen, slots, gap, label, options) {
      const pictures = []
      let due = Date.now()
      for (const [n, slot] of slots.entries()) {
        display.pointer(...slotPoint(display, screen, slot, options))
        display.buttonDown(1)
        await sleep(30)
        display.buttonUp(1)
        if (label) {
          await sleep(due + gap * 0.7 - Date.now())
          const file = nextShot(`${label} ${n + 1}`)
          t.toSee.push(file)
          pictures.push(display.shotNow(path.join(shotsDir, file)))
        }
        due += gap
        await sleep(due - Date.now())
      }
      await Promise.all(pictures)
    },
    /** Holds a mouse button while the pointer goes over `slots`, which spreads what it carries. */
    async drag (screen, slots, button = 1, options) {
      const [first, ...rest] = slots.map(slot => slotPoint(display, screen, slot, options))
      display.pointer(...first)
      await sleep(200)
      display.buttonDown(button)
      // The game counts the first slot only once the pointer moves in it.
      for (const point of [[first[0] + 4, first[1] + 4], ...rest]) {
        await sleep(120)
        display.pointer(...point)
      }
      await sleep(120)
      display.buttonUp(button)
      await sleep(400)
    },

    /**
     * Runs one check. A failure is written down with a picture of the screen at that moment, and
     * the next check goes on. With `out` it may begin with the player thrown out of the game.
     */
    async check (label, fn, { out = false } = {}) {
      const c = { name: label, ok: false, error: null, notes: {}, shots: [] }
      report.checks.push(c)
      const first = report.shots.length
      try {
        if (!client.alive()) throw new Error('the client is gone')
        if (lost() && !out) throw new Error(`not in the game any more: ${lost().slice(0, 300)}`)
        await fn(c.notes)
        c.ok = true
      } catch (e) {
        c.error = e.message
        try { t.shot(`failed ${label}`) } catch {}
      }
      c.shots = report.shots.slice(first)
      log(`${label}: ${c.ok ? 'pass' : `FAIL (${c.error})`}`)
    }
  }
  return t
}

export function expect (ok, message) {
  if (!ok) throw new Error(message)
}
