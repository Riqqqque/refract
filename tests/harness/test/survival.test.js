import net from 'node:net'
import test from 'node:test'
import assert from 'node:assert/strict'
import minecraftData from 'minecraft-data'
import { parseSnbt } from '../lib/survival/snbt.js'
import { ServerView, feedback, serverStack, windowSlots } from '../lib/survival/server.js'
import { plainText, component, looks, rawKeys } from '../lib/survival/text.js'
import { clientStack, isEmpty, isNative, itemRegistry, stackProblems } from '../lib/survival/items.js'
import { blockProblem, compareState, inventoryDiff } from '../lib/survival/compare.js'
import { KNOWN, judge } from '../lib/survival/known.js'
import { faultLines, largestPackets, overBudget, pluginConfig, summaries, traceLines } from '../lib/survival/diagnostics.js'
import { confirmsLast, inventoryIndexToWindow, pastOneClick, predictsDrop, readsWindowMinusTwo } from '../lib/survival/driver-mineflayer.js'
import { ModernDriver, breakMs, digStatus } from '../lib/survival/driver-modern.js'
import { predictClick } from '../lib/survival/clicks.js'
import { parsersOf, paths, registriesIn, unreadable } from '../lib/survival/command-tree.js'
import { slowRelay } from '../lib/survival/latency.js'
import { BlockPredictions } from '../lib/survival/predictions.js'
import { overview } from '../lib/survival/overview.js'
import { STAGES } from '../lib/survival/stages/index.js'
import dig, { digList } from '../lib/survival/stages/dig.js'
import { hitsFire } from '../lib/survival/stages/fire.js'
import { hit, listen } from '../lib/survival/entities.js'
import { isSwing, moves } from '../lib/survival/stages/swing.js'
import { nameOf, says } from '../lib/survival/stages/mob-names.js'
import { bow, woodOf, woods } from '../lib/survival/stages/mob-looks.js'
import { Sight } from '../lib/survival/stages/other-player.js'
import { seats } from '../lib/survival/stages/riders.js'
import { mapOrder, stonecutterRows } from '../lib/survival/recipes.js'
import { OwnScreen, Screen, menuNames, menuOf, predictIn } from '../lib/survival/menu.js'
import { translationFaults } from '../lib/e2e.js'

const stack = (name, count = 1, components = {}) => ({ name, count, components })

test('the console\'s item data is read as Calcite prints it', () => {
  assert.deepEqual(parseSnbt('[{count: 5, Slot: 0b, id: "minecraft:birch_log"}, {components: {"minecraft:lore": ["a \\"b\\"", {text: \'c\'}], "minecraft:damage": 7}, count: 1, Slot: 20b, id: "minecraft:iron_sword"}]'), [
    { count: 5, Slot: 0, id: 'minecraft:birch_log' },
    { components: { 'minecraft:lore': ['a "b"', { text: 'c' }], 'minecraft:damage': 7 }, count: 1, Slot: 20, id: 'minecraft:iron_sword' }
  ])
  assert.deepEqual(parseSnbt('{a: [I; 1, 2], b: -1.5E3d, c: true, d: bare_word}'), { a: [1, 2], b: -1500, c: 1, d: 'bare_word' })
  assert.throws(() => parseSnbt('{a: 1'), /bad SNBT/)
  const slots = windowSlots([{ Slot: 0, id: 'minecraft:dirt', count: 2 }, { Slot: 20, id: 'minecraft:stone', count: 3 }], { offhand: { id: 'minecraft:shield' }, head: { id: 'minecraft:iron_helmet', count: 1 } })
  assert.equal(slots[36].name, 'dirt')
  assert.equal(slots[20].count, 3)
  assert.equal(slots[45].count, 1)
  assert.equal(slots[5].name, 'iron_helmet')
  assert.equal(serverStack({ id: 'minecraft:air' }), null)
  assert.deepEqual(feedback(['[1] [Server thread/INFO]: System chat: Test passed', 'noise']), ['Test passed'])
})

test('console answers are taken up to their own mark and one at a time', async () => {
  const lines = []
  const backend = {
    proc: { lines },
    command (c) {
      if (c.startsWith('data get storage')) lines.push(`System chat: Storage ${c.split(' ').at(-1)} has the following contents: {}`)
      else lines.push(`System chat: ${c === 'bad' ? 'Unknown or incomplete command<--[HERE]' : `answer to ${c}`}`)
    }
  }
  const server = new ServerView(backend, 'Bot')
  assert.deepEqual(await Promise.all([server.ask('a'), server.ask('b')]), [['answer to a'], ['answer to b']])
  await assert.rejects(server.order('bad'), /failed/)
  assert.deepEqual(await server.ask('c'), ['answer to c'])
})

test('an answer that comes after the wait is over is not taken for the next one', async () => {
  const lines = []
  const late = []
  let busy = true
  const backend = {
    proc: { lines },
    command (c) {
      const line = c.startsWith('data get storage') ? `System chat: Storage ${c.split(' ').at(-1)} has the following contents: {}` : `System chat: answer to ${c}`
      if (busy) late.push(line)
      else lines.push(...late.splice(0), line)
    }
  }
  const server = new ServerView(backend, 'Bot')
  server.patience = 60
  await assert.rejects(server.ask('first'), /never answered "first"/)
  assert.ok(server.slowest >= 60)
  busy = false
  assert.deepEqual(await server.ask('second'), ['answer to second'])
})

