// The window a client has open, from the packets it gets, and what the client shows after its own
// click in it before the server has answered. Works on wire stacks of any version. The clicks in
// the player's own window that the older stages use are in clicks.js.
import minecraftData from 'minecraft-data'
import { clientLibrary } from '../versions.js'
import { isEmpty, itemRegistry } from './items.js'
import { predictClick } from './clicks.js'
import { component, plainText } from './text.js'

const { stringify } = JSON

// The slots each menu has before the player's 36. A real client lays its window out by the type,
// not by what the server sends, so a longer list would throw in it. A lectern has no slots of the
// player's, and a crafter shows its result after them.
const SIZES = {
  generic_9x1: 9, generic_9x2: 18, generic_9x3: 27, generic_9x4: 36, generic_9x5: 45, generic_9x6: 54,
  generic_3x3: 9, crafter_3x3: 9, anvil: 3, beacon: 1, blast_furnace: 3, brewing_stand: 5, crafting: 10,
  enchantment: 2, furnace: 3, grindstone: 3, hopper: 5, lectern: 1, loom: 4, merchant: 3, shulker_box: 27,
  smithing: 4, smoker: 3, cartography_table: 3, stonecutter: 2, jukebox: 27
}
const RESULTS = {
  anvil: 2, blast_furnace: 2, crafting: 0, furnace: 2, grindstone: 2, loom: 3, merchant: 2, smithing: 3, smoker: 2,
  cartography_table: 2, stonecutter: 1, crafter_3x3: 45, inventory: 0
}
const STORAGE = /^(?:generic_|hopper$|shulker_box$)/

/** The menu registry of a client from 1.14, in its order (https://minecraft.wiki, Inventory). */
export function menuNames (protocol) {
  const names = ['generic_9x1', 'generic_9x2', 'generic_9x3', 'generic_9x4', 'generic_9x5', 'generic_9x6', 'generic_3x3']
  if (protocol >= 765) names.push('crafter_3x3')
  if (protocol >= 778) names.push('jukebox')
  names.push('anvil', 'beacon', 'blast_furnace', 'brewing_stand', 'crafting', 'enchantment', 'furnace', 'grindstone', 'hopper', 'lectern', 'loom', 'merchant', 'shulker_box')
  if (protocol >= 735) names.push(protocol === 762 ? 'legacy_smithing' : 'smithing')
  if (protocol === 762) names.push('smithing')
  return names.concat('smoker', 'cartography_table', 'stonecutter')
}

const LEGACY = {
  'minecraft:crafting_table': 'crafting', 'minecraft:enchanting_table': 'enchantment', 'minecraft:villager': 'merchant',
  'minecraft:dispenser': 'generic_3x3', 'minecraft:dropper': 'generic_3x3', EntityHorse: 'horse'
}

/** The menu and its slot count that an `open_window` or `open_horse_window` opens. */
export function menuOf (protocol, name, packet) {
  // Up to 1.20.4 the number is the horse's slots, in 1.20.5 and 1.20.6 those without its armor, and
  // from 1.21 the columns of its chest (ServerPlayer.openHorseInventory of 1.20.4, 1.20.6 and 1.21.1).
  if (name === 'open_horse_window') return { kind: 'horse', size: protocol >= 767 ? 2 + 3 * packet.nbSlots : packet.nbSlots + (protocol === 766 ? 1 : 0) }
  const type = packet.inventoryType
  if (protocol >= 477) {
    const kind = menuNames(protocol)[type] ?? null
    return { kind, size: (kind === 'smithing' && protocol < 762) || kind === 'legacy_smithing' ? 3 : SIZES[kind] ?? null }
  }
  if (type === 'EntityHorse') return { kind: 'horse', size: packet.slotCount }
  const kind = LEGACY[type] ?? type.replace(/^minecraft:/, '')
  if (kind === 'container' || kind === 'chest') return { kind: `generic_9x${packet.slotCount / 9}`, size: packet.slotCount }
  if (kind === 'brewing_stand') return { kind, size: protocol < 107 ? 4 : 5 }
  return { kind, size: SIZES[kind] ?? null }
}

/**
 * The open window. `own` is the driver's view of the player's own window, `{ get(n), set(n, raw) }`:
 * the last 36 slots of any window are slots 9 to 44 of that one.
 */
