// A survival client on mineflayer. Positions in and out are the server's; the 64-block lift of
// 1.16.5 and older stays in here. mineflayer supplies the connection, the chunks and the walking.
// The digging, dropping and placing packets are written out here, in the order that version's own
// client sends them, so a stage does not depend on what mineflayer happens to do.
import { createRequire } from 'node:module'
import { setTimeout as sleep } from 'node:timers/promises'
import { correctPackets, droppedItem, entityName, prepareRegistry, signChat, traceClient, watchParser } from '../bot.js'
import { clientLibrary, loadVersion } from '../versions.js'
import { consoleLiftFor } from '../lift.js'
import { predictClick } from './clicks.js'
import { blockNames } from './compare.js'
import { OwnScreen, Screens, craftsItself, dragClicks, localResult, predictDrag, predictIn } from './menu.js'
import { hashed } from './checksum.js'
import { isEmpty, tellable } from './items.js'
import { total } from './player.js'
import { BlockPredictions } from './predictions.js'
import { RecipeBook } from './recipe-book.js'
import { shownText } from './text.js'

const require = createRequire(import.meta.url)
const mineflayer = require('mineflayer')
const { Vec3 } = require('vec3')

// Facts about the real clients that mineflayer does not model (docs/steps/notes/s393_401.md and
// the 1.8 and 1.9 clients' slot handling).
export const predictsDrop = protocol => protocol >= 401
export const readsWindowMinusTwo = protocol => protocol >= 107

const AIR = new Set(['air', 'cave_air', 'void_air'])

/** What mining fatigue IV leaves of the speed of a dig. */
const SLOWEST = 0.00081

/**
 * How long a dig takes at `speed` of a block that breaks at one click without it. mineflayer says of such a block only that, not by
 * how much. `slowest` asks it with mining fatigue IV, which tells.
 */
export function pastOneClick (speed, slowest) {
  const perTick = 50 / slowest() / SLOWEST * speed
  return perTick >= 1 ? 0 : Math.ceil(1 / perTick - 0.01) * 50
}

/** The window slot of a player inventory index, as window -2 uses it. */
export function inventoryIndexToWindow (n) {
  if (n <= 8) return n + 36
  if (n >= 36 && n <= 39) return 44 - n
  return n === 40 ? 45 : n
}

// From 1.21.2 a client ends each tick with a packet and moves at most once in it; the server kicks
// for a second move. After a respawn mineflayer answers the teleport late and moves again at once.
function onePerTick (client) {
  const write = client.write
  let moved = false
  client.write = function (name, params) {
    if (name === 'tick_end') moved = false
    else if (/^(?:position|position_look|look|flying)$/.test(name)) {
      if (moved) return
      moved = true
    }
    return write.call(this, name, params)
  }
}

// Keeps the last move that was sent, for `press`.
function remembersMove (client) {
  const write = client.write
  client.write = function (name, params) {
    if (/^(?:position|position_look|look)$/.test(name)) client.lastMove = { ...client.lastMove, ...params }
    return write.call(this, name, params)
  }
}

// 1.21.2 and 1.21.3 answer a teleport with the move first and the confirmation behind it. mineflayer
// sends every version's in the order the others have.
export function confirmsLast (client) {
  const write = client.write
  let confirmation = null
  client.write = function (name, params) {
    if (name === 'teleport_confirm') {
      confirmation = params
      return
    }
    const waiting = confirmation
    confirmation = null
    if (waiting && name !== 'position_look') write.call(this, 'teleport_confirm', waiting)
    const answer = write.call(this, name, params)
    if (waiting && name === 'position_look') write.call(this, 'teleport_confirm', waiting)
    return answer
  }
}

// A client answers a transaction only when the server refused the click. mineflayer also answers
// every one for a click it did not make itself.
function quietTransactions (client) {
  const write = client.write
  let accepted = false
  client.prependListener('transaction', p => { accepted = p.accepted })
  client.write = function (name, params) {
    if (name === 'transaction' && accepted) return
    return write.call(this, name, params)
  }
}

// mineflayer's own idea of an open window is not used: it takes no window it has no layout for and
// copies slots around as it closes one. Screens follows them instead.
const WINDOW = /^(?:open_window|open_horse_window|close_window|craft_progress_bar|trade_list)$/
const hidden = (name, p) => WINDOW.test(name) || (/^(?:window_items|set_slot)$/.test(name) && p.windowId > 0)