test('an answer about a place is asked for again while the server is loading it', async () => {
  const lines = []
  let asked = 0
  const backend = {
    proc: { lines },
    command (c) {
      if (c.startsWith('data get storage')) lines.push(`System chat: Storage ${c.split(' ').at(-1)} has the following contents: {}`)
      else lines.push(`System chat: ${++asked < 3 ? 'That position is not loaded' : 'Test passed'}`)
    }
  }
  const server = new ServerView(backend, 'Bot')
  assert.equal(await server.hasBlock({ x: 0, y: 0, z: 0 }, 'air'), true)
  assert.equal(server.unloaded, 2)
  asked = -1000
  assert.match((await server.askLoaded('setblock', 50))[0], /not loaded/)
})

test('digging fails as a stage when both the dig and the watch on an earlier block throw', async () => {
  let digs = 0
  const ctx = {
    problems: [],
    problem (text) { this.problems.push(text) },
    idle: ms => new Promise(resolve => setTimeout(resolve, ms / 100)),
    until: ready => ready(),
    give: async () => true,
    put: async () => ({ name: 'oak_log' }),
    packets: () => [],
    server: {
      hasBlock: async () => { if (++digs === 2) throw new Error('the dig threw'); return true },
      setBlock: async () => { throw new Error('the watch threw') },
      ask: async () => []
    },
    client: { select: async () => {}, digMs: () => 1, dig: async () => {}, watchBlock: () => () => {}, block: () => ({ air: true }) }
  }
  // An error nobody waits for would end the process, and with it the runs of all other clients.
  await assert.rejects(dig.run(ctx), /the dig threw/)
})

const legacy = (id, count, damage = 0, display) => ({
  blockId: id, itemCount: count, itemDamage: damage,
  nbtData: display && { type: 'compound', name: '', value: { display: { type: 'compound', value: display } } }
})

test('metadata variants are told apart before 1.13', () => {
  assert.equal(clientStack(47, legacy(17, 3, 2)).name, 'birch_log')
  assert.deepEqual(stackProblems(47, stack('birch_log', 3), legacy(17, 3, 2)), [])
  assert.match(stackProblems(47, stack('birch_log', 3), legacy(17, 3, 0))[0], /birch_log/)
  assert.match(stackProblems(47, stack('red_wool', 3), legacy(35, 3, 0))[0], /red_wool/)
  assert.deepEqual(stackProblems(47, stack('red_wool', 2), legacy(35, 1, 14)), ['server count 2, client count 1'])
  assert.match(stackProblems(47, stack('dirt'), { blockId: -1 })[0], /client shows nothing/)
  assert.match(stackProblems(47, null, legacy(3, 1))[0], /server has nothing/)
  assert.deepEqual(stackProblems(47, null, { blockId: -1 }), [])
  assert.match(stackProblems(47, stack('iron_axe', 1, { 'minecraft:damage': 4 }), legacy(258, 1, 3))[0], /damage/)
  // A pack that tells items apart by their wear moves it a little, and notes the real one.
  const noted = (shown, real) => ({ ...legacy(278, 1, shown), nbtData: { type: 'compound', name: '', value: { 'Refract|worn': { type: 'int', value: real * 16 } } } })
  const worn = stack('diamond_pickaxe', 1, { 'minecraft:damage': 1 })
  assert.deepEqual(stackProblems(340, worn, noted(6, 1)), [])
  assert.match(stackProblems(340, worn, noted(6, 2))[0], /server damage 1, client damage 2/)
  assert.match(stackProblems(340, worn, noted(200, 1))[0], /the bar shows 200/)
})

test('an enchantment the version lacks is a line above the lore, and the glint stays', () => {
  const boots = stack('golden_boots', 1, { 'minecraft:enchantments': { 'minecraft:soul_speed': 2 }, 'minecraft:lore': ['Mine'] })
  const shown = (lore, ench) => {
    const raw = legacy(317, 1, 0, { Lore: { type: 'list', value: { type: 'string', value: lore } } })
    if (ench) raw.nbtData.value.ench = { type: 'list', value: { type: 'compound', value: ench } }
    return raw
  }
  const glint = [{ id: { type: 'short', value: -1 } }]
  assert.deepEqual(stackProblems(340, boots, shown(['§7Soul Speed II', 'Mine'], glint)), [])
  assert.match(stackProblems(340, boots, shown(['§7Soul Speed II', 'Mine'], []))[0], /no glint/)
  assert.match(stackProblems(340, boots, shown(['§cSoul Speed II', 'Mine'], glint))[0], /of an enchantment is red/)
  assert.match(stackProblems(340, boots, shown(['Mine'], glint))[0], /should be the lines \["Soul Speed II"\]/)
})

test('names and lore must be in the form the version reads', () => {
  const named = stack('iron_sword', 1, { 'minecraft:custom_name': 'Excalibur', 'minecraft:lore': ['Forged'] })
  const name = value => ({ type: 'string', value })
  const lore = value => ({ type: 'list', value: { type: 'string', value: [value] } })
  assert.deepEqual(stackProblems(47, named, legacy(267, 1, 0, { Name: name('Excalibur'), Lore: lore('Forged') })), [])
  assert.ok(stackProblems(47, named, legacy(267, 1, 0, { Name: name('{"text":"Excalibur"}'), Lore: lore('Forged') })).some(p => /JSON/.test(p)))
  assert.ok(stackProblems(47, named, legacy(267, 1)).some(p => /name/.test(p)))
})

