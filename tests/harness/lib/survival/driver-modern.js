// A survival client for 26.2 and newer, which mineflayer does not know: the scripted client of
// lib/modern-wire.js with an inventory, item entities and a 20 Hz tick. Same methods as
// driver-mineflayer.js. It has no physics: it walks in straight steps on flat ground.
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { ModernClient } from '../modern-wire.js'
import { World, chunk, key } from '../modern-world.js'
import { loadVersion } from '../versions.js'
import { predictClick } from './clicks.js'
import { hashed } from './checksum.js'
import { inventoryIndexToWindow } from './driver-mineflayer.js'
import { isEmpty, tellable } from './items.js'
import { OwnScreen, Screens, dragClicks, predictDrag, predictIn } from './menu.js'
import { BlockPredictions } from './predictions.js'
import { RecipeBook } from './recipe-book.js'
import { shownText } from './text.js'

const AIR = new Set(['air', 'cave_air', 'void_air'])
const GROUND = { onGround: true, hasHorizontalCollision: false }
const FLYING = { onGround: false, hasHorizontalCollision: false }
/** After so many ticks in one place the game says again where it is (`LocalPlayer.sendPosition`). The server looks then at whom the player has near. */
const REMINDER = 20
const EMPTY = { itemCount: 0 }
/** Haste's number among the effects, the same in every version this driver plays. */
const HASTE = 2

/**
 * Milliseconds to break a block by vanilla's formula, with the hand or an iron tool of kind `tool`
 * and item ID `id`, under `haste` levels of haste. The data gives an ore no tool tag, only the tools that harvest it.
 */
export function breakMs (block, tool, id, haste = 0) {
  if (!block.hardness) return 0
  const harvests = Boolean(block.harvestTools?.[id])
  const suits = harvests || (tool && block.material?.split(/[;/]/).includes(tool))
  const harvest = !block.harvestTools || harvests
  const perTick = (suits ? 6 : 1) * (1 + haste / 5) / block.hardness / (harvest ? 30 : 100)
  return perTick >= 1 ? 0 : Math.ceil(1 / perTick) * 50
}

export class ModernDriver {
  constructor ({ port, protocol, username, trace, report, log }) {
    Object.assign(this, { port, protocol, username, log, suite: report })
    this.version = loadVersion(protocol, { prefer: 'supplement' })
    this.report = {
      client: { protocol }, server: { host: '127.0.0.1', port }, username,
      parseErrors: report.parseErrors, handlerErrors: report.handlerErrors, kicked: null, ended: null
    }
    this.world = new World(this.version)
    const rows = JSON.parse(fs.readFileSync(path.join(this.version.dataDir, 'blocks.json'), 'utf8'))
    this.blockRows = new Map(rows.map(b => [b.name, b]))
    this.itemNames = new Map([...this.world.items].map(([name, id]) => [id, name]))
    this.client = new ModernClient(this.version, this.report, trace, (name, data) => this.observe(name, data))
    this.inventory = Array(46).fill(EMPTY)
    this.carried = EMPTY
    const own = { get: n => this.inventory[n], set: (n, raw) => { this.inventory[n] = raw ?? EMPTY } }
    this.screens = new Screens(protocol, own)
    this.book = new RecipeBook(protocol)
    this.mine = new OwnScreen(protocol, own, () => this.stateId)
    this.quickBar = 0
    this.serial = 0
    this.stateId = 0
    this.health = 20
    this.foodLevel = 20
    /** How many levels of haste the player has. */
    this.haste = 0
    this.texts = []
    this.collects = []
    this.packets = []
    /** The stacks in the hand each time the client opened a book. */
    this.read = []
    this.watchers = new Set()
    // How often the server has put the player somewhere.
    this.moved = 0
    this.predictions = new BlockPredictions(p => this.block(p)?.state, (p, state) => this.show(p, state))
    this.swing = this.version.protocolJson.play.toServer.types.packet_arm_animation ? 'arm_animation' : 'punch'
  }

  get ended () { return this.client.failure?.message ?? this.report.ended }
  alive () { if (this.ended) throw new Error(this.ended) }

  send (name, fields) { this.client.send(name, fields) }

