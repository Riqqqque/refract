import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import minecraftData from 'minecraft-data'
import blockFor from 'prismarine-block'
import registryFor from 'prismarine-registry'
import { framePacket, readVarInt, scanFrames } from '../lib/framing.js'
import { clientLibrary } from '../lib/versions.js'
import { correctPackets, droppedItem, entityName, northernEdge, onePerTick, prepareRegistry, runBot, signBlock, signChat, verifyMove } from '../lib/bot.js'

test('the server snapshot must confirm the exact move and clear the hotbar', () => {
  const move = { from: 36, to: 9, item: 'dirt', count: 1 }
  const slots = Array(63).fill(null)
  assert.throws(() => verifyMove(slots, 27, move), /server slot 9/)
  slots[27] = { name: 'dirt', count: 2 }
  assert.throws(() => verifyMove(slots, 27, move), /expected 1 dirt/)
  slots[27].count = 1
  slots[54] = slots[27]
  assert.throws(() => verifyMove(slots, 27, move), /slot 36/)
  slots[54] = null
  verifyMove(slots, 27, move)
  assert.throws(() => verifyMove(slots.slice(1), 27, move), /missing player slots/)
})

test('1.8 reads the actual drop at metadata index 10 and waits for the slot', () => {
  const registry = registryFor('1.8.9')
  const entity = { metadata: { 8: { blockId: 1, itemCount: 1 } } }
  assert.equal(droppedItem(entity, registry, 47), null)
  entity.metadata[10] = { blockId: 264, itemCount: 3, itemDamage: 0 }
  const item = droppedItem(entity, registry, 47)
  assert.deepEqual([item.name, item.count], ['diamond', 3])
})

test('1.13.1 keeps short slots with the server registry and leaves other bots alone', () => {
  const registry = registryFor('1.13.1')
  const untouched = registryFor('1.13.1')
  const wire = registry.protocol
  prepareRegistry(registry, 401)
  assert.equal(registry.protocol, wire)
  assert.equal(registry.version.version, 401)
  assert.equal(registry.itemsByName.writable_book.id, 692)
  assert.equal(untouched.itemsByName.writable_book.id, 687)
  assert.equal(registry.blocksArray.length, 598)
  const drop = droppedItem({ metadata: { 6: { itemId: 481, itemCount: 3 } } }, registry, 401)
  assert.deepEqual([drop.name, drop.count], ['diamond', 3])
})

test('1.17 and 1.17.1 read the height of a section below 0', () => {
  const read = (protocol, y) => {
    const client = new EventEmitter()
    const packet = { chunkCoordinates: { x: 0, z: 0, y }, records: [] }
    correctPackets(client, protocol)
    client.emit('packet', packet, { name: 'multi_block_change' })
    return packet.chunkCoordinates.y
  }
  assert.deepEqual([755, 756].map(p => read(p, 1048572)), [-4, -4])
  assert.equal(read(756, 3), 3)
  assert.equal(read(757, -4), -4)
})

test('blocks before 1.13 have the box of their own metadata, and 1.8 its own ladder and lily pad', () => {
  const boxes = (version, protocol, id, metadata) => {
    const registry = registryFor(version)
    prepareRegistry(registry, protocol)
    return blockFor(registry).fromStateId(id * 16 + metadata, 0).shapes
  }
  assert.deepEqual(boxes('1.8.9', 47, 65, 4), [[0.875, 0, 0, 1, 1, 1]])
  assert.deepEqual(boxes('1.8.9', 47, 65, 3), [[0, 0, 0, 1, 1, 0.125]])
  assert.deepEqual(boxes('1.8.9', 47, 111, 0), [[0, 0, 0, 1, 0.015625, 1]])
  assert.deepEqual(boxes('1.12.2', 340, 65, 4), [[0.8125, 0, 0, 1, 1, 1]])
  assert.deepEqual(boxes('1.12.2', 340, 1, 0), [[0, 0, 0, 1, 1, 1]])
})

test('a bot digs a double slab, a gate and a mushroom before 1.13 as long as the game does', () => {
  const hardness = (version, protocol, id, metadata = 0) => {
    const registry = registryFor(version)
    prepareRegistry(registry, protocol)
    return blockFor(registry).fromStateId(id * 16 + metadata, 0).hardness
  }
  assert.deepEqual([43, 183, 99, 111, 1].map(id => hardness('1.12.2', 340, id)), [2, 2, 0.2, 0, 1.5])
  assert.deepEqual([43, 183, 99, 111, 1].map(id => hardness('1.8.9', 47, id)), [2, 2, 0.2, 0, 1.5])
})