test('names and lore must look as the server has them', () => {
  const shop = { text: '', italic: false, extra: [{ text: 'Shop ', color: '#ff5556' }, { text: 'open', bold: true }] }
  const named = stack('iron_sword', 1, { 'minecraft:custom_name': shop, 'minecraft:lore': [{ text: 'Click', color: 'gray' }] })
  const sword = (name, line) => legacy(267, 1, 0, { Name: { type: 'string', value: name }, Lore: { type: 'list', value: { type: 'string', value: [line] } } })
  assert.deepEqual(stackProblems(47, named, sword('§cShop §r§lopen', '§7§oClick')), [])
  assert.match(stackProblems(47, named, sword('Shop open', '§7§oClick'))[0], /name should look like/)
  assert.match(stackProblems(47, named, sword('§cShop §lopen', '§7§oClick'))[0], /name should look like/)
  assert.match(stackProblems(47, named, sword('§cShop §r§lopen', '§7Click'))[0], /lore 1 should look like/)
  assert.deepEqual(looks([{ text: 'a', color: 'red' }, 'b'], { italic: true }), [{ look: 'red italic', text: 'ab' }])
})

test('an empty stack is recognised in every version\'s form', () => {
  for (const s of [null, undefined, { blockId: -1 }, { present: false }, { itemCount: 0 }]) assert.equal(isEmpty(s), true)
  assert.equal(isEmpty({ present: true, itemId: 0, itemCount: 1 }), false)
  assert.equal(isNative(47, 'leaf_litter'), false)
  assert.equal(isNative(47, 'birch_log'), true)
})

test('untranslated keys are found as components, as plain text and nested', () => {
  const language = { 'death.attack.mob': '%1$s was slain by %2$s' }
  const death = JSON.stringify({ translate: 'death.attack.mob', with: [{ text: 'Bot' }, { translate: 'entity.minecraft.zombie' }] })
  assert.deepEqual(rawKeys(death, 47, language).map(k => k.key), ['entity.minecraft.zombie'])
  assert.deepEqual(rawKeys('{"text":"chat.type.advancement.task"}', 47, language).map(k => k.as), ['text'])
  assert.deepEqual(rawKeys('Bot was slain by Zombie', 47, language), [])
  assert.deepEqual(rawKeys('{"text":"play.example.com is up. v1.8.9"}', 47, language), [])
  assert.equal(rawKeys({ translate: 'new.key.here', fallback: 'New' }, 775, language).length, 0)
  assert.equal(rawKeys({ translate: 'new.key.here', fallback: 'New' }, 761, language).length, 1)
  assert.deepEqual(rawKeys({ translate: 'new.key.here' }, 779, null), [])
  assert.equal(plainText(component('{"text":"§aA","extra":["B",{"translate":"x.y"}]}')), 'AB<x.y>')
})

test('a comparison reports slots, the cursor and touched blocks, and drops what settles', async () => {
  const server = Array(46).fill(null)
  server[36] = stack('dirt', 5)
  const client = Array(46).fill({ blockId: -1 })
  assert.deepEqual(inventoryDiff(47, server, client).map(d => d.slot), [36])
  assert.equal(blockProblem(47, 'air', { name: 'air', air: true }), undefined)
  assert.match(blockProblem(47, 'birch_log', { name: 'air', air: true }), /client shows air/)
  assert.match(blockProblem(47, 'stone', { name: 'dirt', air: false }), /although it knows/)
  assert.equal(blockProblem(47, 'leaf_litter', { name: 'dead_bush', air: false }), undefined)
  assert.match(blockProblem(47, null, { name: 'dirt', air: false }), /none of the blocks/)

  let reads = 0
  const view = { inventory: async () => server, block: async () => 'stone' }
  const seen = { protocol: 47, slots: () => ++reads > 1 ? client.with(36, legacy(3, 5)) : client, cursor: () => legacy(1, 2), block: () => ({ name: 'air', air: true }) }
  const diffs = await compareState({ server: view, client: seen, touched: new Map([['1 2 3', new Set(['stone'])]]), waitMs: 0 })
  assert.deepEqual(diffs.map(d => d.kind), ['cursor', 'block'])
})

test('a failure is known only when every problem is covered, and a stale entry is noticed', () => {
  const known = [
    { stage: 'text', from: 47, to: 578, matches: /key a/, reason: 'a', remove: 'remove a' },
    { stage: 'text', from: 47, to: 340, matches: /key b/, reason: 'b', remove: 'remove b' },
    { stage: 'clicks', from: 47, to: 754, race: true, matches: /ghost/, reason: 'c', remove: 'remove c' }
  ]
  const run = (stage, protocol, ...problems) => {
    const { status, known: used, stale } = judge(stage, protocol, problems.map(problem => ({ problem })), known)
    return [status, used.map(k => k.reason).join(), stale.map(k => k.remove).join()]
  }
  assert.deepEqual(run('text', 47, 'key a', 'key b', 'key a again'), ['known', 'a,b', ''])
  assert.deepEqual(run('text', 47, 'key a'), ['known', 'a', 'remove b'])
  assert.deepEqual(run('text', 47, 'key a', 'other'), ['fail', 'a', 'remove b'])
  assert.deepEqual(run('text', 47), ['fixed', '', 'remove a,remove b'])
  assert.deepEqual(run('text', 754, 'key a'), ['fail', '', ''])
  assert.deepEqual(run('text', 754), ['pass', '', ''])
  assert.deepEqual(run('clicks', 47), ['unseen', '', ''])
  assert.deepEqual(run('clicks', 47, 'ghost'), ['known', 'c', ''])
  for (const k of KNOWN) assert.ok(STAGES.some(s => s.name === k.stage) && k.remove && k.reason && k.from <= k.to)
})