export class Screen {
  constructor (protocol, { id, kind, size, title, entity = null }, own) {
    Object.assign(this, { protocol, id, kind, size, title, entity, own })
    this.slots = Array(size ?? 0).fill(null)
    this.props = new Map()
    this.trades = null
    this.stateId = 0
    this.filled = false
    this.faults = []
  }

  get total () { return this.kind === 'lectern' ? 1 : this.size + (this.kind === 'crafter_3x3' ? 37 : 36) }
  /** The slot of the open window that shows slot `n` (9 to 44) of the player's own. */
  at (n) { return this.size + n - 9 }
  read (n) {
    const s = n < this.size || n >= this.size + 36 ? this.slots[n] : this.own.get(n - this.size + 9)
    return isEmpty(s) ? null : s
  }

  write (n, raw) {
    const stack = isEmpty(raw) ? null : raw
    if (n >= this.size && n < this.size + 36) return this.own.set(n - this.size + 9, stack)
    this.slots[n] = stack
    if (this.kind === 'crafting' && n > 0 && craftsItself(this.protocol)) this.slots[0] = localResult(this.protocol, this.slots.slice(1), 3)
  }

  view () { return Array.from({ length: this.total }, (_v, n) => this.read(n)) }

  /** Applies a packet for this window. */
  observe (name, p) {
    if (name === 'window_items') {
      if (p.items.length !== this.total) this.faults.push(`${this.kind} has ${this.total} slots, but the server sent ${p.items.length}`)
      p.items.slice(0, this.total).forEach((s, n) => this.write(n, s))
      this.filled = true
    }
    if (name === 'set_slot') {
      if (p.slot < 0 || p.slot >= this.total) this.faults.push(`${this.kind} has ${this.total} slots, but the server set slot ${p.slot}`)
      else this.write(p.slot, p.item)
    }
    if (p.stateId !== undefined) this.stateId = p.stateId
    if (name === 'craft_progress_bar') this.props.set(p.property, p.value)
    if (name === 'trade_list') this.trades = p.trades
  }

  text () { return plainText(component(this.title)) }
}

/** The player's own window as a Screen, for the clicks predictClick does not know. */
export class OwnScreen extends Screen {
  constructor (protocol, own, stateId) {
    super(protocol, { id: 0, kind: 'inventory', size: 9, title: '' }, own)
    Object.defineProperty(this, 'stateId', { get: stateId, set () {} })
  }

  get total () { return this.protocol >= 107 ? 46 : 45 }
  read (n) { const s = this.own.get(n); return isEmpty(s) ? null : s }
  write (n, raw) { this.own.set(n, isEmpty(raw) ? null : raw) }
}

/** Follows the open window for a driver. `current` is it or null, `opened` counts them. */
export class Screens {
  constructor (protocol, own) {
    Object.assign(this, { protocol, own, current: null, opened: 0, closedByServer: 0, faults: [] })
  }

  /** Whether a real client would drop this packet: it knows only its own window's and the open one's. */
  ignores (name, p) {
    if (name !== 'set_slot' && name !== 'window_items') return false
    // With another window open, only the hotbar of the player's own can be set.
    return p.windowId === 0 && name === 'set_slot' && this.current !== null && !(p.slot >= 36 && p.slot < 45)
  }

  observe (name, p) {
    if (name === 'open_window' || name === 'open_horse_window') {
      const menu = menuOf(this.protocol, name, p)
      if (menu.size == null) this.faults.push(`open_window with a type this client does not know: ${p.inventoryType}`)
      this.current = new Screen(this.protocol, { id: p.windowId, ...menu, title: p.windowTitle ?? '', entity: p.entityId }, this.own)
      this.opened++
      return
    }
    if (name === 'close_window') { this.closedByServer++; this.current = null; return 'closed' }
    if (name === 'respawn') { this.current = null; return }
    const open = this.current
    if (open && p?.windowId === open.id && p.windowId !== 0) open.observe(name, p)
  }

}

const kindOf = s => stringify([s.itemId ?? s.blockId, s.itemDamage ?? 0, s.nbtData ?? null, s.components ?? [], s.removeComponents ?? []])
const same = (a, b) => kindOf(a) === kindOf(b)
const some = (stack, itemCount) => itemCount > 0 ? { ...stack, itemCount } : null