export class MineflayerDriver {
  /** `account` is `{ id, keys }` for a player who signs what they say. */
  constructor ({ port, protocol, username, trace, report, log, account = null }) {
    Object.assign(this, { port, protocol, username, trace, report, log, account })
    this.lift = consoleLiftFor('calcite', protocol)
    this.texts = []
    this.collects = []
    this.packets = []
    /** The stacks in the hand each time the client opened a book. */
    this.read = []
    this.clicks = 0
    this.stateId = 0
    this.recipes = null
    this.book = new RecipeBook(protocol)
    // How often the server has put the player somewhere.
    this.moved = 0
    this.ended = null
  }

  async connect (timeoutMs = 20000) {
    const { protocol, report } = this
    const lib = clientLibrary(protocol)
    const options = {
      host: '127.0.0.1',
      port: this.port,
      username: this.username,
      version: lib.version,
      auth: 'offline',
      hideErrors: true,
      checkTimeoutInterval: 60000,
      // It says yes by itself to a pack that is offered in the configuration phase. Whoever joins with a pack about answers it (`takePacks`).
      plugins: { resource_pack: false }
    }
    const bot = this.bot = mineflayer.createBot(options)
    prepareRegistry(bot.registry, protocol)
    if (lib.derived) options.protocolVersion = lib.announce
    this.Item = require('prismarine-item')(bot.registry)
    const client = this.wire = bot._client
    correctPackets(client, protocol)
    if (this.account) signChat(client, this.account.id, this.account.keys)
    let versionData = null
    try { versionData = loadVersion(protocol) } catch {}
    const watch = state => watchParser(client.deserializer, { versionData, state }, report.parseErrors)
    watch(client.state)
    client.on('state', watch)
    traceClient(client, this.trace, report)
    if (protocol >= 768) onePerTick(client)
    remembersMove(client)
    if (protocol === 768) confirmsLast(client)
    if (protocol <= 754) quietTransactions(client)
    const emit = client.emit
    if (protocol >= 759) {
      this.predictions = new BlockPredictions(p => bot.blockAt(p)?.stateId, (p, state) => bot._updateBlockState(p, state))
    }
    const { predictions } = this
    const own = { get: n => { const s = bot.inventory.slots[n]; return s ? this.Item.toNotch(s) : null }, set: (n, raw) => bot.inventory.updateSlot(n, this.stack(raw)) }
    const screens = this.screens = new Screens(protocol, own)
    this.mine = new OwnScreen(protocol, own, () => this.stateId)
    const recraft = () => this.recraft()
    client.emit = function (event, ...args) {
      try {
        if (hidden(event, args[0]) || screens.ignores(event, args[0])) return true
        const answer = emit.call(this, event, ...args)
        if ((event === 'window_items' || event === 'set_slot') && args[0].windowId === 0) recraft()
        if (event === 'block_change' || event === 'multi_block_change') predictions?.settle(event, args[0])
        if (event === 'acknowledge_player_digging') predictions?.acknowledge(args[0].sequenceId)
        return answer
      } catch (e) {
        report.handlerErrors.push({ event, error: e.message })
        return true
      }
    }
    client.on('error', e => this.log(`client error: ${e.message}`))
    bot.on('error', e => { if (!/ECONN|EPIPE/.test(e.message)) report.handlerErrors.push({ event: 'bot error', error: e.message }) })
    bot.on('kicked', reason => { this.ended = `kicked: ${typeof reason === 'string' ? reason : JSON.stringify(reason)}` })
    bot.on('end', reason => { this.ended ??= `connection ended: ${reason}` })
    client.on('packet', (data, meta) => this.observe(meta.name, data))
    let timer
    await Promise.race([
      new Promise(resolve => bot.once('spawn', resolve)),
      new Promise((_resolve, reject) => bot.once('end', () => reject(new Error(this.ended)))),
      new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error(`no spawn within ${timeoutMs} ms`)), timeoutMs) })
    ]).finally(() => clearTimeout(timer))
    await bot.waitForChunksToLoad()
  }

  observe (name, data) {
    // The data of 1.20.6 and 1.21.1 reads the window as unsigned, so -1, the cursor, came as 255.
    if (name === 'set_slot' && data.windowId > 127) data = { ...data, windowId: data.windowId - 256 }
    for (const t of shownText(name, data)) this.texts.push(t)
    if (name === 'declare_recipes') this.recipes = data
    this.book.observe(name, data)
    if (name === 'open_book' || (name === 'custom_payload' && /^(?:MC\|BOpen|minecraft:book_open)$/.test(data.channel))) this.read.push(this.slots()[36 + this.held()])
    if (name === 'position') this.moved++
    if (name === 'collect') this.collects.push({ item: data.collectedEntityId, collector: data.collectorEntityId, count: data.pickupItemCount ?? null })
    if (/^(block_change|multi_block_change|acknowledge_player_digging|set_slot|set_player_inventory|window_items|set_cursor_item|transaction|collect|open_window|open_horse_window|close_window|craft_progress_bar|trade_list)$/.test(name)) {
      this.packets.push({ at: Date.now(), way: 'S>C', name, data })
    }
    if ((name === 'set_slot' || name === 'window_items') && data.windowId === 0 && data.stateId !== undefined) this.stateId = data.stateId
    if (this.screens.observe(name, data) === 'closed') this.setCursor(null)
    if (name === 'custom_payload' && /^(?:MC\|TrList|minecraft:trader_list)$/.test(data.channel) && this.screen) this.screen.trades = this.offers(data.data)
    // Slot updates mineflayer drops although the real client applies them.
    if (name === 'set_slot' && data.windowId === -2 && readsWindowMinusTwo(this.protocol)) {
      this.bot._setSlot(inventoryIndexToWindow(data.slot), this.Item.fromNotch(data.item))
    }
    if (name === 'set_slot' && data.windowId === -1) this.setCursor(data.item)
    if (name === 'set_cursor_item') this.setCursor(data.contents)
    if (name === 'window_items' && data.windowId === this.screen?.id && data.carriedItem !== undefined) this.setCursor(data.carriedItem)
  }

  alive () { if (this.ended) throw new Error(this.ended) }
  /** The open window (menu.js), or null for none but the player's own. */
  get screen () { return this.screens.current }
  stack (raw) { return isEmpty(raw) ? null : this.Item.fromNotch(raw) }
  /** mineflayer's window that has the cursor's stack: always the player's own (see `hidden`). */
  window () { return this.bot.inventory }
  setCursor (raw) { this.bot.inventory.selectedItem = this.stack(raw) }
  selfId () { return this.bot.entity.id }
  gameMode () { return this.bot.game.gameMode }
  dead () { return !this.bot.isAlive }
  toClient (p) { return new Vec3(p.x, p.y + this.lift, p.z) }
  position () { const p = this.bot.entity.position; return { x: p.x, y: p.y - this.lift, z: p.z } }

  block (pos) {
    const block = this.bot.blockAt(this.toClient(pos))
    if (!block) return null
    const known = blockNames(this.protocol).states.get(block.stateId)
    const name = known?.name ?? block.name
    return { state: block.stateId, name, air: AIR.has(block.name) || AIR.has(name) }
  }

  /** Calls `fn(name)` for every change the client makes to its block there; returns the undo. */
  watchBlock (pos, fn) {
    const event = `blockUpdate:${this.toClient(pos)}`
    const on = () => { const b = this.block(pos); if (b && !this.predictions?.has(this.toClient(pos))) fn(b) }
    this.bot.on(event, on)
    return () => this.bot.off(event, on)
  }

  /** Puts a stack in a slot of the player's own, as the game does when it moves one in creative mode. */
  lay (slot, raw) { this.bot.inventory.updateSlot(slot, this.stack(raw)) }

  /** Whether the client reads what arrives. What came meanwhile is read, in order, once it does again. */
  listen (on) { const { socket } = this.bot._client; on ? socket.resume() : socket.pause() }
  slots () { return this.bot.inventory.slots.slice(0, 46).concat(Array(46).fill(null)).slice(0, 46).map(s => s ? this.Item.toNotch(s) : null) }
  cursor () { const s = this.bot.inventory.selectedItem; return s ? this.Item.toNotch(s) : null }
  held () { return this.bot.quickBarSlot }

  async select (n) {
    this.bot.setQuickBarSlot(n)
    await sleep(100)
  }

  /** How long the game would dig at the block from now on, in milliseconds: 0 if it breaks at one click. */
  digMs (pos) {
    const { bot } = this
    const block = bot.blockAt(this.toClient(pos))
    const [ms, speed] = [bot.digTime(block), this.breakSpeed()]
    if (ms > 0 || speed >= 1 || !block.hardness) return ms / speed
    return pastOneClick(speed, () => {
      const { effects } = bot.entity
      const { id } = bot.registry.effectsByName.MiningFatigue
      bot.entity.effects = { ...effects, [id]: { id, amplifier: 3 } }
      try { return bot.digTime(block) } finally { bot.entity.effects = effects }
    })
  }

  /** What the attribute `block_break_speed` (1.20.5 and newer) comes to. mineflayer leaves it out of its digging time. */
  breakSpeed () {
    const own = Object.entries(this.bot.entity.attributes ?? {}).find(([name]) => name.endsWith('block_break_speed'))
    return own ? total(own[1]) : 1
  }

  sequence () { return this.bot._nextSequence() }

  action (status, pos, face, sequence = 0) {
    const packet = { status, location: pos, face, sequence }
    this.packets.push({ at: Date.now(), way: 'C>S', name: 'block_dig', data: packet })
    this.wire.write('block_dig', packet)
  }

  lookAt (pos, dy = 0.5) { return this.bot.lookAt(this.toClient(pos).offset(0.5, dy, 0.5), true) }

  /** Turns to a point of the world at once. */
  lookAtPoint (p) { return this.bot.lookAt(this.toClient(p), true) }

  /**
   * Digs as a client does: start, a swing each tick, then the finish and its own removal. The game adds up its
   * progress tick by tick, so an effect that comes during the dig counts from then on.
   */
  async dig (pos, { face = 1, ms }) {
    const at = this.toClient(pos)
    await this.lookAt(pos)
    let sequence = this.sequence()
    this.action(0, at, face, sequence)
    this.bot.swingArm()
    if (ms > 0) {
      const first = this.digMs(pos)
      let last = Date.now()
      for (let left = ms; left > 0;) {
        const now = this.digMs(pos)
        const speed = first > 0 && now > 0 && Number.isFinite(first / now) ? first / now : 1
        await sleep(Math.min(50, Math.max(1, left / speed)))
        left -= (Date.now() - last) * speed
        last = Date.now()
        this.alive()
        this.bot.swingArm()
      }
      sequence = this.sequence()
      this.action(2, at, face, sequence)
    }
    if (this.predictions) this.predictions.predict(at, 0, sequence)
    else this.bot._updateBlockState(at, 0)
  }

  /** One punch, let go at once. Nothing is removed locally. */
  async punch (pos, face) {
    const at = this.toClient(pos)
    await this.lookAt(pos, face === 1 ? 1 : 0.5)
    this.action(0, at, face, this.sequence())
    this.bot.swingArm()
    await sleep(50)
    this.action(1, at, face)
  }

  /** The drop key, for one item or the whole stack. */
  dropHeld (all) {
    this.action(all ? 3 : 4, new Vec3(0, 0, 0), 0)
    if (!predictsDrop(this.protocol)) return
    const slot = 36 + this.held()
    const stack = this.bot.inventory.slots[slot]
    if (!stack) return
    const left = all ? 0 : stack.count - 1
    if (left > 0) stack.count = left
    this.bot.inventory.updateSlot(slot, left > 0 ? stack : null)
  }

  /** A left (0) or right (1) click in the player's own window; slot -999 is outside it. */
  async click (slot, button = 0) { this.clickAs(slot, button, 0) }

  /** The number key for hotbar slot `n` with the pointer over `slot`. */
  async swap (slot, n) { this.clickAs(slot, n, 2) }

  /**
   * A click in `screen`, or in the player's own window. mineflayer shows a click of 1.16.5 and older
   * only once the server has answered it. The real client shows it at once and sends the next one
   * without waiting.
   */
  clickAs (slot, button, mode, screen = null, next = null) {
    const { protocol, Item, bot } = this
    const before = screen ? screen.view() : this.slots()
    next ??= screen ? predictIn(screen, this.cursor(), slot, button, mode) : predictClick(before, this.cursor(), slot, button, mode)
    for (const [n, stack] of Object.entries(next.slots)) {
      if (screen) screen.write(Number(n), stack)
      else bot.inventory.updateSlot(Number(n), this.stack(stack))
    }
    this.setCursor(next.cursor)
    if (!screen || screen === this.mine) this.recraft()
    const wire = stack => stack ?? Item.toNotch(null)
    const packet = { windowId: screen?.id ?? 0, slot, mouseButton: button, mode }
    if (protocol <= 754) {
      // The stack the click found. Of a shift click a game reports it if any of it went, from 1.12 on only if some is left.
      const reports = mode === 0 ? slot >= 0 : mode === 1 && slot in next.slots && (protocol < 335 || next.slots[slot])
      Object.assign(packet, { action: ++this.clicks, item: wire(reports ? before[slot] : null) })
    } else {
      const say = protocol < 770 ? wire : hashed
      packet.changedSlots = Object.entries(next.slots).map(([n, stack]) => ({ location: Number(n), item: say(stack) }))
      packet.cursorItem = say(next.cursor)
      if (protocol >= 756) packet.stateId = tellable(protocol, [next.cursor, ...Object.values(next.slots)]) ? screen?.stateId ?? this.stateId : -1
    }
    this.write('window_click', packet)
  }

  /** Drags the stack on the cursor over `slots`: a share each (button 0) or one each (button 1). */
  drag (slots, button, screen) {
    const next = predictDrag(screen, this.cursor(), slots, button)
    const clicks = dragClicks(slots, button)
    clicks.forEach(([slot, b], n) => this.clickAs(slot, b, 5, screen, n === clicks.length - 1 ? next : { slots: {}, cursor: this.cursor() }))
  }

  /** What the game puts in the hotbar for a middle click on its block at `pos`, or null if that has no item of its name. */
  pick (pos) {
    const block = this.bot.blockAt(this.toClient(pos))
    const item = block && this.bot.registry.itemsByName[block.name]
    if (!item) return null
    // Up to 1.12.2 an item has the block's data, but for how it lies (`Block.damageDropped`).
    const turns = /(?:log2?|slab\d?|leaves2?)$/.test(block.name)
    const data = this.protocol >= 393 || /(?:stairs|fence|chest|furnace)$/.test(block.name) ? 0 : turns ? block.metadata & (/slab/.test(block.name) ? 7 : 3) : block.metadata
    return this.Item.toNotch(new this.Item(item.id, 1, data))
  }

  /** The result a client before 1.12 works out for the 2x2 grid whenever a slot of it is set. */
  recraft () {
    if (!craftsItself(this.protocol)) return
    this.bot.inventory.updateSlot(0, this.stack(localResult(this.protocol, this.slots().slice(1, 5), 2)))
  }

  write (name, fields) {
    this.packets.push({ at: Date.now(), way: 'C>S', name, data: fields })
    this.wire.write(name, fields)
  }

  /** Uses the held item on nothing. */
  useItem () {
    this.placeBeforeUse()
    this.bot.activateItem()
  }

  /** From 1.17 to 1.20.6 the game says where the player is and looks before each use (`MultiPlayerGameMode.useItem`). */
  placeBeforeUse () {
    if (this.protocol < 755 || this.protocol > 766) return
    const { position: { x, y, z }, yaw, pitch, onGround } = this.bot.entity
    this.write('position_look', { x, y, z, yaw: 180 - yaw * 180 / Math.PI, pitch: -pitch * 180 / Math.PI, onGround })
  }

  /** What the game goes on with when the main hand did nothing: the other hand on the block, and then by itself. */
  useOtherHand (pos, face) {
    const [x, z] = [0.5, face === 2 ? 0 : 0.5]
    const unit = this.protocol < 315 ? 16 : 1
    this.write('block_place', {
      location: this.toClient(pos), direction: face, hand: 1, cursorX: x * unit, cursorY: 0.5 * unit, cursorZ: z * unit,
      insideBlock: false, worldBorderHit: false, sequence: this.sequence()
    })
    this.placeBeforeUse()
    this.write('use_item', { hand: 1, sequence: this.sequence(), rotation: { x: 0, y: 0 } })
  }

  /**
   * What the game sends for one hand of a right click (from 1.9): on the block at `pos`, or in the air without it.
   * From 1.17 to 1.20.6 it says where it is right before each use in the air.
   */
  press (hand, pos, face = 1, { place = this.wire.lastMove } = {}) {
    const sequence = this.protocol >= 759 ? this.sequence() : 0
    if (!pos) {
      if (this.protocol >= 755 && this.protocol <= 766) this.write('position_look', { ...place })
      return this.write('use_item', { hand, sequence, rotation: { x: 0, y: 0 } })
    }
    const [side, top] = this.protocol < 315 ? [8, 16] : [0.5, 1]
    this.write('block_place', {
      hand, location: this.toClient(pos), direction: face, cursorX: side, cursorY: top, cursorZ: side,
      insideBlock: false, worldBorderHit: false, sequence
    })
  }

  /** Takes one off the stack in `slot`, as the game does at once when it puts a block down or throws. */
  takeOne (slot) { const s = this.bot.inventory.slots[slot]; if (--s.count < 1) this.bot.inventory.slots[slot] = null }

  /** Lets go of the use button. */
  letGo () { this.bot.deactivateItem() }

  /** The swap key, from 1.9: what is held goes to the off hand and back. */
  swapHands () { this.action(6, new Vec3(0, 0, 0), 0) }

  /** Uses a block with the held item. `face` is the side clicked, `point` where in the block, or its middle. */
  async use (pos, face = 1, point = null) {
    const normal = [new Vec3(0, -1, 0), new Vec3(0, 1, 0), new Vec3(0, 0, -1), new Vec3(0, 0, 1), new Vec3(-1, 0, 0), new Vec3(1, 0, 0)][face]
    await this.bot.activateBlock(this.bot.blockAt(this.toClient(pos)), normal, point ? new Vec3(point.x, point.y, point.z) : undefined)
  }

  /** The ID of the entity nearest to `pos`, items and the player left out. `only` is a type it has to be. */
  entityAt (pos, within = 1.5, only = null) {
    const at = this.toClient(pos)
    const near = Object.values(this.bot.entities).filter(e => e !== this.bot.entity && (only ? entityName(e.name) === only : entityName(e.name) !== 'item'))
      .map(e => ({ id: e.id, d: e.position.distanceTo(at) })).filter(e => e.d < within).sort((a, b) => a.d - b.d)
    return near[0]?.id ?? null
  }

  /** What the client has entity `id` as. */
  mobName (id) { return entityName(this.bot.entities[id]?.name) }

  async useEntity (id, sneaking = false) {
    // As mineflayer's activateEntity, which always says that nobody sneaks. 1.16 and newer say it in this packet.
    const at = this.bot.entities[id].position.offset(0, 1, 0)
    await this.bot.lookAt(at, false)
    this.write('use_entity', { target: id, mouse: 0, sneaking, hand: 0, location: at.scaled(0) })
  }

  /** Closes the open window as the client does: at once, with nothing left on the cursor. */
  closeWindow () {
    if (!this.screen) return
    this.write('close_window', { windowId: this.screen.id })
    this.screens.current = null
    this.setCursor(null)
  }

  // The plugin message older clients get a merchant's offers in.
  offers (data) {
    const { proto } = this.wire.deserializer
    let at = 5
    const slot = () => { const r = proto.read(data, at, 'slot', {}); at += r.size; return r.value }
    return Array.from({ length: data[4] }, () => {
      const trade = { inputItem1: slot(), outputItem: slot(), inputItem2: null }
      if (data[at++]) trade.inputItem2 = slot()
      trade.tradeDisabled = Boolean(data[at++])
      trade.nbTradeUses = data.readInt32BE(at)
      trade.maximumNbTradeUses = data.readInt32BE(at + 4)
      at += 8
      return trade
    })
  }

  food () { return this.bot.food }

  /** Closes the player's own window, and any other that is still open. */
  closeInventory () {
    this.closeWindow()
    this.wire.write('close_window', { windowId: 0 })
    // A game drops what is at the cursor.
    this.setCursor(null)
  }

  /** Item entities the client has, with their wire stacks. */
  items () {
    return Object.values(this.bot.entities).filter(e => entityName(e.name) === 'item').map(e => {
      const stack = droppedItem(e, this.bot.registry, this.protocol)
      const p = e.position
      return { id: e.id, position: { x: p.x, y: p.y - this.lift, z: p.z }, stack: stack ? this.Item.toNotch(stack) : null }
    })
  }

  hasEntity (id) { return Boolean(this.bot.entities[id]) }

  /** Walks in a straight line until `done()` or within 0.3 blocks of the target's column. */
  async walkTo (x, z, done = () => false, timeoutMs = 6000, { run = false } = {}) {
    const deadline = Date.now() + timeoutMs
    try {
      while (!done() && Date.now() < deadline) {
        this.alive()
        const p = this.bot.entity.position
        if (Math.hypot(p.x - x, p.z - z) < 0.3) break
        await this.bot.lookAt(new Vec3(x, p.y + 1.62, z), true)
        this.bot.setControlState('forward', true)
        this.bot.setControlState('sprint', run)
        await sleep(50)
      }
    } finally {
      this.bot.setControlState('forward', false)
      this.bot.setControlState('sprint', false)
    }
    await sleep(100)
  }

  /** While `on`, the caller moves the player with `soar`, and mineflayer's own physics rests. */
  inAir (on) {
    this.bot.entity.velocity.set(0, 0, 0)
    this.bot.physicsEnabled = !on
  }

  /** One tick's move to `p`, looking as it says in degrees. */
  soar (p, onGround = false) {
    const y = p.y + this.lift
    this.bot.entity.position.set(p.x, y, p.z)
    this.wire.write('position_look', { x: p.x, y, z: p.z, yaw: p.yaw, pitch: p.pitch, onGround, flags: { onGround, hasHorizontalCollision: false } })
  }

  /** Walks over land for `ms`, jumping at what is in the way and turning where that doesn't help. */
  async roam (yaw, ms, random = Math.random) {
    const { bot } = this
    let last = bot.entity.position.clone()
    try {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) {
        this.alive()
        const p = bot.entity.position
        if (p.distanceTo(last) < 0.5) yaw += 60 + random() * 120
        last = p.clone()
        const a = yaw * Math.PI / 180
        await bot.lookAt(new Vec3(p.x - Math.sin(a) * 10, p.y + 1.62, p.z + Math.cos(a) * 10), true)
        bot.setControlState('forward', true)
        bot.setControlState('jump', true)
      }
    } finally { bot.clearControlStates() }
  }

  /** Jumps, and calls `falling` with the height above the ground on every tick of the way down. */
  async jump (falling) {
    this.bot.setControlState('jump', true)
    await sleep(75)
    this.bot.setControlState('jump', false)
    await this.fall(falling)
  }

  /** Falls to the ground, from wherever the player is, and calls `falling` as `jump` does. */
  async fall (falling, timeoutMs = 5000) {
    const { entity } = this.bot
    const floor = () => { let y = Math.floor(entity.position.y); while (y > -80 && this.bot.blockAt(new Vec3(entity.position.x, y - 1, entity.position.z))?.boundingBox !== 'block') y--; return y }
    let last = entity.position.y
    let down = false
    for (const deadline = Date.now() + timeoutMs; Date.now() < deadline;) {
      await new Promise(resolve => this.bot.once('move', resolve))
      this.alive()
      const { y } = entity.position
      if (y < last) down = true
      if (down && entity.onGround) return
      if (down && y !== last) await falling(y - floor())
      last = y
    }
  }

  /** Uses the held item on the face of a block, then swings. */
  async place (against, face = 1) {
    const normal = [new Vec3(0, -1, 0), new Vec3(0, 1, 0), new Vec3(0, 0, -1), new Vec3(0, 0, 1), new Vec3(-1, 0, 0), new Vec3(1, 0, 0)][face]
    await this.bot._genericPlace(this.bot.blockAt(this.toClient(against)), normal, { swingArm: 'right', forceLook: true })
  }

  async eat () { await this.bot.consume() }

  /** mineflayer respawns by itself. */
  async respawn () {}

  async quit () {
    if (!this.bot || this.ended) return
    const closed = new Promise(resolve => this.bot.once('end', resolve))
    this.bot.quit('done')
    await Promise.race([closed, sleep(3000)])
  }
}