test('findings are listed per protocol range', () => {
  const stage = (name, status, problems, detail, stale = []) => ({ name, status, problems: problems.map(problem => ({ problem })), detail, stale })
  const o = overview([
    { protocol: 47, stages: [stage('text', 'known', ['x', 'x'], { keys: ['k'] }), stage('fast-clicks', 'known', ['g'], { ghosts: 2, tries: 9 })] },
    { protocol: 110, stages: [stage('text', 'known', ['x'], { keys: ['k'] }, [{ reason: 'r', remove: 'm' }])] }
  ])
  assert.deepEqual(o.matrix[47], { text: 'known', 'fast-clicks': 'known' })
  assert.deepEqual(o.problems.find(p => p.problem === 'x').protocols, [47, 110])
  assert.deepEqual([o.keys, o.fastClicks], [{ k: [47, 110] }, { 47: '2/9' }])
  assert.deepEqual(o.stale, [{ stage: 'text', reason: 'r', remove: 'm', protocols: [110] }])
})

test('the relay delays both ways and keeps the order', async () => {
  const echo = net.createServer(s => s.pipe(s))
  await new Promise(resolve => echo.listen(0, '127.0.0.1', resolve))
  const relay = await slowRelay({ port: 0, target: echo.address().port, rtt: 60 })
  const socket = net.connect({ host: '127.0.0.1', port: relay.port, noDelay: true })
  const got = []
  const start = Date.now()
  const done = new Promise(resolve => socket.on('data', d => { got.push(d); if (Buffer.concat(got).length === 20) resolve() }))
  for (let i = 0; i < 20; i++) socket.write(Buffer.of(i))
  await done
  assert.ok(Date.now() - start >= 55, 'too fast')
  assert.deepEqual([...Buffer.concat(got)], Array.from({ length: 20 }, (_v, i) => i))
  await relay.close()
  await new Promise(resolve => echo.close(resolve))
})

test('a predicted block comes back when the server acknowledges without breaking it', () => {
  const world = new Map()
  const id = p => `${p.x} ${p.y} ${p.z}`
  const server = (p, state) => { world.set(id(p), state); predictions.settle('block_change', { location: p }) }
  const predictions = new BlockPredictions(p => world.get(id(p)), (p, state) => world.set(id(p), state))
  const [a, b] = [{ x: 1, y: 2, z: 3 }, { x: 4, y: 5, z: 6 }]
  server(a, 7)
  server(b, 8)
  predictions.predict(a, 0, 1)
  predictions.predict(b, 0, 3)
  assert.deepEqual([...world.values()], [0, 0])
  server(b, 9)
  assert.equal(world.get(id(b)), 0, 'the prediction stays until the acknowledgement')
  predictions.acknowledge(2)
  assert.deepEqual([...world.values()], [7, 0])
  predictions.acknowledge(3)
  assert.deepEqual([...world.values()], [7, 9])
  predictions.predict(a, 0, 4)
  server(a, 0)
  predictions.acknowledge(4)
  assert.equal(world.get(id(a)), 0)
  predictions.predict({ x: -17, y: -61, z: 33 }, 0, 5)
  world.set('-17 -61 33', 12)
  predictions.settle('multi_block_change', { chunkCoordinates: { x: -2, y: -4, z: 2 }, records: [(12 << 12) | (15 << 8) | (1 << 4) | 3] })
  assert.equal(world.get('-17 -61 33'), 0)
  predictions.acknowledge(5)
  assert.equal(world.get('-17 -61 33'), 12)
})

test('the plugin\'s debug lines are read back', () => {
  const log = [
    '[21:00:00] [Plugin Host/INFO]: [refract] Debug mode is on',
    '[21:00:01] [Plugin Host/WARN]: [refract] Bot: handler_failed s047_107 play clientbound set_slot (protocol 107, ID 0x16): bad slot',
    '[21:00:01] [Plugin Host/INFO]: [refract] trace Bot C>S play block_dig 0x07 10B => block_dig 0x29 11B | client start_destroy',
    '[21:00:02] [Plugin Host/INFO]: [refract] debug summary for Bot, 1.8.9 (protocol 47): 8 packets forwarded',
    '[21:00:02] [Plugin Host/INFO]: [refract]   handler_failed x1 s047_107 play clientbound set_slot (protocol 107, ID 0x16): bad slot',
    '[21:00:02] [Plugin Host/INFO]: [refract]   dropped_by_step: s763_764 S>C chunk_batch_start x17'
  ]
  assert.equal(faultLines(log, 'Bot').length, 1)
  assert.equal(translationFaults(log.join('\n')).length, 1)
  assert.equal(traceLines(log, /block_dig/).length, 1)
  assert.equal(traceLines(log, /set_slot/).length, 0)
  const [one] = summaries(log.join('\r\n'))
  assert.equal(one.faults.length, 1)
  assert.equal(one.lines.length, 2)
  assert.match(pluginConfig({ trace: true, username: 'Bot' }), /^debug = true\ntrace = true\ntrace_players = \["Bot"\]\n/)
  assert.equal(pluginConfig({ username: 'Bot' }), 'debug = true\n')
})