/** The slots of the player's own window that a shift click on `slot` fills, in their order. */
const ownOrder = slot => {
  const [first, after] = slot < 9 || slot === 45 ? [9, 45] : slot < 36 ? [36, 45] : [9, 36]
  return Array.from({ length: after - first }, (_v, n) => first + n)
}

/** The slot of the player's own window where a client up to 1.16.5 wears an item it is shift clicked, or null. */
export function wornAt (protocol, stack) {
  const name = itemRegistry(protocol).rows.get(stack.itemId ?? stack.blockId)?.name ?? ''
  const armor = ['helmet', 'chestplate', 'leggings', 'boots'].findIndex(part => name.endsWith(`_${part}`))
  if (armor >= 0) return 5 + armor
  if (protocol < 107) return null
  if (name === 'elytra') return 6
  if (name === 'shield') return 45
  // Before 1.13 every pumpkin has a face.
  return name === (protocol < 393 ? 'pumpkin' : 'carved_pumpkin') || /(^|_)(skull|head)$/.test(name) ? 5 : null
}

/**
 * `{ slots, cursor }` after a click in `screen`, like predictClick. A shift click is only worked
 * out in windows that just store and, for the games that never tell the server what they show, in the
 * player's own. Taking a result does not use up what made it. Elsewhere the prediction is short, as a
 * slow client's would be, and the server has to put it right.
 */
export function predictIn (screen, cursor, slot, button, mode) {
  const held = isEmpty(cursor) ? null : cursor
  const most = s => itemRegistry(screen.protocol).rows.get(s.itemId ?? s.blockId)?.stackSize ?? 64
  const result = RESULTS[screen.kind]
  const nothing = { slots: {}, cursor: held }
  if (slot === -999 && mode === 0) return predictClick([], held, slot, button, mode)
  if (slot < 0 || slot >= screen.total) return nothing
  const there = screen.read(slot)

  if (mode === 0 && slot === result) {
    if (!there || (held && (!same(there, held) || held.itemCount + there.itemCount > most(there)))) return nothing
    return { slots: { [slot]: null }, cursor: some(there, there.itemCount + (held?.itemCount ?? 0)) }
  }
  if (mode === 0) {
    if (!held || !there || same(there, held)) {
      if (held) {
        const put = Math.min(button === 0 ? held.itemCount : 1, Math.max(0, most(held) - (there?.itemCount ?? 0)))
        return put ? { slots: { [slot]: some(held, (there?.itemCount ?? 0) + put) }, cursor: some(held, held.itemCount - put) } : nothing
      }
      if (!there) return nothing
      const take = button === 0 ? there.itemCount : Math.ceil(there.itemCount / 2)
      return { slots: { [slot]: some(there, there.itemCount - take) }, cursor: some(there, take) }
    }
    return { slots: { [slot]: held }, cursor: there }
  }
  if (mode === 1) {
    const own = screen.kind === 'inventory' && screen.protocol <= 754 && slot !== result
    if (!there || !(own || STORAGE.test(screen.kind))) return nothing
    const inside = slot < screen.size
    const order = own ? ownOrder(slot) : Array.from({ length: inside ? 36 : screen.size }, (_v, n) => inside ? screen.total - 1 - n : n)
    const out = { slots: {}, cursor: held }
    let left = there.itemCount
    const worn = own && slot >= 9 ? wornAt(screen.protocol, there) : null
    if (worn !== null && !screen.read(worn)) { out.slots[worn] = some(there, 1); left-- }
    const move = (n, count) => { out.slots[n] = some(there, (screen.read(n)?.itemCount ?? 0) + count); left -= count }
    for (const n of order) { const s = screen.read(n); if (left && s && same(s, there) && s.itemCount < most(s)) move(n, Math.min(left, most(s) - s.itemCount)) }
    for (const n of order) if (left && !screen.read(n)) move(n, left)
    if (left !== there.itemCount) out.slots[slot] = some(there, left)
    return out
  }
  if (mode === 2) {
    if (slot === result) return nothing
    const other = button === 40 ? null : screen.at(36 + button)
    if (other === null) return nothing
    const theirs = screen.read(other)
    return { slots: { [slot]: theirs, [other]: there }, cursor: held }
  }
  if (mode === 4) {
    if (held || !there) return nothing
    return { slots: { [slot]: some(there, button === 1 || slot === result ? 0 : there.itemCount - 1) }, cursor: null }
  }
  if (mode === 6) {
    if (!held || (there && !same(there, held))) return nothing
    const out = { slots: {}, cursor: held }
    let have = held.itemCount
    for (const full of [false, true]) {
      for (let n = 0; n < screen.total && have < most(held); n++) {
        const s = n in out.slots ? out.slots[n] : screen.read(n)
        if (n === result || !s || !same(s, held) || (s.itemCount === most(s)) !== full) continue
        const take = Math.min(s.itemCount, most(held) - have)
        out.slots[n] = some(s, s.itemCount - take)
        have += take
      }
    }
    out.cursor = some(held, have)
    return out
  }
  return nothing
}