  observe (name, p) {
    const before = this.watchers.size && /^(?:multi_)?block_change$/.test(name) ? [...this.watchers].map(w => this.block(w.pos)?.state) : null
    this.world.observe(name, p)
    if (/^(?:multi_)?block_change$/.test(name)) this.predictions.settle(name, p)
    if (name === 'acknowledge_player_digging') this.predictions.acknowledge(p.sequenceId)
    if (before) [...this.watchers].forEach((w, i) => { const b = this.block(w.pos); if (b && b.state !== before[i]) w.fn(b) })
    for (const t of shownText(name, p)) this.texts.push(t)
    if (name === 'declare_recipes') this.recipes = p
    this.book.observe(name, p)
    if (name === 'open_book') this.read.push(this.slots()[36 + this.held()])
    if (/^(?:block_change|multi_block_change|acknowledge_player_digging|set_slot|set_player_inventory|window_items|set_cursor_item|collect|open_window|open_horse_window|close_window|craft_progress_bar|trade_list)$/.test(name)) {
      this.packets.push({ at: Date.now(), way: 'S>C', name, data: p })
    }
    if (this.screens.ignores(name, p)) return
    if (this.screens.observe(name, p) === 'closed') this.carried = EMPTY
    const mob = p?.entityId === undefined ? null : this.world.mobs.get(p.entityId)
    switch (name) {
      case 'login':
        this.id = p.entityId
        this.mode = p.worldState.gamemode
        // Again, from the server a proxy has moved them to.
        if (this.timer) this.waiting = true
        break
      case 'respawn':
        this.mode = p.worldState.gamemode
        this.waiting = true
        this.haste = 0
        break
      case 'position': {
        const next = {}
        for (const k of ['x', 'y', 'z', 'yaw', 'pitch']) next[k] = p[k] + (p.flags[k] ? this.at?.[k] ?? 0 : 0)
        this.at = next
        this.moved++
        this.send('teleport_confirm', { teleportId: p.teleportId, ...next })
        this.move = null
        this.still = 0
        this.flags = GROUND
        this.send('position_look', { ...next, flags: GROUND })
        this.send('tick_end')
        break
      }
      case 'entity_effect':
        if (p.entityId === this.id && p.effectId === HASTE) this.haste = p.amplifier + 1
        break
      case 'remove_entity_effect':
        if (p.entityId === this.id && p.effectId === HASTE) this.haste = 0
        break
      case 'update_health':
        this.health = p.health
        this.foodLevel = p.food
        if (p.health <= 0) this.send('client_command', { actionId: 'perform_respawn' })
        break
      case 'game_state_change':
        if (p.reason === 'change_game_mode') this.mode = ['survival', 'creative', 'adventure', 'spectator'][p.gameMode]
        break
      case 'window_items':
        if (p.windowId === this.screen?.id) this.carried = p.carriedItem
        if (p.windowId !== 0) break
        this.stateId = p.stateId
        this.inventory = p.items.slice(0, 46)
        this.carried = p.carriedItem
        break
      case 'set_slot':
        if (p.windowId !== 0) break
        this.stateId = p.stateId
        this.inventory[p.slot] = p.item
        break
      case 'set_player_inventory': this.inventory[inventoryIndexToWindow(p.slotId)] = p.contents; break
      case 'set_cursor_item': this.carried = p.contents; break
      case 'held_item_slot': this.quickBar = p.slot ?? p.slotId; break
      case 'collect': this.collects.push({ item: p.collectedEntityId, collector: p.collectorEntityId, count: p.pickupItemCount }); break
      case 'rel_entity_move':
      case 'entity_move_look':
        if (mob) for (const d of Array.isArray(p.delta) ? p.delta : [p.delta ?? p]) for (const a of ['x', 'y', 'z']) mob[a] += (d['d' + a.toUpperCase()] ?? 0) / 4096
        break
      case 'sync_entity_position':
      case 'entity_teleport': {
        const to = Number.isFinite(p.x) ? p : endOf(p.position)
        if (mob && to) for (const a of ['x', 'y', 'z']) mob[a] = to[a]
        break
      }
    }
  }

  async connect (timeoutMs = 20000) {
    this.client.connect()
    const deadline = Date.now() + timeoutMs
    const until = async (what, ready) => {
      while (!ready()) {
        this.alive()
        if (Date.now() > deadline) throw new Error(`no ${what} within ${timeoutMs} ms`)
        await sleep(20)
      }
    }
    await until('position and loaded ground', () => this.at && this.world.batches && this.ground())
    this.suite.announced = this.report.client.announced
    this.send('player_loaded')
    this.timer = setInterval(() => { try { this.tick() } catch {} }, 50)
  }

  ground () { const b = this.block({ x: Math.floor(this.at.x), y: Math.floor(this.at.y) - 1, z: Math.floor(this.at.z) }); return b && !b.air }