test('a packet that took the plugin too long is told with the largest packets of the stage', () => {
  const log = [
    '[06:59:28] [Plugin Host/INFO]: [refract] trace Bot S>C play open_window 0x3d 39B => open_window 0x14 56B',
    '[06:59:28] [Plugin Host/WARN]: Plugin refract ran over its time budget in net: ran past its 20 ms budget: 21.6 ms on the CPU, 21.7 ms on the wall clock (fault 1 of 5); report: C:\\Temp\\crash-reports/plugin-1.txt'
  ]
  assert.equal(overBudget(log), 'Plugin refract ran over its time budget in net: ran past its 20 ms budget: 21.6 ms on the CPU, 21.7 ms on the wall clock')
  assert.match(overBudget(['[06:58:22] [Plugin Host/WARN]: Plugin refract ran out of its budget in net: ran past its 3 ms budget (fault 1 of 5); report: x']), /3 ms budget$/)
  assert.equal(overBudget(log.slice(0, 1)), null)
  const by = packet => overBudget([`[06:58:22] [Plugin Host/WARN]: Plugin refract ran over its time budget in net: ran past its 20 ms budget, in ${packet} (fault 1 of 5); report: x`]).split(', in ')[1]
  assert.equal(by('play/minecraft:container_set_content to Bot, 214312 bytes'), 'play/minecraft:container_set_content to Bot, 214312 bytes')
  assert.equal(by('play packet 14 of protocol 47 from Bot, 12 bytes'), 'play packet 14 of protocol 47 (window_click) from Bot, 12 bytes')
  assert.equal(by('play packet 250 of protocol 47 from Bot, 0 bytes'), 'play packet 250 of protocol 47 from Bot, 0 bytes')
  const trace = traceLines([
    ...log,
    '[06:59:29] [Plugin Host/INFO]: [refract] trace Bot S>C play window_items 0x12 214312B => window_items 0x15 180000B | window 1',
    '[06:59:30] [Plugin Host/INFO]: [refract] trace Bot S>C play window_items 0x12 900B => window_items 0x15 900B | window 0',
    '[06:59:29] [Plugin Host/INFO]: [refract] trace Bot C>S play window_click 0x12 90B => nothing'
  ])
  assert.deepEqual(largestPackets(trace, 2), ['window_items to the client, 214,312 bytes', 'window_click to the server, 90 bytes'])
})

test('version differences of the clients', () => {
  assert.deepEqual([393, 401].map(predictsDrop), [false, true])
  assert.deepEqual([47, 107].map(readsWindowMinusTwo), [false, true])
  assert.deepEqual([578, 735].map(hitsFire), [false, true])
  assert.deepEqual([0, 8, 9, 35, 36, 39, 40].map(inventoryIndexToWindow), [36, 44, 9, 35, 8, 5, 45])
  assert.deepEqual([776, 777, 779].map(p => digStatus(p).stop), [2, 3, 3])
})

test('a click is predicted as vanilla does', () => {
  const some = n => ({ itemId: 7, itemCount: n, components: [], removeComponents: [] })
  const none = { itemCount: 0 }
  const slots = Array(46).fill(none).with(36, some(16)).with(20, some(5))
  let next = predictClick(slots, none, 36, 0, 0)
  assert.equal(next.cursor.itemCount, 16)
  assert.ok(isEmpty(next.slots[36]))
  assert.equal(predictClick(slots, none, 20, 1, 0).cursor.itemCount, 3)
  next = predictClick(slots, some(16), 20, 1, 0)
  assert.deepEqual([next.slots[20].itemCount, next.cursor.itemCount], [6, 15])
  next = predictClick(slots, some(62), 20, 0, 0)
  assert.deepEqual([next.slots[20].itemCount, next.cursor.itemCount], [64, 3])
  assert.ok(isEmpty(predictClick(slots, some(16), -999, 0, 0).cursor))
  assert.equal(predictClick(slots, some(16), -999, 1, 0).cursor.itemCount, 15)
  assert.deepEqual(Object.keys(predictClick(slots, none, 20, 2, 2).slots), ['20', '38'])
})

test('a shift click in the own window of a game that never tells moves the stack, or puts it on', () => {
  const screen = (protocol, has) => {
    const slots = Array(46).fill(null)
    for (const [n, name, itemCount] of has) slots[n] = { itemId: [...itemRegistry(protocol).rows.values()].find(r => r.name === name).id, itemCount }
    return new OwnScreen(protocol, { get: n => slots[n], set (n, s) { slots[n] = s } }, () => 0)
  }
  const after = (protocol, has, slot) => Object.fromEntries(Object.entries(predictIn(screen(protocol, has), null, slot, 0, 1).slots).map(([n, s]) => [n, s?.itemCount ?? 0]))
  for (const protocol of [47, 107, 340, 404, 754]) {
    assert.deepEqual(after(protocol, [[14, 'stone', 21], [38, 'stone', 5]], 14), { 14: 0, 38: 26 })
    assert.deepEqual(after(protocol, [[40, 'stone', 21]], 40), { 9: 21, 40: 0 })
    assert.deepEqual(after(protocol, [[9, 'iron_helmet', 1]], 9), { 5: 1, 9: 0 })
    // One goes on the head and the rest to the hotbar, where a pumpkin always has a face.
    assert.deepEqual(after(protocol, [[9, 'pumpkin', 20]], 9), protocol === 107 || protocol === 340 ? { 5: 1, 9: 0, 36: 19 } : { 9: 0, 36: 20 })
  }
  // The newer ones say what they show, so a short prediction is put right.
  assert.deepEqual(after(755, [[14, 'stone', 21]], 14), {})
})

