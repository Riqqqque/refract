// Direct offline gameplay for releases beyond Mineflayer's data. One socket,
// one profile and one world model throughout the same stages as bot.js.
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { STAGES } from './bot.js'
import { loadVersion } from './versions.js'
import { ModernClient } from './modern-wire.js'
import { World, chunk, key } from './modern-world.js'

const offset = (p, x, y, z) => ({ x: Math.floor(p.x) + x, y: Math.floor(p.y) + y, z: Math.floor(p.z) + z })
const coords = p => [p.x, p.y, p.z].join(' ')
const distance = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)
const ground = { onGround: true, hasHorizontalCollision: false }
const text = tag => tag?.value?.text?.value ?? tag?.value ?? tag

function check (ok, message) {
  if (!ok) throw new Error(message)
}

export async function runModernBot ({
  host = '127.0.0.1', port, version, username = 'RefractBot', timeoutMs = 20000,
  stayMs = 20000, log = () => {}, trace = null, console: command, observe: onPacket, inspectWorld, stages: selected = STAGES
}) {
  const data = loadVersion(version, { prefer: 'supplement' })
  check(data.protocol >= 776 && data.protocol <= 779, 'unsupported modern session')
  check(typeof command === 'function', 'all gameplay stages require the server console')
  const report = {
    client: { protocol: data.protocol, gameVersion: data.gameVersion, library: 'Refract supplement' },
    server: { host, port }, username, ok: false, stages: [], parseErrors: [], handlerErrors: [], kicked: null, ended: null
  }
  const world = new World(data)
  const client = new ModernClient(data, report, trace, observe)
  const send = (name, fields) => client.send(name, fields)
  let position, entityId, mode, health, lowest, tab, opened, contents, chat, time
  let sequence = 0
  let stateId = 0
  let teleports = 0
  let respawns = 0
  let deaths = 0
  let hurts = 0
  let keepAlives = 0
  let raining = false
  let deadline
  function observe (name, p) {
    onPacket?.(name, p)
    world.observe(name, p)
    switch (name) {
      case 'add_resource_pack':
        // It says no, as the bot in bot.js does.
        send('resource_pack_receive', { uuid: p.uuid, result: 1 })
        break
      case 'login':
        entityId = p.entityId
        mode = p.worldState.gamemode
        break
      case 'respawn':
        respawns++
        position = null
        mode = p.worldState.gamemode
        break
      case 'position': {
        const next = {}
        for (const k of ['x', 'y', 'z', 'yaw', 'pitch']) next[k] = p[k] + (p.flags[k] ? position?.[k] ?? 0 : 0)
        position = next
        teleports++
        send('teleport_confirm', { teleportId: p.teleportId, ...next })
        // A second position before tick_end is invalid, even on the first walk.
        send('position_look', { ...next, flags: ground })
        send('tick_end')
        break
      }
      case 'keep_alive': if (client.state === 'play') keepAlives++; break
      case 'player_chat':
        if (p.senderUuid === client.uuid) chat = p.plainMessage
        break
      case 'player_info':
        for (const row of p.data) {
          if (row.uuid !== client.uuid) continue
          if (row.player) tab = { name: row.player.name }
          if (tab && row.gamemode != null) tab.gamemode = row.gamemode
          if (tab && row.listed != null) tab.listed = row.listed
        }
        break
      case 'player_remove': if (p.players.includes(client.uuid)) tab = null; break
      case 'update_health':
        health = p.health
        lowest = Math.min(lowest ?? health, health)
        if (health <= 0) deaths++
        break
      case 'damage_event':
      case 'hurt_animation':
        if (p.entityId === entityId) hurts++
        break
      case 'game_state_change':
        if (p.reason === 'start_raining') raining = true
        if (p.reason === 'stop_raining') raining = false
        if (p.reason === 'change_game_mode') mode = ['survival', 'creative', 'adventure', 'spectator'][p.gameMode]
        break
      case 'update_time':
        for (const clock of p.clockUpdates) if (clock.id === world.clock) time = Number(clock.totalTicks) % 24000
        break
      case 'open_window': opened = p; break
      case 'window_items':
        if (p.windowId !== 0) contents = p
        else stateId = p.stateId
        break
      case 'set_slot':
        if (p.windowId === 0) stateId = p.stateId
        break
    }
  }

  function alive (what) {
    if (client.failure) throw client.failure
    check(Date.now() <= deadline, 'timeout waiting for ' + what)
  }

  async function wait (what, ready) {
    while (true) {
      alive(what)
      if (ready()) return
      await sleep(20)
    }
  }

  async function idle (ms) {
    const until = Date.now() + ms
    await wait(ms + ' ms connected', () => Date.now() >= until)
  }

  function below () {
    return position && world.block(offset(position, 0, -1, 0))
  }

  async function loaded () {
    await wait('a position and loaded ground in ' + world.dimension, () => world.batches && below() && below() !== 'air')
    send('player_loaded')
    return { dimension: world.dimension, at: position, columns: world.columns.size, blockBelow: below() }
  }

  async function walk (north) {
    const start = position
    const before = world.viewMoves
    const corrections = teleports
    const initialColumns = new Set(world.columns.keys())
    const sprint = actionId => send('entity_action', { entityId, actionId, jumpBoost: 0 })
    if (north) sprint('start_sprinting')
    send('player_input', { inputs: { forward: true, sprint: north } })
    for (let step = 0; step < (north ? 160 : 15); step++) {
      alive('movement')
      position = {
        x: position.x + (north ? 0 : 0.2), y: position.y,
        z: position.z - (north ? 0.25 : 0), yaw: north ? 180 : -90, pitch: 0
      }
      send('position_look', { ...position, flags: ground })
      send('tick_end')
      await sleep(50)
    }
    send('player_input', { inputs: {} })
    if (north) sprint('stop_sprinting')
    await idle(north ? 1000 : 1500)
    const moved = north ? start.z - position.z : distance(position, start)
    check(moved >= (north ? 32 : 2), 'moved only ' + moved + ' blocks')
    if (north) {
      check(world.viewMoves > before && world.view === chunk(position), 'server view did not follow the sprint')
      await wait('new columns and ground after sprint', () =>
        [...world.columns.keys()].some(id => !initialColumns.has(id)) && below() && below() !== 'air')
    }
    return { from: start, to: position, moved, corrections: teleports - corrections, viewMoves: world.viewMoves - before, blockBelow: below() }
  }

  function use (location, direction) {
    send('block_place', { hand: 'main_hand', location, direction, cursorX: 0.5, cursorY: 1, cursorZ: 0.5, insideBlock: false, worldBorderHit: false, sequence: ++sequence })
  }

  function stack (item, name, count) {
    return item?.itemId === world.items.get(name) && item?.itemCount === count
  }

  async function chest (nbt, inspect) {
    const pos = offset(position, 0, 0, -2)
    opened = contents = null
    command(`setblock ${coords(pos)} minecraft:chest[facing=south]${nbt}`)
    await wait('chest block', () => world.block(pos) === 'chest')
    use(pos, 1)
    await wait('chest menu and contents', () => opened && contents && opened.windowId === contents.windowId)
    check(opened.inventoryType === 2 && contents.items.length === 27 + 36, 'expected a 27-slot chest')
    const result = inspect(contents.items)
    send('close_window', { windowId: opened.windowId })
    command(`setblock ${coords(pos)} minecraft:air`)
    await wait('chest removal', () => world.block(pos) === 'air')
    return result
  }

  const stages = {
    async login () {
      client.connect()
      await wait('Play login', () => entityId != null)
      check(report.client.announced === data.protocol, 'wrong handshake protocol')
      check(mode === 'creative', 'expected creative login')
      return { entityId, mode, compression: client.threshold }
    },
    async spawn () {
      await wait('initial position and health', () => position && health === 20)
      check(world.dimension === 'minecraft:overworld', 'expected overworld spawn')
      return { position, health, dimension: world.dimension }
    },
    chunks: loaded,
    gallery: () => inspectWorld({ world }),
    move: () => walk(false),
    async chat () {
      const sent = 'refract-' + randomUUID()
      send('chat_message', { message: sent, timestamp: BigInt(Date.now()), salt: 0n, offset: 0, acknowledged: Buffer.alloc(3), checksum: 1 })
      await wait('own chat echo', () => chat === sent)
      return { sent, received: chat }
    },
    async blocks () {
      const target = offset(position, 2, -1, 0)
      const broke = world.block(target)
      check(broke && broke !== 'air', 'no block to dig')
      send('block_dig', { status: 0, location: target, face: 1, sequence: ++sequence })
      await wait('dig update', () => world.block(target) === 'air')
      const item = { itemId: world.items.get('dirt'), itemCount: 1, addedComponentCount: 0, removedComponentCount: 0, components: [], removeComponents: [] }
      send('set_creative_slot', { slot: 36, item })
      send('held_item_slot', { slotId: 0 })
      use(offset(target, 0, -1, 0), 1)
      await wait('placed dirt at ' + coords(target), () => world.block(target) === 'dirt')
      return { broke, at: target, placed: 'dirt' }
    },
    async inventory () {
      const item = { itemId: world.items.get('dirt'), itemCount: 1, components: [], removeComponents: [] }
      const click = (slot, held, placed) => send('window_click', {
        windowId: 0, stateId, slot, mouseButton: 0, mode: 0,
        changedSlots: [{ location: slot, item: placed }], cursorItem: held
      })
      click(36, item, null)
      click(9, null, item)
      await idle(1000)
      // Correct predictions need no slot echo. Ask for a fresh server snapshot
      // through an empty chest, whose last 36 slots are the player's inventory.
      return chest('', slots => {
        check(stack(slots[27], 'dirt', 1) && slots[54].itemCount === 0, 'server did not move dirt from 36 to 9')
        return { from: 36, to: 9, item: 'dirt' }
      })
    },
    async entities () {
      const summon = (name, x, y, z, tag = '') => command(`summon minecraft:${name} ${coords(offset(position, x, y, z))} ${tag}`.trimEnd())
      summon('cow', 4, 0, 4)
      summon('sheep', -4, 0, 4, '{Color:14b,NoAI:1b}')
      summon('armor_stand', 4, 0, -4, '{CustomName:"refract",CustomNameVisible:1b}')
      summon('item', -5, 1, -5, '{Item:{id:"minecraft:diamond",count:3},PickupDelay:32767s}')
      const near = name => [...world.mobs.values()].find(m => m.kind?.name === name && distance(position, m) < 12)
      const names = ['cow', 'sheep', 'armor_stand', 'item']
      await wait('four nearby entities', () => names.every(near))
      await wait('entity metadata', () => stack(near('item')?.metadata.get('item'), 'diamond', 3) &&
        (near('sheep')?.metadata.get('wool') & 15) === 14 && text(near('armor_stand')?.metadata.get('custom_name')) === 'refract')
      return { seen: names.map(name => ({ name, id: near(name).entityId })), wool: 14, item: '3 diamond' }
    },
    container: () => chest('{Items:[{Slot:0b,id:"minecraft:emerald",count:5}]}', slots => {
      check(stack(slots[0], 'emerald', 5), 'expected five emeralds in slot zero')
      return { slots: 27, slot0: '5 emerald' }
    }),
    async weather () {
      command('weather rain')
      await wait('rain', () => raining)
      time = null
      command('time set 13000')
      await wait('overworld clock near 13000', () => time >= 13000 && time < 13100)
      command('weather clear')
      return { raining, timeOfDay: time }
    },
    async sign () {
      const pos = offset(position, 2, 0, 2)
      command(`setblock ${coords(pos)} minecraft:oak_sign[rotation=0]{front_text:{messages:["refract","sign test","",""]}}`)
      await wait('sign block and text', () => world.block(pos) === 'oak_sign' && world.tiles.has(key(pos)))
      const lines = world.tiles.get(key(pos))?.value.front_text?.value.messages?.value.value.map(text)
      check(lines?.[0] === 'refract' && lines[1] === 'sign test', 'wrong sign text ' + JSON.stringify(lines))
      command(`setblock ${coords(pos)} minecraft:air`)
      return { at: pos, front: lines }
    },
    async tablist () {
      check(tab?.name === username && tab.listed && tab.gamemode === 1, 'missing creative player in tab list')
      command('gamemode survival ' + username)
      await wait('survival in tab list and game state', () => tab?.gamemode === 0 && mode === 'survival')
      return { ...tab }
    },
    async damage () {
      const before = health
      lowest = before
      const prior = hurts
      command(`damage ${username} 10 minecraft:generic`)
      await wait('health loss', () => lowest < before)
      await idle(500)
      check(before - lowest >= 8 && hurts > prior, 'missing damage or hurt event')
      return { before, lowest, now: health, hurtEvents: hurts - prior }
    },
    async death () {
      const prior = deaths
      const count = respawns
      command('kill ' + username)
      await wait('death', () => deaths > prior)
      send('client_command', { actionId: 'perform_respawn' })
      await wait('respawn and full health', () => respawns > count && health === 20)
      check(world.dimension === 'minecraft:overworld', 'wrong respawn dimension')
      const at = await loaded()
      command('gamemode creative ' + username)
      await wait('creative after respawn', () => mode === 'creative')
      return { ...at, health }
    },
    async dimension () {
      async function trip (dimension) {
        const count = respawns
        const moves = teleports
        command(`dimension minecraft:${dimension} ${username}`)
        await wait('respawn and teleport to ' + dimension, () => respawns > count && teleports > moves)
        check(world.dimension === 'minecraft:' + dimension, 'wrong destination ' + world.dimension)
        const result = await loaded()
        await idle(1000)
        check(below() && below() !== 'air', 'missing ground at destination')
        return result
      }
      return { there: await trip('the_end'), back: await trip('overworld') }
    },
    explore: () => walk(true),
    async stay () {
      const before = keepAlives
      await idle(stayMs)
      check(stayMs < 16000 || keepAlives > before, 'no keep-alive while idle')
      return { ms: stayMs, keepAlives: keepAlives - before, position, health }
    },
    async leave () {
      client.leaving = true
      client.socket.end()
      await wait('clean disconnect', () => report.ended)
      return { ended: report.ended }
    }
  }

  try {
    let failed = false
    for (const name of selected) {
      const stage = { name, ok: false, ms: 0, detail: null, error: null }
      report.stages.push(stage)
      if (failed) {
        stage.error = 'skipped: an earlier stage failed'
        continue
      }
      const start = Date.now()
      deadline = start + timeoutMs + (name === 'stay' ? stayMs : 0)
      try {
        stage.detail = await stages[name]()
        alive(name)
        stage.ok = true
      } catch (err) {
        failed = true
        stage.error = err.message
      }
      stage.ms = Date.now() - start
      log(`${name}: ${stage.ok ? 'pass' : 'FAIL ' + stage.error} (${stage.ms} ms)`)
    }
    report.ok = !failed && !report.kicked && !report.parseErrors.length && !report.handlerErrors.length
  } finally {
    client.socket.destroy()
    await client.closed
  }
  return report
}