  /** What a client sends each tick: its move, if any, and the end of the tick. */
  tick () {
    if (this.ended || this.soaring) return
    if (this.waiting) {
      if (!this.world.columns.has(chunk(this.at)) || !this.ground()) return
      this.waiting = false
      this.send('player_loaded')
    }
    if (this.move) {
      const { air, ...to } = this.move
      this.at = { ...this.at, ...to }
      this.move = null
      this.still = 0
      this.flags = air ? FLYING : GROUND
      this.send('position_look', { ...this.at, flags: this.flags })
    } else if (++this.still >= REMINDER) {
      this.still = 0
      this.send('position', { x: this.at.x, y: this.at.y, z: this.at.z, flags: this.flags })
    }
    this.send('tick_end')
  }

  selfId () { return this.id }
  gameMode () { return this.mode }
  dead () { return this.health <= 0 || Boolean(this.waiting) }
  position () { return { x: this.at.x, y: this.at.y, z: this.at.z } }

  block (pos) {
    const { world } = this
    const column = world.columns.get(chunk(pos))
    if (!column || pos.y < world.minY || pos.y >= world.minY + world.height) return null
    const state = world.changes.get(key(pos)) ?? column(pos.x & 15, pos.y - world.minY, pos.z & 15)
    const name = world.blocks[state] ?? null
    return { state, name, air: AIR.has(name) }
  }

  show (pos, state) {
    this.world.changes.set(key(pos), state)
    if (!this.predictions.has(pos)) for (const w of this.watchers) if (key(w.pos) === key(pos)) w.fn(this.block(pos))
  }

  watchBlock (pos, fn) {
    const watcher = { pos, fn }
    this.watchers.add(watcher)
    return () => this.watchers.delete(watcher)
  }

  /** Whether the client reads what arrives. What came meanwhile is read, in order, once it does again. */
  listen (on) { on ? this.client.socket.resume() : this.client.socket.pause() }
  slots () { return this.inventory.slice(0, 46) }

  /** Puts a stack in a slot of the player's own, as the game does when it moves one in creative mode. */
  lay (slot, raw) { this.inventory[slot] = raw ?? EMPTY }
  cursor () { return isEmpty(this.carried) ? null : this.carried }
  held () { return this.quickBar }
  food () { return this.foodLevel }

  async select (n) {
    this.quickBar = n
    this.send('held_item_slot', { slotId: n })
    await sleep(100)
  }

  digMs (pos) {
    const id = this.inventory[36 + this.quickBar]?.itemId
    const tool = /_(axe|pickaxe|shovel|hoe)$/.exec(this.itemNames.get(id) ?? '')?.[1]
    return breakMs(this.blockRows.get(this.block(pos).name), tool, id, this.haste)
  }

  action (status, pos, face, sequence = 0) {
    const packet = { status, location: pos, face, sequence }
    this.packets.push({ at: Date.now(), way: 'C>S', name: 'block_dig', data: packet })
    this.send('block_dig', packet)
  }

  wave () { this.send(this.swing, { hand: 'main_hand' }) }

  /** Start, a swing each tick, the finish, and the client's own removal. */
  async dig (pos, { face = 1, ms }) {
    const status = digStatus(this.protocol)
    this.action(status.start, pos, face, ++this.serial)
    this.wave()
    if (ms > 0) {
      const end = Date.now() + ms
      while (Date.now() < end) {
        await sleep(Math.min(50, Math.max(1, end - Date.now())))
        this.alive()
        this.wave()
      }
      this.action(status.stop, pos, face, ++this.serial)
    }
    this.predictions.predict(pos, 0, this.serial)
  }

  async punch (pos, face) {
    const status = digStatus(this.protocol)
    this.action(status.start, pos, face, ++this.serial)
    this.wave()
    await sleep(50)
    this.action(status.abort, pos, face)
  }

  dropHeld (all) {
    const status = digStatus(this.protocol)
    this.action(all ? status.dropAll : status.drop, { x: 0, y: 0, z: 0 }, 0)
    const slot = 36 + this.quickBar
    const stack = this.inventory[slot]
    if (!isEmpty(stack)) this.inventory[slot] = all || stack.itemCount === 1 ? EMPTY : { ...stack, itemCount: stack.itemCount - 1 }
  }

  /** The open window (menu.js), or null for none but the player's own. */
  get screen () { return this.screens.current }