test('digging times follow vanilla\'s formula', () => {
  assert.equal(breakMs({ hardness: 2, material: 'mineable/axe' }), 3000)
  assert.equal(breakMs({ hardness: 2, material: 'mineable/axe' }, 'axe', 5), 500)
  assert.equal(breakMs({ hardness: 3, material: 'incorrect_for_wooden_tool', harvestTools: { 9: true } }, 'pickaxe', 9), 750)
  assert.equal(breakMs({ hardness: 1.5, material: 'mineable/pickaxe', harvestTools: { 9: true } }), 7500)
  assert.equal(breakMs({ hardness: 3, material: 'mineable/pickaxe', harvestTools: { 9: true } }, 'axe', 5, 27), 2350)
  assert.equal(breakMs({ hardness: 0 }), 0)
})

test('every stage keeps the contract, and the dig list has every kind of wood', () => {
  assert.equal(new Set(STAGES.map(s => s.name)).size, STAGES.length)
  for (const s of STAGES) assert.ok(typeof s.run === 'function' && s.timeoutMs > 0 && /^[a-z-]+$/.test(s.name))
  const names = new Map(digList())
  for (const n of ['birch_log', 'birch_planks', 'birch_leaves', 'poplar_log', 'mangrove_leaves', 'dirt', 'diamond_ore']) assert.ok(names.has(n), n)
  assert.ok(digList(true).some(([n, tool]) => n === 'spruce_log' && tool === null))
})

test('a click on an entity sends what that version sends, in its order', () => {
  const sent = protocol => {
    const names = []
    hit({ protocol, wire: { write: name => names.push(name) } }, 5)
    return names
  }
  assert.deepEqual(sent(47), ['arm_animation', 'use_entity'])
  assert.deepEqual(sent(107), ['use_entity', 'arm_animation'])
  assert.deepEqual(sent(774), ['use_entity', 'arm_animation'])
  assert.deepEqual(sent(775), ['attack', 'arm_animation'])
})

test('a swing counts for the main arm of the player asked about', () => {
  assert.ok(isSwing({ name: 'animation', data: { entityId: 5, animation: 0 } }, 5))
  assert.ok(isSwing({ name: 'swing_animation', data: { entityId: 5, hand: 'main_hand' } }, 5))
  assert.ok(!isSwing({ name: 'animation', data: { entityId: 6, animation: 0 } }, 5))
  // The off hand, and the stars of a critical hit.
  for (const animation of [3, 4]) assert.ok(!isSwing({ name: 'animation', data: { entityId: 5, animation } }, 5))
  assert.ok(!isSwing({ name: 'swing_animation', data: { entityId: 5, hand: 'off_hand' } }, 5))
  assert.equal(moves([]), 0)
  assert.equal(moves([1000, 1001, 1200, 1400]), 3)
})

test('a 1.21.3 client moves first and confirms a teleport behind it', () => {
  const sent = []
  const client = { write (name) { sent.push(name) } }
  confirmsLast(client)
  for (const name of ['teleport_confirm', 'position_look', 'tick_end', 'position_look', 'teleport_confirm', 'tick_end']) client.write(name, {})
  // A confirmation that no move follows still goes.
  assert.deepEqual(sent, ['position_look', 'teleport_confirm', 'tick_end', 'position_look', 'teleport_confirm', 'tick_end'])
})

test('a mob\'s name is read from either driver, and only a client from 1.13 on may get a key', () => {
  const mineflayer = metadata => ({ bot: { entities: { 7: { metadata } } } })
  const modern = metadata => ({ world: { mobs: new Map([[7, { metadata: new Map(Object.entries(metadata)) }]]) } })
  assert.deepEqual(nameOf(mineflayer({ 2: 'Husk', 3: 0 }), 7), { name: 'Husk', always: false })
  assert.deepEqual(nameOf(mineflayer({ 2: '' }), 7), { name: null, always: false })
  assert.deepEqual(nameOf(modern({ custom_name: { text: 'Bob' }, custom_name_visible: true }), 7), { name: '{"text":"Bob"}', always: true })
  assert.deepEqual(nameOf(modern({}), 8), { name: null, always: false })
  assert.ok(says('{"translate":"entity.minecraft.husk"}', 'Husk', 'husk', 754))
  assert.ok(!says('entity.minecraft.husk', 'Husk', 'husk', 340))
  assert.ok(!says(null, 'Husk', 'husk', 754))
})

test('a 1.8 boat has the yaw of its stern, counted from east', () => {
  // 40 degrees and 90 less, in 256ths of a turn.
  assert.equal(Math.round(bow(107, { yaw: 28 })), 39)
  assert.equal(Math.round(bow(47, { yaw: -36 })), 39)
  assert.equal(bow(47, { yaw: -64 }), 0)
})