/** What a finished drag over `slots` leaves: an even share each (button 0) or one each (button 1). */
export function predictDrag (screen, cursor, slots, button) {
  const most = itemRegistry(screen.protocol).rows.get(cursor.itemId ?? cursor.blockId)?.stackSize ?? 64
  const over = slots.filter(n => { const has = screen.read(n); return !has || same(has, cursor) })
  const share = button === 0 ? Math.floor(cursor.itemCount / over.length) : 1
  const out = { slots: {}, cursor }
  let left = cursor.itemCount
  for (const n of over) {
    const has = screen.read(n)
    const put = Math.min(share, most - (has?.itemCount ?? 0), left)
    if (put <= 0) continue
    out.slots[n] = some(cursor, (has?.itemCount ?? 0) + put)
    left -= put
  }
  out.cursor = some(cursor, left)
  return out
}

/** The three stages of a drag as `[slot, button]` clicks of mode 5. */
export function dragClicks (slots, button) {
  return [[-999, button * 4], ...slots.map(n => [n, button * 4 + 1]), [-999, button * 4 + 2]]
}

/** Clients before 1.12 work out a crafting result themselves whenever a slot of the grid is set. */
export const craftsItself = protocol => protocol < 335

/**
 * That result for a grid of wire stacks, `width` to a row, or null. Only the plain recipes of the
 * version's data: no fireworks, maps, repairs or dyed armor.
 */
export function localResult (protocol, grid, width) {
  const cells = grid.map(s => isEmpty(s) ? null : { id: s.itemId ?? s.blockId, metadata: s.itemDamage ?? 0 })
  const used = cells.flatMap((c, n) => c ? [[Math.floor(n / width), n % width]] : [])
  if (!used.length) return null
  const [top, left] = [0, 1].map(a => Math.min(...used.map(u => u[a])))
  const [bottom, right] = [0, 1].map(a => Math.max(...used.map(u => u[a])))
  const shape = Array.from({ length: bottom - top + 1 }, (_v, y) => cells.slice((top + y) * width + left, (top + y) * width + right + 1))
  const fits = (want, have) => {
    const id = want?.id ?? want
    if (id == null || id === -1) return !have
    return Boolean(have) && have.id === id && (want.metadata == null || want.metadata === have.metadata)
  }
  const shaped = rows => rows.length === shape.length && rows.every((r, y) => r.length === shape[y].length) &&
    [r => r, r => [...r].reverse()].some(turn => rows.every((r, y) => turn(r).every((want, x) => fits(want, shape[y][x]))))
  const shapeless = wants => {
    const left = cells.filter(Boolean)
    return wants.length === left.length && wants.every(want => { const n = left.findIndex(c => fits(want, c)); return n >= 0 && left.splice(n, 1) })
  }
  for (const r of Object.values(minecraftData(clientLibrary(protocol).version).recipes).flat()) {
    if (r.inShape ? shaped(r.inShape) : shapeless(r.ingredients)) return { blockId: r.result.id, itemCount: r.result.count, itemDamage: r.result.metadata ?? 0, nbtData: undefined }
  }
  return null
}

/** The bodies of the plugin messages clients before 1.13 use for what has a packet of its own now. */
export const payload = {
  string (text) {
    const body = Buffer.from(text, 'utf8')
    if (body.length > 127) throw new Error('longer than this writes')
    return Buffer.concat([Buffer.from([body.length]), body])
  },
  ints (...values) {
    const out = Buffer.alloc(values.length * 4)
    values.forEach((v, n) => out.writeInt32BE(v, n * 4))
    return out
  }
}