  /** A click in `screen`, or in the player's own window. */
  async clickAs (slot, button, mode, screen = null, next = null) {
    next ??= screen ? predictIn(screen, this.carried, slot, button, mode) : predictClick(this.inventory, this.carried, slot, button, mode)
    for (const [n, stack] of Object.entries(next.slots)) {
      if (screen) screen.write(Number(n), stack)
      else this.inventory[n] = stack ?? EMPTY
    }
    this.carried = next.cursor ?? EMPTY
    const checked = tellable(this.protocol, [this.carried, ...Object.values(next.slots)])
    this.write('window_click', {
      windowId: screen?.id ?? 0, stateId: checked ? screen?.stateId ?? this.stateId : -1, slot, mouseButton: button, mode,
      changedSlots: Object.entries(next.slots).map(([n, stack]) => ({ location: Number(n), item: hashed(stack) })),
      cursorItem: hashed(this.carried)
    })
  }

  drag (slots, button, screen) {
    const next = predictDrag(screen, this.carried, slots, button)
    const clicks = dragClicks(slots, button)
    clicks.forEach(([slot, b], n) => this.clickAs(slot, b, 5, screen, n === clicks.length - 1 ? next : { slots: {}, cursor: this.carried }))
  }

  write (name, fields) {
    this.packets.push({ at: Date.now(), way: 'C>S', name, data: fields })
    this.send(name, fields)
  }

  useItem () { this.send('use_item', { hand: 'main_hand', sequence: ++this.serial, rotation: { x: this.at.yaw, y: this.at.pitch } }) }
  /** What the game sends for one hand of a right click: on the block at `pos`, or in the air without it. */
  press (hand, pos, face = 1) {
    const base = { hand: ['main_hand', 'off_hand'][hand], sequence: ++this.serial }
    if (!pos) return this.write('use_item', { ...base, rotation: { x: this.at.yaw, y: this.at.pitch } })
    this.write('block_place', { ...base, location: pos, direction: face, cursorX: 0.5, cursorY: 1, cursorZ: 0.5, insideBlock: false, worldBorderHit: false })
  }
  /** Takes one off the stack in `slot`, as the game does at once when it puts a block down or throws. */
  takeOne (slot) { this.inventory[slot] = { ...this.inventory[slot], itemCount: this.inventory[slot].itemCount - 1 } }
  /** Lets go of the use button. */
  letGo () { this.action(digStatus(this.protocol).letGo, { x: 0, y: 0, z: 0 }, 0) }
  useOtherHand (pos, face) {
    this.send('block_place', {
      hand: 'off_hand', location: pos, direction: face, cursorX: 0.5, cursorY: 0.5, cursorZ: face === 2 ? 0 : 0.5,
      insideBlock: false, worldBorderHit: false, sequence: ++this.serial
    })
    this.send('use_item', { hand: 'off_hand', sequence: ++this.serial, rotation: { x: this.at.yaw, y: this.at.pitch } })
  }

  swapHands () { this.action(digStatus(this.protocol).swap, { x: 0, y: 0, z: 0 }, 0) }

  async use (pos, face = 1, point = null) {
    const normal = point ? [point.x, point.y, point.z] : [[0.5, 0, 0.5], [0.5, 1, 0.5], [0.5, 0.5, 0], [0.5, 0.5, 1], [0, 0.5, 0.5], [1, 0.5, 0.5]][face]
    this.send('block_place', {
      hand: 'main_hand', location: pos, direction: face, cursorX: normal[0], cursorY: normal[1], cursorZ: normal[2],
      insideBlock: false, worldBorderHit: false, sequence: ++this.serial
    })
    this.wave()
  }

  entityAt (pos, within = 1.5, only = null) {
    const near = [...this.world.mobs.values()].filter(m => only ? m.kind?.name === only : m.kind?.name !== 'item')
      .map(m => ({ id: m.entityId, d: Math.hypot(m.x - pos.x, m.y - pos.y, m.z - pos.z) })).filter(m => m.d < within).sort((a, b) => a.d - b.d)
    return near[0]?.id ?? null
  }

  /** What the client has entity `id` as. */
  mobName (id) { return this.world.mobs.get(id)?.kind?.name }

  async useEntity (id, sneaking = false) {
    this.send('use_entity', { target: id, hand: 'main_hand', location: { x: 0, y: 1, z: 0 }, sneaking })
    this.wave()
  }

  closeWindow () {
    if (!this.screen) return
    this.write('close_window', { windowId: this.screen.id })
    this.screens.current = null
    this.carried = EMPTY
  }