test('a boat\'s wood is read where and as each version has it', () => {
  assert.equal(woods(758).length, 6)
  assert.deepEqual([760, 761, 762].map(p => woods(p).indexOf('mangrove')), [6, 6, 7])
  const boat = (index, value) => ({ type: 'boat', data: { [index]: value } })
  assert.equal(woodOf(47, boat(8, 5)), null)
  // 1.9, 1.10, 1.14, 1.17 and 1.19.4.
  for (const [protocol, index] of [[107, 8], [210, 9], [477, 10], [755, 11]]) assert.equal(woodOf(protocol, boat(index, 5)), 'dark_oak')
  assert.equal(woodOf(762, boat(11, 5)), 'cherry')
  assert.equal(woodOf(758, boat(11, 6)), 'wood 6')
  assert.equal(woodOf(767, { type: 'chest_boat', data: [] }), 'oak')
  assert.deepEqual(['pale_oak_chest_boat', 'bamboo_raft'].map(type => woodOf(779, { type, data: null })), ['pale_oak', 'bamboo'])
})

test('listening to a client leaves it as it was', () => {
  class Client { seen = []; observe (name) { this.seen.push(name) } }
  const client = new Client()
  const heard = listen(client)
  client.observe('update_health', { health: 3 })
  heard.stop()
  client.observe('login', {})
  assert.deepEqual(client.seen, ['update_health', 'login'])
  assert.deepEqual(heard.since(0, /health/).map(p => p.data.health), [3])
  assert.equal(Object.hasOwn(client, 'observe'), false)
})

test('recipes come out of a Java map by the hash of their names', () => {
  const order = names => mapOrder(names.map(recipeId => ({ recipeId }))).map(r => r.recipeId)
  // The names the engine gives hash to 0, 1, 25 and 31, in tables of 16 slots.
  const cut = letters => `refract:cut/wecjyea${letters}`
  assert.deepEqual(order([cut('ab'), cut('aa')]), [cut('aa'), cut('ab')])
  assert.deepEqual(order([cut('ba'), cut('az'), cut('ab')]), [cut('ab'), cut('az'), cut('ba')])
  // "minecraft:a" is 31 * hash("minecraft") + 97; a name without a namespace is the same one.
  assert.deepEqual(order(['minecraft:b', 'a']), order(['b', 'minecraft:a']).map(n => n === 'b' ? 'minecraft:b' : 'a'))
})

test('a stonecutter sorts by name up to 1.21.1 and keeps the order later', () => {
  const ids = Object.fromEntries(['stone', 'stone_stairs', 'stone_bricks'].map(n => [n, minecraftData('1.16.5').itemsByName[n].id]))
  const wire = (name, itemCount = 1) => ({ present: true, itemId: ids[name], itemCount })
  const recipe = (n, takes, result) => ({ recipeId: `refract:cut/${n}`, type: 'minecraft:stonecutting', data: { ingredient: [wire(takes)], result: wire(result) } })
  const packet = { recipes: [recipe(0, 'stone', 'stone_stairs'), recipe(1, 'stone', 'stone_bricks'), recipe(2, 'stone_bricks', 'stone')] }
  assert.deepEqual(stonecutterRows(754, packet, wire('stone')).map(r => r.name), ['stone_bricks', 'stone_stairs'])
  assert.deepEqual(stonecutterRows(754, packet, null), [])
  const { stone, granite, dirt } = minecraftData('1.21.4').itemsByName
  const modern = { stoneCutterRecipes: [granite, dirt].map(i => ({ input: { ids: [stone.id] }, slotDisplay: { type: 'item_stack', data: { itemId: i.id, itemCount: 1 } } })) }
  assert.deepEqual(stonecutterRows(769, modern, { itemId: stone.id, itemCount: 1 }).map(r => r.name), ['granite', 'dirt'])
})

test('a window is known by its number or name, with the slots the client gives it', () => {
  assert.equal(menuNames(754)[23], 'stonecutter')
  assert.equal(menuNames(767)[24], 'stonecutter')
  assert.deepEqual(menuOf(404, 'open_window', { inventoryType: 'minecraft:chest', slotCount: 27 }), { kind: 'generic_9x3', size: 27 })
  const own = new Map([[36, { present: true, itemId: 1, itemCount: 4 }]])
  const screen = new Screen(754, { id: 3, kind: 'stonecutter', size: 2, title: '' }, { get: n => own.get(n) ?? null, set: (n, raw) => own.set(n, raw) })
  assert.equal(screen.total, 38)
  assert.equal(screen.read(screen.at(36)).itemCount, 4)
})

test('minecraft-data numbers the recipe types of 1.20.5 to 1.21.1 as the clients do', () => {
  for (const version of ['1.20.6', '1.21.1']) {
    const { packet_declare_recipes: [, [{ type: [, { type: [, fields] }] }]] } = minecraftData(version).protocol.play.toClient.types
    assert.equal(fields.find(f => f.name === 'type').type[1].mappings[19], 'minecraft:stonecutting')
  }
})

test('a rider sits only when the client has both it and its mount', () => {
  const spawn = entityId => ({ name: 'spawn_entity_living', data: { entityId } })
  const old = { name: 'attach_entity', data: { entityId: 2, vehicleId: 1, leash: false } }
  const newer = { name: 'set_passengers', data: { entityId: 1, passengers: [2] } }
  const gone = data => ({ name: 'entity_destroy', data })
  for (const sit of [old, newer]) {
    assert.equal(seats([spawn(1), sit, spawn(2)]).size, 0)
    assert.deepEqual([...seats([spawn(1), sit, spawn(2), sit])], [[2, 1]])
    assert.equal(seats([spawn(1), spawn(2), sit, gone({ entityIds: [2] }), spawn(2)]).size, 0)
    assert.equal(seats([spawn(1), spawn(2), sit, gone({ entityId: 1 })]).size, 0)
  }
  assert.equal(seats([spawn(1), spawn(2), newer, { name: 'set_passengers', data: { entityId: 1, passengers: [] } }]).size, 0)
  assert.equal(seats([spawn(1), spawn(2), old, { name: 'attach_entity', data: { entityId: 2, vehicleId: -1, leash: false } }]).size, 0)
})

