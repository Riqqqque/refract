// A mineflayer bot that joins a server as a given Minecraft version and runs a fixed scenario,
// stage by stage, each with a timeout. See docs/dev/TESTING.md, "bot".

import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { clientLibrary, gameVersionOf, toProtocol, loadVersion } from './versions.js'
import { limitedLog } from './proc.js'
import { packetTable } from './protocol.js'
import { textFaults } from './strict-text.js'
import { Attributes } from './strict-attributes.js'
import { Known } from './strict-state.js'

const require = createRequire(import.meta.url)
const mineflayer = require('mineflayer')
const { Vec3 } = require('vec3')

export const STAGES = ['login', 'spawn', 'chunks', 'move', 'chat', 'blocks', 'inventory', 'entities', 'container', 'weather', 'sign', 'tablist', 'damage', 'death', 'dimension', 'explore', 'stay', 'leave']

// Stages that have the server run commands, through `console`: left out without one.
export const CONSOLE_STAGES = ['entities', 'container', 'weather', 'sign', 'tablist', 'damage', 'death', 'dimension']

// Servers send a keep-alive every 15 s (vanilla and Calcite), so a stay this long or longer must
// see one answered.
const KEEP_ALIVE_MS = 16000

function nameOf (buffer, tracked) {
  let id = 0; let shift = 0; let i = 0
  for (;;) {
    if (i >= buffer.length || shift > 28) return null
    const b = buffer[i++]
    id |= (b & 0x7f) << shift
    if (!(b & 0x80)) break
    shift += 7
  }
  try {
    return { id, name: packetTable(tracked.versionData, tracked.state, 'toClient').byId.get(id) ?? null }
  } catch {
    return { id, name: null }
  }
}

// minecraft-protocol replaces its parser on each state transition. Wrap that
// instance so concurrent joins cannot reset or share each other's parse errors.
export function watchParser (parser, tracked, parseProblems) {
  const original = parser.parsePacketBuffer
  parser.parsePacketBuffer = function (buffer) {
    let r
    try {
      r = original.call(this, buffer)
    } catch (e) {
      const n = nameOf(buffer, tracked)
      parseProblems.push({ kind: e.partialReadError ? 'partial read' : 'parse error', state: tracked?.state ?? null, id: n?.id ?? null, name: n?.name ?? null, size: buffer.length, error: e.message })
      throw e
    }
    if (r.metadata.size !== buffer.length) {
      const n = nameOf(buffer, tracked)
      parseProblems.push({ kind: 'trailing bytes', state: tracked?.state ?? null, id: n?.id ?? null, name: r.data?.name ?? n?.name ?? null, size: buffer.length, read: r.metadata.size, error: `${buffer.length - r.metadata.size} bytes left over` })
    }
    // The library reads any text; the game doesn't, and would be gone.
    if (tracked?.versionData) {
      for (const error of textFaults(tracked.versionData.protocol, tracked.state, r.data?.name, r.data?.params)) {
        parseProblems.push({ kind: 'a text the game refuses', state: tracked.state, name: r.data?.name ?? null, size: buffer.length, error })
      }
    }
    if (tracked?.versionData && tracked.state === 'play') {
      tracked.attributes ??= new Attributes(tracked.versionData.protocol)
      for (const error of tracked.attributes.faults(r.data?.name, r.data?.params)) {
        parseProblems.push({ kind: 'an attribute the game makes up', state: tracked.state, name: r.data?.name ?? null, size: buffer.length, error })
      }
      tracked.known ??= new Known(tracked.versionData)
      for (const error of tracked.known.faults(r.data?.name, r.data?.params)) {
        parseProblems.push({ kind: 'something the game fails on', state: tracked.state, name: r.data?.name ?? null, size: buffer.length, error })
      }
    }
    return r
  }
}

/**
 * From 1.21.2 a client ends each tick with a packet and moves at most once in it; the server kicks for a second move. After a respawn
 * mineflayer answers the teleport late and moves again at once.
 */