test('legacy sign and entity names match the client registry', () => {
  for (const protocol of [47, 107, 108, 109, 110, 210, 315, 316, 335, 338, 340, 393, 401, 404, 477, 485]) {
    const data = minecraftData(clientLibrary(protocol).version)
    assert.ok(data.blocksByName[signBlock(protocol)], String(protocol))
    const names = data.entitiesArray.map(e => entityName(e.name))
    for (const target of ['cow', 'sheep', 'armor_stand', 'item']) assert.ok(names.includes(target), protocol + ' ' + target)
  }
  assert.notEqual(entityName('item_frame'), 'item')
  assert.equal(clientLibrary(108).version, '1.9.1-pre2')
})

test('exploration checks new northern rows on the actual sprint path', () => {
  const columns = [{ chunkX: '2', chunkZ: '-9' }, { chunkX: '2', chunkZ: '0' }, { chunkX: '3', chunkZ: '-12' }]
  assert.equal(northernEdge(columns, 2), -9)
  columns.push({ chunkX: '2', chunkZ: '-10' })
  assert.equal(northernEdge(columns, 2), -10)
  assert.throws(() => northernEdge(columns, 4), /no loaded columns/)
})

test('a malformed packet during concurrent logins is attributed only to its client', async t => {
  const server = net.createServer(socket => {
    let input = Buffer.alloc(0)
    socket.on('data', function receive (data) {
      input = Buffer.concat([input, data])
      const [hello, login] = scanFrames(input).frames
      if (!login) return
      socket.off('data', receive)
      const protocol = readVarInt(hello.payload, hello.idSize).value
      const reason = Buffer.from('{"text":"stop"}')
      const extra = protocol === 47 ? [1] : []
      socket.end(framePacket(0, Buffer.from([reason.length, ...reason, ...extra])))
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const [bad, clean] = await Promise.all([47, 401].map(version =>
    runBot({ port: server.address().port, version, stages: ['login'], timeoutMs: 3000 })))
  assert.equal(bad.parseErrors.length, 1)
  assert.equal(bad.parseErrors[0].kind, 'trailing bytes')
  assert.equal(bad.parseErrors[0].state, 'login')
  assert.deepEqual(clean.parseErrors, [])
  assert.ok(!bad.ok && !clean.ok)
})

// Stop after the handshake. This checks the real bot's outgoing wire bytes,
// without treating the loopback listener as a successful Minecraft session.
test('the gameplay bot really announces the selected protocol', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-wire-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const seen = []
  const server = net.createServer(socket => {
    let bytes = Buffer.alloc(0)
    function read (data) {
      bytes = Buffer.concat([bytes, data])
      const [hello] = scanFrames(bytes).frames
      if (!hello) return
      socket.off('data', read)
      seen.push([hello.id, readVarInt(hello.payload, hello.idSize)?.value])
      socket.end()
    }
    socket.on('data', read)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  for (const version of [47, 108, 485]) {
    const trace = path.join(dir, version + '.log')
    const report = await runBot({ port: server.address().port, version, stages: ['login'], timeoutMs: 3000, trace })
    assert.deepEqual(seen.shift(), [0, version])
    assert.equal(report.client.announced, version)
    assert.equal(report.ok, false)
  }
})

test('a bot moves at most once before its tick ends', () => {
  const sent = []
  const client = { write: (name) => { sent.push(name) } }
  onePerTick(client)
  // The late answer to a teleport comes between two ticks.
  for (const name of ['position', 'tick_end', 'position_look', 'position', 'swing', 'tick_end', 'look', 'tick_end']) client.write(name, {})
  assert.deepEqual(sent, ['position', 'tick_end', 'position_look', 'swing', 'tick_end', 'look', 'tick_end'])
})

test('only a game with a chat session begins a new one on the next server', () => {
  const keys = { expiresOn: new Date(1), public: { export: () => Buffer.alloc(1) }, signatureV2: Buffer.alloc(1) }
  for (const [protocol, begun] of [[759, []], [760, []], [761, ['chat_session_update']]]) {
    const sent = []
    const client = Object.assign(new EventEmitter(), { write: name => sent.push(name), _lastSeenMessages: [], _signatureCache: [] })
    signChat(client, protocol, 'a-b', keys)
    client.emit('login')
    client.emit('login')
    assert.deepEqual([client.profileKeys, sent], [keys, begun])
  }
})