test('another player is where the moves of each version put them', () => {
  const at = (protocol, ...packets) => {
    const sight = new Sight(protocol, 'u')
    sight.see({ name: 'spawn_entity', data: { entityId: 2, objectUUID: 'u', x: 1, y: 64, z: 1 } })
    for (const [name, data] of packets) sight.see({ name, data: { entityId: 2, ...data } })
    return [sight.body.x, sight.body.y, sight.body.z]
  }
  const step = (dX, dY, dZ) => ({ dX, dY, dZ })
  assert.deepEqual(at(776, ['rel_entity_move', step(4096, 0, -2048)]), [2, 64, 0.5])
  // Since 26.3 with the number of its steps, which is 0 for a move without a list.
  assert.deepEqual(at(777, ['rel_entity_move', { steps: 0, delta: step(4096, 0, -2048) }]), [2, 64, 0.5])
  assert.deepEqual(at(779, ['entity_move_look', { steps: 2, delta: [step(4096, 0, 0), step(4096, 4096, 0)] }]), [3, 65, 1])
  assert.deepEqual(at(776, ['sync_entity_position', { x: 5, y: 6, z: 7 }]), [5, 6, 7])
  assert.deepEqual(at(779, ['sync_entity_position', { position: { type: 'stepped', path: { steps: [{ position: { x: 1, y: 2, z: 3 } }, { position: { x: 5, y: 6, z: 7 } }] } } }]), [5, 6, 7])
})

test('a player who stands still says where they are every second', () => {
  const driver = new ModernDriver({ port: 1, protocol: 779, username: 'Still', trace: null, report: { parseErrors: [], handlerErrors: [], announced: null }, log: () => {} })
  const sent = []
  Object.assign(driver, { send: (name, p) => { if (name !== 'tick_end') sent.push([name, p?.x]) } })
  driver.observe('position', { x: 1, y: 64, z: 1, yaw: 0, pitch: 0, flags: {}, teleportId: 1 })
  assert.deepEqual(sent.splice(0), [['teleport_confirm', 1], ['position_look', 1]])
  for (let i = 0; i < 45; i++) driver.tick()
  assert.deepEqual(sent.splice(0), [['position', 1], ['position', 1]])
  driver.move = { x: 2 }
  for (let i = 0; i < 20; i++) driver.tick()
  assert.deepEqual(sent, [['position_look', 2]])
})

test('a tree of commands is read as strictly as Mojang\'s client reads it', () => {
  const literal = (name, ...children) => ({ flags: { command_node_type: 1 }, children, extraNodeData: { name } })
  const argument = (name, parser, registry, ...children) => ({ flags: { command_node_type: 2 }, children, extraNodeData: { name, parser, properties: registry && { registry } } })
  const nodes = [
    { flags: { command_node_type: 0 }, children: [1, 4] },
    literal('time', 2), literal('set', 3), argument('time', 'minecraft:time'),
    literal('recipe', 5, 6), argument('recipe', 'minecraft:resource', 'minecraft:recipe', 6), argument('damage', 'minecraft:resource', 'minecraft:damage_type')
  ]
  const tree = { nodes, rootIndex: 0 }
  assert.deepEqual(paths(tree).map(([words]) => words), ['/time', '/time set', '/time set <time>', '/recipe', '/recipe <recipe>', '/recipe <recipe> <damage>'])
  assert.deepEqual(unreadable(404, tree), ['/time set <time> has the parser minecraft:time', '/recipe <recipe> has the parser minecraft:resource', '/recipe <recipe> <damage> has the parser minecraft:resource'])
  assert.deepEqual(unreadable(757, tree), ['/recipe <recipe> has the parser minecraft:resource', '/recipe <recipe> <damage> has the parser minecraft:resource'])
  // 1.18.2 to 1.19.2 look nothing up, and neither does 26.4.
  for (const protocol of [758, 760, 778]) assert.deepEqual(unreadable(protocol, tree), [])
  assert.deepEqual(unreadable(761, tree), ['/recipe <recipe> looks up the registry minecraft:recipe', '/recipe <recipe> <damage> looks up the registry minecraft:damage_type'])
  assert.deepEqual(unreadable(777, tree, registriesIn('registry_data', { id: 'minecraft:damage_type' })), ['/recipe <recipe> looks up the registry minecraft:recipe'])
  assert.deepEqual(registriesIn('login', { dimensionCodec: { value: { 'minecraft:damage_type': {} } } }), ['minecraft:damage_type'])
  assert.deepEqual([393, 477, 758, 759].map(p => parsersOf(p)?.has('minecraft:nbt') ?? null), [true, false, false, null])
})

test('a block that breaks at one click takes as long as the attribute makes it', () => {
  // A note block by the best axe, which digs almost one and a half of them a tick.
  const slowest = () => Math.ceil(1 / (1.458 * 0.00081)) * 50
  assert.equal(pastOneClick(0.9, slowest), 0)
  assert.equal(pastOneClick(0.019, slowest), 1850)
})