  click (slot, button = 0) { return this.clickAs(slot, button, 0) }
  swap (slot, n) { return this.clickAs(slot, n, 2) }
  /** Closes the player's own window, and any other that is still open. */
  closeInventory () {
    this.closeWindow()
    this.send('close_window', { windowId: 0 })
  }

  items () {
    return [...this.world.mobs.values()].filter(m => m.kind?.name === 'item').map(m => ({
      id: m.entityId, position: { x: m.x, y: m.y, z: m.z }, stack: m.metadata.get('item') ?? null
    }))
  }

  hasEntity (id) { return this.world.mobs.has(id) }

  async walkTo (x, z, done = () => false, timeoutMs = 6000, { run = false } = {}) {
    const deadline = Date.now() + timeoutMs
    while (!done() && Date.now() < deadline) {
      this.alive()
      const dx = x - this.at.x
      const dz = z - this.at.z
      const far = Math.hypot(dx, dz)
      if (far < 0.3) break
      const step = Math.min(run ? 0.28 : 0.2, far) / far
      this.move = { x: this.at.x + dx * step, z: this.at.z + dz * step, yaw: Math.atan2(-dx, dz) * 180 / Math.PI }
      await sleep(run ? 50 : 55)
    }
    await sleep(100)
  }

  /** While on, the caller moves the player with `soar`, a whole tick each: the game takes one position a tick. */
  inAir (on) { this.move = null; this.soaring = on }

  /** One tick's move to `p`, looking as it says in degrees. */
  soar (p, onGround = false) {
    this.at = { ...this.at, ...p }
    this.send('position_look', { ...this.at, flags: { onGround, hasHorizontalCollision: false } })
    this.send('tick_end')
  }

  /** Jumps, and calls `falling` with the height above the ground on every tick of the way down. */
  jump (falling) { return this.fall(falling, 0.42) }

  /** Falls to the ground, from wherever the player is, and calls `falling` as `jump` does. */
  async fall (falling, speed = 0) {
    let floor = Math.floor(this.at.y)
    while (floor > -80 && !this.solid(floor - 1)) floor--
    for (let v = speed; ; v = (v - 0.08) * 0.98) {
      this.alive()
      const y = Math.max(floor, this.at.y + v)
      this.move = { y, air: y > floor }
      while (this.move) await sleep(5)
      if (y === floor) return
      if (v < 0) await falling(y - floor)
    }
  }

  solid (y) { const b = this.block({ x: Math.floor(this.at.x), y, z: Math.floor(this.at.z) }); return Boolean(b && !b.air) }

  async place (against, face = 1) {
    this.send('block_place', {
      hand: 'main_hand', location: against, direction: face, cursorX: 0.5, cursorY: 1, cursorZ: 0.5,
      insideBlock: false, worldBorderHit: false, sequence: ++this.serial
    })
    this.wave()
  }

  /** Holds the use button until the server says the item is finished, for up to three seconds. */
  async eat () {
    const slot = 36 + this.quickBar
    const before = this.inventory[slot]?.itemCount
    this.send('use_item', { hand: 'main_hand', sequence: ++this.serial, rotation: { x: this.at.yaw, y: this.at.pitch } })
    for (const deadline = Date.now() + 3000; this.inventory[slot]?.itemCount === before;) {
      this.alive()
      if (Date.now() > deadline) throw new Error('eating did not finish within 3 s')
      await sleep(50)
    }
  }

  async quit () {
    clearInterval(this.timer)
    if (this.ended) return
    this.client.leaving = true
    this.client.socket.end()
    await Promise.race([this.client.closed, sleep(3000)])
  }
}

/** The numbers of the player actions. 26.3 put one in after the first (docs/steps/notes/s776_777.md). */
export function digStatus (protocol) {
  return protocol >= 777
    ? { start: 0, abort: 2, stop: 3, dropAll: 4, drop: 5, letGo: 6, swap: protocol >= 778 ? 8 : 7, stab: protocol >= 778 ? 9 : 8 }
    : { start: 0, abort: 1, stop: 2, dropAll: 3, drop: 4, letGo: 5, swap: 6, stab: 7 }
}

// A synced position is a point, or in the newest version a path whose last point counts.
export function endOf (path) {
  if (path?.type !== 'stepped') return path?.path
  // 26.3 has the steps alone, and 26.4 a flag before them.
  return (path.path.steps ?? path.path).at(-1)?.position
}