export function onePerTick (client) {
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

function withTimeout (promise, ms, what) {
  let t
  return Promise.race([
    promise.finally(() => clearTimeout(t)),
    new Promise((_resolve, reject) => { t = setTimeout(() => reject(new Error(`${what}: timed out after ${ms} ms`)), ms) })
  ])
}

function once (emitter, event, ms, what, filter = () => true) {
  return withTimeout(new Promise((resolve) => {
    const h = (...a) => { if (filter(...a)) { emitter.off(event, h); resolve(a) } }
    emitter.on(event, h)
  }), ms, what)
}

// Packets whose fields are too big or too many to be worth a line in a trace.
const TRACE_BRIEF = new Set(['map_chunk', 'registry_data', 'tags', 'declare_commands', 'declare_recipes', 'unlock_recipes', 'advancements', 'update_light', 'player_info', 'chunk_batch_start', 'chunk_batch_finished', 'recipe_book_add'])

function traceValue (data) {
  try {
    const text = JSON.stringify(data, (_k, v) => typeof v === 'bigint' ? v.toString() : (v && v.type === 'Buffer' ? `<${v.data.length} bytes>` : v))
    return text.length > 400 ? text.slice(0, 400) + '...' : text
  } catch (e) {
    return `<${e.message}>`
  }
}

/**
 * Always record the handshake. With a file, log each sent or received packet with milliseconds since the
 * start, direction (`C>S` sent, `S>C` received), state, name and fields (shortened).
 */
export function traceClient (client, file, identity) {
  const t0 = Date.now()
  const log = file ? limitedLog(file) : null
  const line = (dir, state, name, data) => {
    const fields = TRACE_BRIEF.has(name) ? '' : ' ' + traceValue(data)
    log.line(`${String(Date.now() - t0).padStart(6)} ${dir} ${state} ${name}${fields}`)
  }
  if (file) client.on('packet', (data, meta) => line('S>C', meta.state, meta.name, data))
  const write = client.write
  client.write = function (name, params) {
    if (name === 'set_protocol') identity.announced = params.protocolVersion
    if (file) line('C>S', client.state, name, params)
    return write.call(this, name, params)
  }
  if (file) client.once('end', () => log.close())
}

// The pre-flattening registry uses mixed-case mob names and 1.13 has
// separate names for objects and mobs. Only normalize the test targets.
export function entityName (name) {
  switch (name) {
    case 'Cow': return 'cow'
    case 'Sheep': return 'sheep'
    case 'ArmorStand':
    case 'armorstand': return 'armor_stand'
    case 'Item':
    case 'item_stack': return 'item'
    default: return name
  }
}

// The 1.13.1 server reports use 1.13.2 block and item IDs, while
// minecraft-data assigns 1.13.0 IDs to both 393 and 401. Keep the 401
// wire codec (short slots) and change only this bot's registry indexes.
// Boxes Mojang's 1.8.9 has and minecraft-data gives as those of 1.9, by metadata (tools/blocks reads them from the game).
const BOXES_1_8 = {
  ladder: Array.from({ length: 16 }, (_, side) => [side === 3 ? [0, 0, 0, 1, 1, 0.125] : side === 4 ? [0.875, 0, 0, 1, 1, 1] : side === 5 ? [0, 0, 0, 0.125, 1, 1] : [0, 0, 0.875, 1, 1, 1]]),
  waterlily: Array(16).fill([[0, 0, 0, 1, 0.015625, 1]]),
  farmland: Array(16).fill([[0, 0, 0, 1, 1, 1]])
}

// How hard blocks up to 1.12.2 are in the game where minecraft-data has 0, so that a bot broke them at one click, and the one it is the
// other way round for (tools/blocks reads that from the games too).
const HARDNESS = [[/^double_stone_slab$|_fence_gate$/, 2], [/_mushroom_block$/, 0.2], [/^waterlily$/, 0]]

// Before 1.13 prismarine-block gives every ladder, door or bed the box of metadata 0, although the data has one for each.
function boxesByMetadata (registry, protocol) {
  const { blocks, shapes } = registry.blockCollisionShapes
  for (const block of Object.values(registry.blocks)) {
    const own = blocks[block.name]
    if (Array.isArray(own)) block.stateShapes = own.map(id => shapes[id])
    if (protocol === 47 && BOXES_1_8[block.name]) block.stateShapes = BOXES_1_8[block.name]
    block.hardness = HARDNESS.find(([name]) => name.test(block.name))?.[1] ?? block.hardness
  }
}

export function prepareRegistry (registry, protocol) {
  if (protocol < 393) boxesByMetadata(registry, protocol)
  if (protocol !== 401) return
  const ids = require('minecraft-data')('1.13.2')
  for (const key of ['blocks', 'blocksByName', 'blocksByStateId', 'blocksArray', 'items', 'itemsByName', 'itemsArray']) {
    registry[key] = ids[key]
  }
}

// The data of 1.17 and 1.17.1 has the height of a section without its sign, so the bot put every change below 0 that
// comes with others in one packet far above the world.
export function correctPackets (client, protocol) {
  // A 1.19 game without a key leaves both the signature and the salt empty. The library makes the salt 1, and Velocity
  // ends the connection of a client that has a salt and no signature.
  if (protocol === 759) {
    const write = client.write
    client.write = function (name, params) {
      return write.call(this, name, /^chat_(?:message|command)$/.test(name) && !client.profileKeys ? { ...params, salt: 0n } : params)
    }
  }
  if (protocol !== 755 && protocol !== 756) return
  client.prependListener('packet', (data, meta) => {
    if (meta.name === 'multi_block_change' && data.chunkCoordinates.y >= 2 ** 19) data.chunkCoordinates.y -= 2 ** 20
  })
}

/**
 * Lets `client` of 1.19.3 or newer sign what it says with `keys` (chat-keys.js), also on the next server of a proxy: the game begins a
 * new session there and forgets what it has seen, and the library does neither.
 */
export function signChat (client, id, keys) {
  client.profileKeys = keys
  client.session = { selectedProfile: { id: id.replaceAll('-', '') } }
  // 1.19 to 1.19.2 show their key as they log in, and have no chat session.
  if (client.protocolVersion < 761) return
  let first = true
  client.on('login', () => {
    // The library's own.
    if (first) { first = false; return }
    client._session = { index: 0, uuid: randomUUID() }
    client._lastChatSignature = null
    client._lastSeenMessages = new client._lastSeenMessages.constructor()
    client._signatureCache = new client._signatureCache.constructor()
    client.write('chat_session_update', {
      sessionUUID: client._session.uuid,
      expireTime: BigInt(keys.expiresOn.getTime()),
      publicKey: keys.public.export({ type: 'spki', format: 'der' }),
      signature: keys.signatureV2
    })
  })
}

// The entity library uses metadata index 8 for 1.8 instead of 10, and
// constructs a new registry from the version name for 1.13.1.
export function droppedItem (entity, registry, protocol) {
  if (!entity) return null
  const index = protocol === 47 ? 10 : registry.supportFeature('metadataIxOfItem')
  const stack = entity.metadata[index]
  if (stack == null) return null
  return require('prismarine-item')(registry).fromNotch(stack)
}

// Use only the server's window_items packet. Mineflayer predicts clicks and
// can report a local success even when the translated click was ignored.
export function verifyMove (slots, start, move) {
  if (slots.length !== start + 36) throw new Error('missing player slots in server snapshot')
  const item = slots[start + move.to - 9]
  if (item?.name !== move.item || item?.count !== move.count) {
    throw new Error(`server slot ${move.to} expected ${move.count} ${move.item}, got ${item?.count ?? 0} ${item?.name ?? 'empty'}`)
  }
  if (slots[start + move.from - 9]) throw new Error(`server slot ${move.from} is still occupied`)
}

// Before 1.14 there is no view-centre packet. Check the northern edge of
// the loaded world along the sprint path instead of counting that packet.
export function northernEdge (columns, chunkX) {
  let edge = Infinity
  for (const c of columns) {
    if (Number(c.chunkX) === chunkX) edge = Math.min(edge, Number(c.chunkZ))
  }
  if (!Number.isFinite(edge)) throw new Error('no loaded columns along the exploration path')
  return edge
}

export function signBlock (protocol) {
  return protocol < 393 ? 'standing_sign' : protocol < 477 ? 'sign' : 'oak_sign'
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Runs the scenario. Options: `host`, `port`, `version` (protocol or game version), `username`,
 * `timeoutMs` per stage (default 20000), `stages` (default all), `stayMs` (how long the `stay`
 * stage idles, default 20000), `log` (a function), `trace` (a file for one line per packet),
 * `console` (a function that runs a command on the server's console; without it the stages in
 * CONSOLE_STAGES are left out), `consoleLift` (how far the bot's Y lies above the server's, taken
 * off the Y of every console command; default 0). Never throws: returns the report.
 */
export async function runBot ({ host = '127.0.0.1', port, version, username = 'RefractBot', timeoutMs = 20000, stages = STAGES, stayMs = 20000, log = () => {}, trace = null, console: serverConsole = null, consoleLift = 0, observe, inspectWorld, inspectPlayers }) {
  if (!serverConsole) stages = stages.filter(s => !CONSOLE_STAGES.includes(s))
  const protocol = toProtocol(version)
  const gameVersion = gameVersionOf(protocol)
  const report = {
    client: { protocol, gameVersion, library: `mineflayer ${require('mineflayer/package.json').version}` },
    server: { host, port },
    username,
    ok: false,
    stages: [],
    parseErrors: [],
    handlerErrors: [],
    kicked: null,
    ended: null
  }
  let versionData = null
  try { versionData = loadVersion(protocol) } catch {}

  const lib = clientLibrary(protocol)
  const options = { host, port, username, version: lib.version, auth: 'offline', hideErrors: true, checkTimeoutInterval: 60000, physicsEnabled: true }
  const bot = mineflayer.createBot(options)
  prepareRegistry(bot.registry, protocol)
  // minecraft-protocol fills this in synchronously using the codec version.
  // For a documented compatible substitute, announce the actual target instead.
  if (lib.derived) options.protocolVersion = lib.announce
  const client = bot._client
  correctPackets(client, protocol)
  if (observe) client.prependListener('packet', (data, meta) => observe(meta.name, data))
  const watch = state => watchParser(client.deserializer, { versionData, state }, report.parseErrors)
  watch(client.state)
  client.on('state', watch)
  // Verify the announced protocol even in multiplayer runs without packet logs.
  traceClient(client, trace, report.client)
  if (protocol >= 768) onePerTick(client)
  // A listener that throws (mineflayer decoding a chunk, say) would otherwise take the process
  // down: record it against the packet's name and carry on.
  const emit = client.emit
  client.emit = function (event, ...args) {
    try {
      return emit.call(this, event, ...args)
    } catch (e) {
      report.handlerErrors.push({ event, error: e.message })
      log(`handler for ${event} threw: ${e.message}`)
      return true
    }
  }
  // Refract asks about its textures once they are made, and what the server sends waits for the answer. This player says no: the
  // stages know each block by its stand-in. `--packs` of survival.js and all of textures.js say yes.
  for (const name of ['resource_pack_send', 'add_resource_pack']) {
    client.on(name, ({ hash, uuid }) => client.write('resource_pack_receive', { hash, uuid, result: 1 }))
  }
  // mineflayer forwards the client's own errors (the socket's) as bot errors too; the others are
  // its plugins failing on what a packet held, such as a chunk it can't decode, and count as
  // handler errors.
  // mineflayer handles a packet as it arrives, so the last packet named is the one it failed on.
  let lastPacket = null
  client.prependListener('packet', (_data, meta) => { lastPacket = meta?.name ?? null })
  const clientErrors = new WeakSet()
  client.prependListener('error', (e) => { if (e && typeof e === 'object') clientErrors.add(e); log(`client error: ${e.message}`) })
  bot.on('error', (e) => {
    if (e && typeof e === 'object' && clientErrors.has(e)) return
    report.handlerErrors.push({ event: 'bot error', packet: lastPacket, error: e?.message ?? String(e) })
    log(`bot error${lastPacket ? ` handling ${lastPacket}` : ''}: ${e?.message ?? e}`)
  })
  // Before 1.19.3 `player_info` carries one action, and mineflayer's handler for that form waits
  // for `update_gamemode` while minecraft-data names it `update_game_mode`, so a game mode change
  // never reaches the tab list (mineflayer 4.39.1, `handlePlayerInfoLegacy`). Do its part here.
  client.on('player_info', (packet) => {
    if (packet.action !== 'update_game_mode') return
    for (const item of packet.data) {
      const player = bot._playerFromUUID(item.uuid)
      if (!player) continue
      player.gamemode = item.gamemode
      bot.emit('playerUpdated', player)
    }
  })
  bot.on('kicked', (reason) => { report.kicked = typeof reason === 'string' ? reason : JSON.stringify(reason) })
  bot.on('end', (reason) => { report.ended = String(reason) })
  // Listened for from the start: the server's first health update can come before the login
  // stage has finished, and mineflayer emits 'spawn' only once.
  const spawned = new Promise(resolve => bot.once('spawn', resolve))

  let failed = false
  const stage = async (name, fn, ms = timeoutMs) => {
    if (!stages.includes(name)) return
    const s = { name, ok: false, ms: 0, error: null, detail: null }
    report.stages.push(s)
    if (failed) { s.error = 'skipped: an earlier stage failed'; return }
    const t0 = Date.now()
    const errsBefore = report.parseErrors.length + report.handlerErrors.length
    try {
      s.detail = await withTimeout(Promise.resolve().then(fn), ms, name) ?? null
      const errsNow = report.parseErrors.length + report.handlerErrors.length
      if (errsNow > errsBefore) throw new Error(`${errsNow - errsBefore} packet parse or handler errors during this stage`)
      if (report.kicked) throw new Error(`kicked: ${report.kicked}`)
      s.ok = true
    } catch (e) {
      s.error = e.message
      failed = true
    }
    s.ms = Date.now() - t0
    log(`${name}: ${s.ok ? 'pass' : 'FAIL'} (${s.ms} ms)${s.error ? ` ${s.error}` : ''}`)
  }

  const ended = new Promise(resolve => bot.once('end', resolve))
  const dead = () => report.kicked ? new Error(`kicked: ${report.kicked}`) : new Error(`connection ended: ${report.ended}`)
  const orDead = (p) => Promise.race([p, ended.then(() => { throw dead() })])

  await stage('login', () => orDead(once(bot, 'login', timeoutMs, 'login')).then(() => ({ entityId: bot.entity?.id, gameMode: bot.game?.gameMode })))
  await stage('spawn', async () => {
    await orDead(withTimeout(spawned, timeoutMs, 'spawn'))
    const p = bot.entity.position
    return { position: { x: p.x, y: p.y, z: p.z }, dimension: bot.game.dimension, gameMode: bot.game.gameMode }
  })
  await stage('chunks', async () => {
    await orDead(bot.waitForChunksToLoad())
    const columns = bot.world.getColumns().length
    const below = bot.blockAt(bot.entity.position.offset(0, -1, 0))
    if (columns === 0) throw new Error('no chunk columns loaded')
    if (!below) throw new Error('the block under the bot is not loaded')
    return { columns, blockBelow: below.name }
  })
  await stage('gallery', () => inspectWorld({ bot, consoleLift }))
  await stage('multiplayer', () => orDead(inspectPlayers(bot)))
  await stage('move', async () => {
    const start = bot.entity.position.clone()
    // The server's own teleports come as forced moves; a refused move is one that puts the bot
    // back near where it started.
    const forced = []
    const onForced = () => { const p = bot.entity.position; forced.push({ x: p.x, y: p.y, z: p.z, fromStart: Number(p.distanceTo(start).toFixed(2)) }) }
    bot.on('forcedMove', onForced)
    await bot.look(-Math.PI / 2, 0, true) // face +x
    bot.setControlState('forward', true)
    const deadline = Date.now() + timeoutMs - 3000
    while (bot.entity.position.distanceTo(start) < 3 && Date.now() < deadline) await sleep(50)
    bot.setControlState('forward', false)
    await sleep(1500) // a correction comes as a forced move within a few ticks
    bot.off('forcedMove', onForced)
    const end = bot.entity.position
    const moved = end.distanceTo(start)
    if (moved < 2) throw new Error(`ended ${moved.toFixed(2)} blocks from the start${forced.length ? ` after ${forced.length} server corrections` : ''}`)
    return { from: start, to: { x: end.x, y: end.y, z: end.z }, moved: Number(moved.toFixed(2)), forcedMoves: forced }
  })
  await stage('chat', async () => {
    const text = `refract-${Math.floor(Math.random() * 1e6)}`
    const heard = once(bot, 'messagestr', timeoutMs, 'chat echo', (msg) => String(msg).includes(text))
    bot.chat(text)
    const [msg] = await orDead(heard)
    return { sent: text, received: String(msg) }
  })
  let placedItem = null
  let movedStack = null
  await stage('blocks', async () => {
    const feet = bot.entity.position.floored()
    const target = feet.offset(2, -1, 0)
    const block = bot.blockAt(target)
    if (!block || block.name === 'air') throw new Error(`no block to break at ${target}`)
    const broken = once(bot, `blockUpdate:${target}`, timeoutMs, 'break update', (_old, now) => now && now.type !== block.type)
    await bot.dig(block, true)
    await orDead(broken)
    // Put a block back with an item set in the hotbar, as the creative menu does.
    const Item = require('prismarine-item')(bot.registry)
    const itemName = bot.registry.itemsByName.dirt ? 'dirt' : 'stone'
    placedItem = itemName
    await bot.creative.setInventorySlot(36, new Item(bot.registry.itemsByName[itemName].id, 1))
    await bot.equip(bot.registry.itemsByName[itemName].id, 'hand')
    const below = bot.blockAt(target.offset(0, -1, 0))
    const placed = once(bot, `blockUpdate:${target}`, timeoutMs, 'place update', (_old, now) => now && now.name === itemName)
    await bot.placeBlock(below, new Vec3(0, 1, 0)).catch((e) => { if (!/did not fire within timeout/.test(e.message)) throw e })
    await orDead(placed)
    return { broke: block.name, at: { x: target.x, y: target.y, z: target.z }, placed: itemName }
  })
  await stage('inventory', async () => {
    const from = bot.inventory.slots.findIndex(s => s && s.name === placedItem) >= 0
      ? bot.inventory.slots.findIndex(s => s && s.name === placedItem)
      : 36
    if (!bot.inventory.slots[from]) {
      const Item = require('prismarine-item')(bot.registry)
      await bot.creative.setInventorySlot(from, new Item(bot.registry.itemsByName.dirt.id, 1))
    }
    const to = 9
    const stack = bot.inventory.slots[from]
    movedStack = { from, to, item: stack.name, count: stack.count }
    await bot.moveSlotItem(from, to)
    await sleep(1000) // a refused click comes back as a slot update that undoes it
    const now = bot.inventory.slots[to]
    if (!now) throw new Error(`slot ${to} is empty after the move`)
    if (bot.inventory.slots[from]) throw new Error(`slot ${from} still holds ${bot.inventory.slots[from].name}`)
    return { from, to, item: now.name }
  })

  await stage('entities', async () => {
    // Mobs, an armor stand and a dropped item summoned around the bot: each must reach it as an
    // entity of its own type, the item with its stack and the sheep with its colour.
    const p = bot.entity.position.floored()
    const sy = p.y - consoleLift
    const want = [
      ['cow', `summon minecraft:cow ${p.x + 4} ${sy} ${p.z + 4}`],
      ['sheep', `summon minecraft:sheep ${p.x - 4} ${sy} ${p.z + 4} {Color:14b,NoAI:1b}`],
      ['armor_stand', `summon minecraft:armor_stand ${p.x + 4} ${sy} ${p.z - 4} {CustomName:"refract",CustomNameVisible:1b}`],
      ['item', `summon minecraft:item ${p.x - 5} ${sy + 1} ${p.z - 5} {Item:{id:"minecraft:diamond",count:3},PickupDelay:32767s}`]
    ]
    const near = (name) => Object.values(bot.entities).find(e => e !== bot.entity && entityName(e.name) === name && e.position.distanceTo(bot.entity.position) < 12)
    for (const [, command] of want) serverConsole(command)
    const deadline = Date.now() + timeoutMs - 2000
    while (want.some(([name]) => !near(name)) && Date.now() < deadline) await orDead(sleep(100))
    const missing = want.filter(([name]) => !near(name)).map(([name]) => name)
    if (missing.length) throw new Error(`not seen: ${missing.join(', ')}; seen: ${[...new Set(Object.values(bot.entities).map(e => e.name))].join(', ')}`)
    // The item's metadata can come after its spawn.
    let dropped = null
    while (Date.now() < deadline) {
      dropped = droppedItem(near('item'), bot.registry, protocol)
      if (dropped) break
      await orDead(sleep(100))
    }
    if (!dropped || dropped.name !== 'diamond' || dropped.count !== 3) throw new Error(`the dropped item shows as ${dropped ? `${dropped.count} ${dropped.name}` : 'nothing'}, not 3 diamond`)
    return { seen: want.map(([name]) => ({ name, id: near(name).id, at: near(name).position.floored().toString() })), item: `${dropped.count} ${dropped.name}` }
  })
  await stage('container', async () => {
    // A chest with a stack in it, opened and closed.
    const p = bot.entity.position.floored().offset(0, 0, -2)
    serverConsole(`setblock ${p.x} ${p.y - consoleLift} ${p.z} minecraft:chest[facing=south]{Items:[{Slot:0b,id:"minecraft:emerald",count:5}]}`)
    await orDead(once(bot, `blockUpdate:${p}`, timeoutMs, 'the chest appearing', (_old, now) => now && now.name === 'chest'))
    let snapshot
    const capture = packet => { if (packet.windowId !== 0) snapshot = packet }
    client.on('window_items', capture)
    const chest = await orDead(bot.openContainer(bot.blockAt(p))).finally(() => client.off('window_items', capture))
    try {
      const slot = chest.slots[0]
      const size = chest.inventoryStart
      if (size !== 27) throw new Error(`the chest window has ${size} slots of its own, not 27`)
      if (!slot || slot.name !== 'emerald' || slot.count !== 5) throw new Error(`slot 0 holds ${slot ? `${slot.count} ${slot.name}` : 'nothing'}, not 5 emerald`)
      if (movedStack) {
        if (snapshot?.windowId !== chest.id) throw new Error('missing server inventory snapshot for this chest')
        const Item = require('prismarine-item')(bot.registry)
        verifyMove(snapshot.items.map(raw => Item.fromNotch(raw)), size, movedStack)
      }
      return { at: p.toString(), window: chest.type, slots: size, verifiedMove: movedStack, slot0: `${slot.count} ${slot.name}` }
    } finally {
      chest.close()
      // Out of the way of the walk north in `explore`.
      serverConsole(`setblock ${p.x} ${p.y - consoleLift} ${p.z} minecraft:air`)
    }
  })
  await stage('weather', async () => {
    // Rain and a new time of day, from the console.
    const rain = bot.isRaining ? Promise.resolve() : once(bot, 'rain', timeoutMs, 'rain', () => bot.isRaining)
    serverConsole('weather rain')
    await orDead(rain)
    const before = bot.time.timeOfDay
    serverConsole('time set 13000')
    const deadline = Date.now() + timeoutMs - 2000
    while (!(bot.time.timeOfDay >= 13000 && bot.time.timeOfDay < 13100) && Date.now() < deadline) await orDead(sleep(100))
    if (!(bot.time.timeOfDay >= 13000 && bot.time.timeOfDay < 13100)) throw new Error(`the time of day is ${bot.time.timeOfDay}, not about 13000 (it was ${before})`)
    serverConsole('weather clear')
    return { raining: true, timeOfDay: bot.time.timeOfDay }
  })
  await stage('sign', async () => {
    // A sign with text on its front, set from the console: the block and its text, which travels
    // as block entity data, must both reach the bot.
    const p = bot.entity.position.floored().offset(2, 0, 2)
    const lines = ['refract', 'sign test']
    const text = once(bot, 'blockEntityData', timeoutMs, 'the sign text', (b) => b && b.position.equals(p))
    serverConsole(`setblock ${p.x} ${p.y - consoleLift} ${p.z} minecraft:oak_sign[rotation=0]{front_text:{messages:["${lines[0]}","${lines[1]}","",""]}}`)
    await orDead(text)
    const block = bot.blockAt(p)
    try {
      const expected = signBlock(protocol)
      if (!block || block.name !== expected) throw new Error(`the block at ${p} is ${block ? block.name : 'not loaded'}, not ${expected}`)
      const [front] = block.getSignText()
      const got = String(front).split('\n').map(s => s.trim())
      if (got[0] !== lines[0] || got[1] !== lines[1]) throw new Error(`the sign reads ${JSON.stringify(front)}, not ${JSON.stringify(lines.join('\n'))}`)
      return { at: p.toString(), front: got.filter(Boolean) }
    } finally {
      serverConsole(`setblock ${p.x} ${p.y - consoleLift} ${p.z} minecraft:air`)
    }
  })
  await stage('tablist', async () => {
    // The bot is in the tab list from its join; a game mode change from the console must reach
    // both the tab list entry and the bot's own game mode. It leaves the bot in survival, for
    // `damage`.
    const me = () => bot.players[bot.username]
    if (!me()) throw new Error(`the tab list has no entry for ${bot.username}; it has ${Object.keys(bot.players).join(', ') || 'nobody'}`)
    if (me().gamemode !== 1) throw new Error(`the tab list shows game mode ${me().gamemode} for the bot, not 1 (creative)`)
    serverConsole(`gamemode survival ${bot.username}`)
    const deadline = Date.now() + timeoutMs - 2000
    while (!(me()?.gamemode === 0 && bot.game.gameMode === 'survival') && Date.now() < deadline) await orDead(sleep(100))
    if (me()?.gamemode !== 0) throw new Error(`the tab list still shows game mode ${me()?.gamemode} after the change to survival`)
    if (bot.game.gameMode !== 'survival') throw new Error(`the bot's game mode is ${bot.game.gameMode}, not survival`)
    return { players: Object.keys(bot.players), gamemode: me().gamemode, ping: me().ping }
  })
  await stage('damage', async () => {
    // Damage from the console: the health update must show the loss, and the hurt the server
    // announces must reach the bot as its own entity hurt.
    // Peaceful heals the bot by one now and then, even between the damage and the health update
    // that shows it, so the lowest health seen counts, and one point less is allowed.
    const before = bot.health
    let lowest = before
    let hurt = 0
    const onHurt = (e) => { if (e === bot.entity) hurt++ }
    const onHealth = () => { lowest = Math.min(lowest, bot.health) }
    bot.on('entityHurt', onHurt)
    bot.on('health', onHealth)
    try {
      const lost = once(bot, 'health', timeoutMs, 'the health update', () => bot.health < before)
      serverConsole(`damage ${bot.username} 10 minecraft:generic`)
      await orDead(lost)
      await orDead(sleep(500))
    } finally {
      bot.off('entityHurt', onHurt)
      bot.off('health', onHealth)
    }
    if (before - lowest < 8) throw new Error(`health went from ${before} down to ${lowest}, not down by at least 8 of the 10`)
    if (hurt === 0) throw new Error('no hurt event for the bot')
    return { before, lowest, now: bot.health, hurtEvents: hurt }
  })
  await stage('death', async () => {
    // Killed from the console: the bot must see its death, ask to respawn (mineflayer does that
    // itself) and come back alive in the overworld with full health. It ends back in creative.
    const died = once(bot, 'death', timeoutMs, 'death')
    const respawned = once(bot, 'respawn', timeoutMs, 'the respawn packet')
    serverConsole(`kill ${bot.username}`)
    await orDead(died)
    await orDead(respawned)
    const deadline = Date.now() + timeoutMs - 3000
    while (!(bot.isAlive && bot.health === 20) && Date.now() < deadline) await orDead(sleep(100))
    if (!bot.isAlive || bot.health !== 20) throw new Error(`after the respawn the bot is ${bot.isAlive ? 'alive' : 'dead'} with health ${bot.health}`)
    await orDead(bot.waitForChunksToLoad())
    const p = bot.entity.position
    const below = bot.blockAt(p.offset(0, -1, 0))
    if (!below) throw new Error('the block under the respawned bot is not loaded')
    serverConsole(`gamemode creative ${bot.username}`)
    const until = Date.now() + timeoutMs - 3000
    while (bot.game.gameMode !== 'creative' && Date.now() < until) await orDead(sleep(100))
    if (bot.game.gameMode !== 'creative') throw new Error(`the bot's game mode is ${bot.game.gameMode} after the change back to creative`)
    return { health: bot.health, dimension: bot.game.dimension, at: p.floored().toString(), blockBelow: below.name }
  })
  await stage('dimension', async () => {
    // To the End and back with Calcite's `dimension`, as a portal takes a player: each
    // trip must reach the bot as a respawn into the right dimension, with the ground under it
    // loaded where it lands.
    const trip = async (dimension) => {
      const arrived = once(bot, 'respawn', timeoutMs, `the respawn into ${dimension}`)
      serverConsole(`dimension minecraft:${dimension} ${bot.username}`)
      await orDead(arrived)
      if (bot.game.dimension !== dimension) throw new Error(`the bot is in ${bot.game.dimension}, not ${dimension}`)
      await orDead(once(bot, 'forcedMove', timeoutMs, `a position in ${dimension}`))
      await orDead(bot.waitForChunksToLoad())
      await orDead(sleep(1000))
      const p = bot.entity.position
      const below = bot.blockAt(p.offset(0, -1, 0))
      if (!below || below.name === 'air') throw new Error(`the block under the bot at ${p.floored()} in ${dimension} is ${below ? below.name : 'not loaded'}`)
      return { dimension, at: p.floored().toString(), blockBelow: below.name, columns: bot.world.getColumns().length }
    }
    const there = await trip('the_end')
    const back = await trip('overworld')
    return { there, back }
  })
  await stage('explore', async () => {
    // A sprint far enough north to leave the chunks the bot joined in: the server must move its
    // view and send the new chunks, and the ground must be there under it at the end.
    const start = bot.entity.position.clone()
    const startChunk = [Math.floor(start.x / 16), Math.floor(start.z / 16)]
    const edge = protocol < 477 ? northernEdge(bot.world.getColumns(), startChunk[0]) : null
    let views = 0
    const onView = () => { views++ }
    client.on('update_view_position', onView)
    try {
      await bot.look(0, 0, true) // face -z (north)
      bot.setControlState('forward', true)
      bot.setControlState('sprint', true)
      const deadline = Date.now() + timeoutMs - 4000
      while (start.z - bot.entity.position.z < 40 && Date.now() < deadline) await orDead(sleep(50))
    } finally {
      bot.clearControlStates()
      client.off('update_view_position', onView)
    }
    await orDead(sleep(1000))
    const end = bot.entity.position
    const endChunk = [Math.floor(end.x / 16), Math.floor(end.z / 16)]
    const went = start.z - end.z
    if (went < 32) throw new Error(`went ${went.toFixed(1)} blocks north, not 32`)
    if (edge === null && views === 0) throw new Error('the server never moved the view')
    await orDead(bot.waitForChunksToLoad())
    const newRows = edge === null ? null : edge - northernEdge(bot.world.getColumns(), startChunk[0])
    if (newRows !== null && newRows < 1) throw new Error('no new chunks loaded north of the initial view')
    const below = bot.blockAt(end.offset(0, -1, 0))
    if (!below || below.name === 'air') throw new Error(`the block under the bot at ${end.floored()} is ${below ? below.name : 'not loaded'}`)
    return { went: Number(went.toFixed(1)), from: startChunk, to: endChunk, viewMoves: edge === null ? views : null, newRows, columns: bot.world.getColumns().length, blockBelow: below.name }
  })
  await stage('stay', async () => {
    // Idle, as a player who stops to look around: the server's keep-alives must be answered and
    // nothing may end the connection.
    let keepAlives = 0
    const onKeepAlive = () => { keepAlives++ }
    client.on('keep_alive', onKeepAlive)
    try {
      await orDead(sleep(stayMs))
    } finally {
      client.off('keep_alive', onKeepAlive)
    }
    if (stayMs >= KEEP_ALIVE_MS && keepAlives === 0) throw new Error(`no keep-alive in ${stayMs} ms`)
    const p = bot.entity.position
    return { ms: stayMs, keepAlives, position: { x: p.x, y: p.y, z: p.z }, health: bot.health }
  }, stayMs + timeoutMs)
  let left = false
  await stage('leave', async () => {
    bot.quit('done')
    await withTimeout(ended, timeoutMs, 'the connection to close')
    left = true
    if (report.kicked) throw new Error(`kicked: ${report.kicked}`)
    return { ended: report.ended }
  })

  report.ok = !failed && report.stages.length > 0 && report.stages.every(s => s.ok) && report.parseErrors.length === 0 && report.handlerErrors.length === 0
  // Calling quit on an already closed socket starts a redundant 30 s close timer.
  if (!left && report.ended === null) {
    try { bot.quit('done') } catch {}
    await Promise.race([ended, sleep(2000)])
  }
  return report
}
