import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { allowed, fill, librariesOf, offlineUuid, startLine } from '../lib/real-client/mojang.js'
import { chatPoint, rowsOf } from '../lib/real-client/chat.js'
import { LOADED, serverList } from '../lib/real-client/client.js'
import { SPOT, off, place, targets } from '../lib/real-client/clicks.js'
import { toolsReady } from '../lib/real-client/display.js'
import { meeting, shared } from '../lib/real-client/several.js'
import { PICTURE, galleryOf, pictures, spot } from '../lib/real-client/gallery.js'
import { startGate } from '../lib/real-client/gate.js'
import { asksWhatIsHeard, byMark, hears, judgeOf, playedIn } from '../lib/real-client/heard.js'
import { errors, inScene, newTroubles, rawKeys, shape, troubles, withoutUnread, inWords, withoutLateItems, withoutSoundEngine } from '../lib/real-client/logs.js'
import { outcome, table } from '../lib/real-client/table.js'
import { expected, itemsOf, ownPack } from '../lib/real-client/packs.js'
import { aim, fromMiddle, makePlayer, slotPoint } from '../lib/real-client/player.js'
import { stopwatch, timesInWords } from '../lib/real-client/times.js'
import { statesOf } from '../../../tools/textures/data.js'

test('library rules are read as the launcher reads them', () => {
  assert.equal(allowed(undefined), true)
  assert.equal(allowed([{ action: 'allow' }, { action: 'disallow', os: { name: 'osx' } }]), true)
  assert.equal(allowed([{ action: 'allow', os: { name: 'osx' } }]), false)
  assert.equal(allowed([{ action: 'allow' }, { action: 'disallow', os: { name: 'linux' } }]), false)
  assert.equal(allowed([{ action: 'allow', features: { is_demo_user: true } }]), false)
  assert.equal(allowed([{ action: 'allow', features: { is_demo_user: true } }], { features: { is_demo_user: true } }), true)
})

test('a text in the chat is found by the rows under it', () => {
  const display = { width: 1280, height: 720 }
  const log = ['[Client thread/INFO]: [CHAT] first', 'something else', '[Client thread/INFO]: [CHAT] [One] [Two]']
  const [x, y] = chatPoint(display, log, '[Two]')
  // "[One] " is 4 + 6 + 6 + 6 + 4 + 4 wide, "[Two]" 4 + 6 + 6 + 6 + 4, and the text starts at 2.
  assert.deepEqual([x, y], [2 * (2 + 30 + 13), 720 - 2 * 31])
  assert.equal(chatPoint(display, log, 'first')[1], y - 18)
  // Twelve higher since 1.9, and behind a bar since 1.19.
  assert.deepEqual(chatPoint(display, log, '[Two]', '1.12.2'), [x, y - 24])
  assert.deepEqual(chatPoint(display, log, '[Two]', '1.21.1'), [x + 4, y - 24])
  assert.throws(() => chatPoint(display, log, 'none'), /has no none/)
  // 60 letters of 6 don't fit in 320.
  assert.deepEqual(rowsOf(`${'a'.repeat(30)} ${'b'.repeat(30)}`), ['a'.repeat(30), 'b'.repeat(30)])
})

test('natives of older versions are unpacked and the rest goes on the classpath', () => {
  const found = librariesOf({
    libraries: [
      { name: 'a', downloads: { artifact: { path: 'a.jar' } } },
      { name: 'b', natives: { linux: 'natives-linux', windows: 'natives-windows-${arch}' }, downloads: { artifact: { path: 'b.jar' }, classifiers: { 'natives-linux': { path: 'b-linux.jar' }, 'natives-windows-64': { path: 'b-win.jar' } } } },
      { name: 'c', rules: [{ action: 'allow', os: { name: 'windows' } }], downloads: { artifact: { path: 'c.jar' } } }
    ]
  })
  assert.deepEqual(found.classpath.map(a => a.path), ['a.jar', 'b.jar'])
  assert.deepEqual(found.natives.map(a => a.path), ['b-linux.jar'])
})

const values = { auth_player_name: 'Someone', natives_directory: '/n', classpath: '/a.jar' }
const server = { host: '127.0.0.1', port: 30001 }

test('an older version is told the server and port', () => {
  const line = startLine({ mainClass: 'Main', minecraftArguments: '--username ${auth_player_name}' }, { values, jvm: ['-Xmx1G'], server, width: 1280, height: 720 })
  assert.deepEqual(line, ['-Xmx1G', '-Djava.library.path=/n', '-cp', '/a.jar', 'Main', '--username', 'Someone', '--width', '1280', '--height', '720', '--server', '127.0.0.1', '--port', '30001'])
})

test('a newer version joins by quick play', () => {
  const version = {
    mainClass: 'Main',
    arguments: {
      jvm: ['-cp', '${classpath}', { rules: [{ action: 'allow', os: { name: 'osx' } }], value: '-XstartOnFirstThread' }],
      game: ['--username', '${auth_player_name}',
        { rules: [{ action: 'allow', features: { is_demo_user: true } }], value: '--demo' },
        { rules: [{ action: 'allow', features: { is_quick_play_multiplayer: true } }], value: ['--quickPlayMultiplayer', '${quickPlayMultiplayer}'] }]
    }
  }
  const line = startLine(version, { values, server, width: 1280, height: 720 })
  assert.deepEqual(line, ['-cp', '/a.jar', 'Main', '--username', 'Someone', '--quickPlayMultiplayer', '127.0.0.1:30001'])
})

test('an argument without a value is an error', () => {
  assert.throws(() => fill('${nothing}', {}), /has no value/)
})

test('an offline name has the UUID a server gives it', () => {
  assert.equal(offlineUuid('Notch'), 'b50ad385-829d-3141-a216-7e7d7539ba7f')
})

const LOG = [
  '[12:00:00] [Client thread/INFO]: Setting user: Someone',
  '[12:00:01] [Client thread/WARN]: Skipping entity with id 42',
  '[12:00:02] [Client thread/WARN]: Skipping entity with id 43',
  '[12:00:03] [Render thread/ERROR]: Could not read packet',
  'java.lang.IndexOutOfBoundsException: Index 5',
  '\tat a.b(SourceFile:12)',
  '[12:00:04] [Client thread/INFO]: [CHAT] death.attack.fall and minecraft:stone at 1.5'
]

test('warnings and exceptions are found once each, with their trace', () => {
  const found = troubles(LOG)
  assert.deepEqual(found.map(t => [t.level, t.count, t.trace.length]), [['WARN', 2, 0], ['ERROR', 1, 2]])
  assert.deepEqual(newTroubles(LOG, [shape('Skipping entity with id 7')]).map(t => t.level), ['ERROR'])
})

test('an error in the log counts, but not what a client without an account says by itself', () => {
  const own = [
    '[12:00:05] [Yggdrasil Key Fetcher/ERROR]: Failed to request yggdrasil public key',
    'com.mojang.authlib.exceptions.MinecraftClientException: Failed to read from http://127.0.0.1:9/publickeys',
    '[12:00:06] [Render thread/ERROR]: Error while loading the narrator',
    '[12:00:07] [Render thread/ERROR]: ########## GL ERROR ##########',
    '[12:00:07] [Render thread/ERROR]: @ Render',
    '[12:00:07] [Render thread/ERROR]: 65547: X11: Standard cursor shape unavailable'
  ]
  assert.deepEqual(errors(troubles([...own, ...LOG])).map(t => t.text), ['Could not read packet'])
  // Another fault of the drawing is one.
  assert.equal(errors(troubles([own[own.length - 3], own[own.length - 2], '[12:00:07] [Render thread/ERROR]: 1281: Invalid value'])).length, 3)
})

test('a scene hears every error of the game but what it says of its sounds and as it loads', () => {
  const own = [
    '[12:00:06] [Render thread/ERROR]: Error while loading the narrator',
    '[12:00:07] [Sound engine/ERROR]: Allocate new source: Invalid name parameter.',
    "[12:00:07] [Thread-5/ERROR]: Channel null in method 'stop'",
    "[12:00:08] [Render thread/ERROR]: Couldn't load texture minecraft:textures/font/unicode_page_00.png"
  ]
  assert.equal(inScene(own, '1.16.5'), null)
  const trim = '[12:00:09] [Render thread/ERROR]: Failed to get element ResourceKey[minecraft:trim_pattern / minecraft:bolt]'
  assert.equal(inScene([...own, trim, trim], '1.20.1'), '2 times Failed to get element ResourceKey[minecraft:trim_pattern / minecraft:bolt]')
  assert.equal(inScene(['[12:00:09] [Render thread/ERROR]: Item entity 7 has no item?!'], '1.9.4'), null)
})

test('what the sound engine says by itself at a change of world is let through, on the versions known for it', () => {
  const at = (h, m, s) => h * 3600 + m * 60 + s
  const line = '[13:59:49] [Sound engine/ERROR]: Stop: Invalid name parameter.'
  const words = 'Stop: Invalid name parameter.'
  assert.deepEqual(withoutSoundEngine([line, ...LOG], [at(13, 59, 50)], '1.16.5'), { kept: LOG, heard: { [words]: 1 } })
  assert.deepEqual(withoutSoundEngine(['[00:00:01] [Sound engine/ERROR]: Stop: Invalid name parameter.'], [at(23, 59, 58)], '1.14.3').kept, [])
  // A version that hasn't said it on Mojang's own server stays red, and the line is counted.
  assert.deepEqual(withoutSoundEngine([line], [at(13, 59, 50)], '1.21.4'), { kept: [line], heard: { [words]: 1 } })
  // Six seconds away, with no change of world at all, or with anything else in it, it is an error.
  for (const [said, changes] of [[line, [at(13, 59, 43), at(13, 59, 55)]], [line, []],
    ['[13:59:49] [Sound engine/ERROR]: Play: Invalid name parameter.', [at(13, 59, 50)]],
    ['[13:59:49] [Sound engine/ERROR]: Stop: Invalid name parameter. Again', [at(13, 59, 50)]],
    ['[13:59:49] [Render thread/ERROR]: Stop: Invalid name parameter.', [at(13, 59, 50)]]]) {
    assert.deepEqual(withoutSoundEngine([said], changes, '1.16.5'), { kept: [said], heard: {} })
    assert.equal(errors(troubles([said])).length, 1)
  }

  // 1.13 gives its sound engine a thread without a name, a new one each time the sound starts.
  const start = (n) => `[13:07:3${n % 10}] [Thread-${n}/INFO]: OpenAL initialized.`
  const pair = (n) => [`[13:07:59] [Thread-${n}/ERROR]: Error in class 'Source'`, `[13:07:59] [Thread-${n}/ERROR]: Channel null in method 'stop'`]
  const left = [at(13, 7, 58)]
  assert.deepEqual(withoutSoundEngine([start(2), start(6), ...pair(6)], left, '1.13.1'), { kept: [start(2), start(6)], heard: { "Error in class 'Source'": 1, "Channel null in method 'stop'": 1 } })
  for (const [lines, version] of [[[start(2), start(6), ...pair(2)], '1.13.1'], [pair(6), '1.13.1'], [[start(6), ...pair(6)], '1.12.2']]) {
    assert.deepEqual(withoutSoundEngine(lines, left, version).kept, lines)
  }
})

test('an item drawn a frame before the game knows what it is is let through, and one that waits longer is not', () => {
  const said = id => `[14:00:00] [Client thread/ERROR]: Item entity ${id} has no item?!`
  const other = '[14:00:01] [Client thread/ERROR]: Something else'
  assert.deepEqual(withoutLateItems([said(834), other, said(834)], '1.9.4'), { kept: [other], late: 1 })
  // A version that hasn't said it on Mojang's own server.
  assert.deepEqual(withoutLateItems([said(834)], '1.12.2'), { kept: [said(834)], late: 1 })
  // Two frames or more, and never told what it is.
  const never = Array(4).fill(said(5))
  assert.deepEqual(withoutLateItems([...never, said(834)], '1.9.4'), { kept: never, late: 1 })
  // Too many of them to be chance.
  assert.deepEqual(withoutLateItems([said(1), said(2)], '1.9.4').kept, [])
  assert.deepEqual(withoutLateItems([said(1), said(2), said(3)], '1.9.4'), { kept: [said(1), said(2), said(3)], late: 3 })
})

test('a visit with nothing wrong but a line of the sound engine says on how many versions that was seen without Refract', () => {
  const line = '[13:59:49] [Sound engine/ERROR]: Stop: Invalid name parameter.'
  const judge = (lines, version) => {
    const { kept, heard } = withoutSoundEngine(lines, [13 * 3600 + 59 * 60 + 50], version)
    return inWords(errors(troubles(kept)), heard, version)
  }
  assert.deepEqual(judge([line], '1.21.4'), { error: 'Stop: Invalid name parameter. (seen without Refract on 19 other versions, not on this one)', onlySound: true })
  assert.deepEqual(judge([line], '1.16.5'), { error: null, onlySound: false })
  assert.deepEqual(judge([], '1.21.4'), { error: null, onlySound: false })
  // Not with another error, and not when it came at another time as well.
  assert.equal(judge([line, '[13:59:50] [Render thread/ERROR]: Something else'], '1.21.4').onlySound, false)
  const later = line.replace('13:59:49', '14:10:00')
  assert.deepEqual(judge([line, later], '1.21.4'), { error: 'Stop: Invalid name parameter.', onlySound: false })
  assert.deepEqual(judge([line, later], '1.16.5'), { error: 'Stop: Invalid name parameter.', onlySound: false })
})

test('the table counts how often the sound engine said it, and where', () => {
  const report = (heard, changes) => ({ checks: [], crashes: [], faults: [], troubles: [], joinedMs: 1, cleanLeave: true, soundEngine: { heard, changes } })
  const rows = [['1.14.3', report({ 'Stop: x.': 1 }, 3)], ['1.8.9', report({}, 3)], ['1.21.4', { ...report({}, 0), soundEngine: undefined }]].map(([version, r]) => ({ version, ...outcome(r, null) }))
  assert.match(table(rows), /The sound engine said "Stop: x\." 1 times in 6 changes of world, on 1\.14\.3\n$/)
  assert.doesNotMatch(table(rows.slice(1)), /sound engine/)
})

test('a packet left over when the player is gone is no error, and one in the game is', () => {
  const task = (second) => [`[12:01:0${second}] [Client thread/FATAL]: Error executing task`,
    'java.util.concurrent.ExecutionException: java.lang.NullPointerException',
    '\tat java.util.concurrent.FutureTask.report(FutureTask.java:122) ~[?:1.8.0_202]',
    'Caused by: java.lang.NullPointerException', '\tat bcy.a(SourceFile:444) ~[1.8.9.jar:?]', '\t... 3 more']
  const other = '[12:01:03] [Client thread/ERROR]: Something else'
  const again = '[12:01:05] [Client thread/INFO]: Connecting to 127.0.0.1, 31001'
  const lines = [...task(1), ...task(2), ...task(3), other, again, ...task(6)]
  const said = lines => errors(troubles(lines)).map(t => [t.text, t.count])
  // The player left after the first and joined again before the last.
  assert.deepEqual(said(withoutUnread(lines, [6])), [['Error executing task', 2], ['Something else', 1]])
  // One that doesn't join again is gone to the end.
  assert.deepEqual(said(withoutUnread(lines, [6, 20])), [['Error executing task', 1], ['Something else', 1]])
  assert.deepEqual(withoutUnread(lines, []), lines)
})

test('only a server whose settings say so offers 1.8 a pack', () => {
  assert.equal(expected('1.8.9', 'yes').late, 1)
  assert.deepEqual(expected('1.8.9', 'yes', { untouched: true }), { early: 0, late: 0, unasked: 0, fetched: 0 })
  assert.equal(expected('1.16.5', 'yes', { untouched: true }).late, 1)
})

test('a server with a pack of its own hands out one of both where the game holds only one', () => {
  for (const version of ['1.8.9', '1.12.2', '1.16.5', '1.20.2']) assert.deepEqual(expected(version, 'own'), { early: 1, late: 0, unasked: 0, fetched: 1, own: 0 }, version)
  for (const version of ['1.20.4', '1.21.4']) assert.deepEqual(expected(version, 'own'), { early: 1, late: 0, unasked: 0, fetched: 1, own: 1 }, version)
})

test('the newer sounds come in the one pack a game holds, or beside it with the same question', () => {
  for (const version of ['1.9.4', '1.16.5', '1.20.2']) assert.deepEqual(expected(version, 'sounds'), { early: 0, late: 1, unasked: 0, fetched: 1 }, version)
  for (const version of ['1.20.4', '26.2']) assert.deepEqual(expected(version, 'sounds'), { early: 0, late: 1, unasked: 0, fetched: 2 }, version)
  // 1.8 gets none, and the newest needs none.
  assert.equal(expected('1.8.9', 'sounds').fetched, 1)
  assert.equal(expected('26.4.1', 'sounds').fetched, 0)
})

test("the server's own pack is written as each game reads it", () => {
  const changes = { items: ['saddle'], blocks: ['tnt'] }
  const [older, newer] = ['1.12.2', '1.16.5'].map(version => ownPack(version, changes).toString('latin1'))
  assert.ok(older.includes('"layer0":"minecraft:items/diamond"') && older.includes('textures/blocks/own.png') && older.includes('{"variants":{"normal":{"model":"own"}}}'))
  assert.ok(newer.includes('"layer0":"minecraft:item/diamond"') && newer.includes('textures/block/own.png') && newer.includes('{"variants":{"":{"model":"minecraft:block/own"}}}'))
  const sounding = ownPack('1.16.5', { sounds: new Map([['block.new.step', { file: 'block/new/step1', bytes: Buffer.from('OggS') }]]) }).toString('latin1')
  assert.ok(sounding.includes('assets/own/sounds.json{"block.new.step":{"sounds":["own:block/new/step1"]}}') && sounding.includes('assets/own/sounds/block/new/step1.oggOggS'))
})

test('the server list is written as the game reads it', () => {
  assert.equal(serverList('R', 'a:1').toString('latin1'), '\x0a\0\0\x09\0\x07servers\x0a\0\0\0\x01\x08\0\x04name\0\x01R\x08\0\x02ip\0\x03a:1\0\0')
})

test('raw translation keys are found in chat', () => {
  assert.deepEqual(rawKeys(LOG), ['death.attack.fall'])
})

test('the player looks where it should', () => {
  assert.deepEqual(aim([0.5, 0, 0.5], [2.5, 1.62, 0.5]), [-90, 0])
  assert.deepEqual(aim([0, 0, 0], [0, 1.62, 5]).map(Math.abs), [0, 0])
  assert.equal(aim([0, 0, 0], [0, 0, 1.62])[1], 45)
})

test('slots are where the interface draws them', () => {
  const display = { width: 1280, height: 720 }
  assert.deepEqual(slotPoint(display, 'chest', { chest: 0 }), [(232 + 16) * 2, (96 + 26) * 2])
  assert.deepEqual(slotPoint(display, 'chest', { hotbar: 0 }), [(232 + 16) * 2, (96 + 152) * 2])
  assert.deepEqual(slotPoint(display, 'inventory', { hotbar: 8 }), [(232 + 160) * 2, (97 + 150) * 2])
  assert.deepEqual(slotPoint(display, 'crafting', { hotbar: 8 }), slotPoint(display, 'inventory', { hotbar: 8 }))
  assert.deepEqual(slotPoint(display, 'crafting', { grid: 4 }), [(232 + 56) * 2, (97 + 43) * 2])
  assert.deepEqual(slotPoint(display, 'crafting', { result: 0 }), [(232 + 132) * 2, (97 + 43) * 2])
  assert.deepEqual(fromMiddle(display, [-73, -40]), [640 - 146, 360 - 80])
})

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))
/** Waits until `ready` says so, and on a machine that stands still for a moment no less than it takes. */
const until = async (ready) => { for (const end = Date.now() + 20000; !ready() && Date.now() < end;) await sleep(5) }

test('the gate holds the client until it opens, then passes bytes both ways', async (t) => {
  const echo = net.createServer(s => s.on('data', d => s.write(Buffer.concat([Buffer.from('>'), d]))))
  await new Promise(resolve => echo.listen(0, '127.0.0.1', resolve))
  let open
  const gate = await startGate({ port: 0, to: echo.address().port, latencyMs: 20, open: () => new Promise(resolve => { open = resolve }) })
  t.after(() => { echo.close(); return gate.stop() })
  const client = net.connect({ port: gate.port, host: '127.0.0.1' })
  let heard = ''
  client.on('data', d => { heard += d })
  client.write('knock')
  await until(() => open)
  await sleep(150)
  assert.equal(heard, '')
  open()
  await until(() => heard.length >= '>knock'.length)
  assert.equal(heard, '>knock')
  // Such as the game fetching a pack. Nobody opens for this one, and it must not wait.
  const second = net.connect({ port: gate.port, host: '127.0.0.1' })
  const answer = new Promise(resolve => second.once('data', d => resolve(String(d))))
  second.write('again')
  assert.equal(await answer, '>again')
})

test('a game that is stopped at the gate is never let in, and the one started after it is', async (t) => {
  let heard = ''
  const server = net.createServer(socket => socket.on('data', d => { heard += d }))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  let open
  const gate = await startGate({ port: 0, to: server.address().port, open: () => new Promise(resolve => { open = resolve }) })
  t.after(() => { server.close(); return gate.stop() })
  const knock = async (says) => {
    const client = net.connect({ port: gate.port, host: '127.0.0.1' })
    client.on('error', () => {})
    client.write(says)
    await until(() => open)
    await sleep(100)
  }
  await knock('first')
  gate.hangUp()
  await knock('second')
  open()
  await until(() => heard.includes('second'))
  await sleep(100)
  assert.equal(heard, 'second')
})

test('every version says when it has loaded what it draws with', () => {
  for (const line of [
    'Created: 512x512 textures-atlas',
    'Created: 256x128x0 minecraft:textures/atlas/mob_effects.png-atlas',
    'Created: 1024x1024x0 minecraft:textures/atlas/gui.png-atlas'
  ]) assert.match(line, LOADED)
  assert.doesNotMatch('Created: 512x256x0 minecraft:textures/atlas/particles.png-atlas', LOADED)
})

test('a gate that loses packs passes on all a client said before it opened', async (t) => {
  let heard = ''
  const server = net.createServer(socket => socket.on('data', d => { heard += d }))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  let open
  const gate = await startGate({ port: 0, to: server.address().port, open: () => new Promise(resolve => { open = resolve }), losePacks: true })
  t.after(() => { server.close(); return gate.stop() })
  const client = net.connect({ port: gate.port, host: '127.0.0.1' })
  for (const said of ['handshake ', 'login ']) {
    client.write(said)
    await sleep(60)
  }
  await until(() => open)
  open()
  await until(() => heard.includes('login '))
  client.write('more')
  await until(() => heard.includes('more'))
  assert.equal(heard, 'handshake login more')
  assert.equal((await fetch(`http://127.0.0.1:${gate.port}/${'0a'.repeat(20)}.zip`)).status, 404)
  assert.equal(heard, 'handshake login more')
})

test('the gate lists the packs a client asks for', async (t) => {
  const server = net.createServer(socket => socket.once('data', () => socket.end('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n')))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const gate = await startGate({ port: 0, to: server.address().port })
  t.after(() => { server.close(); return gate.stop() })
  const name = `${'0a'.repeat(20)}.zip`
  assert.equal((await fetch(`http://127.0.0.1:${gate.port}/${name}`)).status, 404)
  assert.equal((await fetch(`http://127.0.0.1:${gate.port}/other.zip`)).status, 404)
  assert.deepEqual(gate.packs, [name])
})

test('a gallery has every look of a pack once, and each block has a place of its own', () => {
  assert.deepEqual(galleryOf(['1.16.5', '1.21.1'], '1.16.5'), ['1.16.5'])
  assert.deepEqual(galleryOf(['1.16.5', '1.21.1'], '26.4.1'), ['1.16.5', '1.21.1'])
  assert.deepEqual(galleryOf('1.16.5', '26.4.1'), ['1.16.5'])
  for (const version of ['1.8.9', '1.16.5']) {
    const all = pictures(version)
    for (const { states } of all) assert.ok(states.length > 0 && states.length <= PICTURE)
    const looks = all.filter(p => p.name.startsWith('looks')).flatMap(p => p.states)
    assert.equal(new Set(looks).size, looks.length)
    assert.ok(looks.some(s => s.startsWith('leaf_litter[')))
  }
  assert.equal(new Set(Array.from({ length: PICTURE }, (_, i) => spot(i).join())).size, PICTURE)
  assert.deepEqual(pictures('26.4.1'), [])
})

test('a scene shows the items a game lacks, and the newest game lacks none', () => {
  assert.deepEqual(itemsOf('newer', '26.4.1'), [])
  assert.ok(itemsOf('newer', '1.12.2').includes('trident'))
  assert.deepEqual(itemsOf('newer 1.12.2', '26.4.1'), itemsOf('newer', '1.12.2'))
  assert.deepEqual(itemsOf(['stone'], '26.4.1'), ['stone'])
})

test('a block to click has a place where the game moves no plant, and the player on its open side', () => {
  // Read in Mojang's own clients: a plant at 0 0 stands a quarter of a block to the west and north.
  assert.deepEqual(off(0, 0), [-0.25, -0.25])
  assert.ok(off(...SPOT).every(n => Math.abs(n) < 0.02))
  assert.deepEqual(['d', 'u', 'w', 'n', 'weds', ''].map(place), [
    { way: [0, 1], up: 0 }, { way: [0, 1], up: 2 }, { way: [1, 0], up: 1 }, { way: [0, 1], up: 1 }, { way: [0, -1], up: 0 }, { way: [0, 1], up: 1 }
  ])
})

test('each block is clicked in a few places on each kind of block it goes as', () => {
  const [litter] = statesOf('leaf_litter', { facing: 'north', segment_amount: '1' })[0]
  const [wire] = statesOf('tripwire', {})[0]
  const [stone] = statesOf('stone', {})[0]
  const aims = { leaf_litter: [[1, [4, 0.5, 4], 'd'], [1, [4, 0.5, 8], 'd'], [2, [8, 0.5, 8], 'd'], [12]] }
  const looks = Array.from({ length: 16 }, (_, i) => [litter + i, wire + i])
  const found = targets('1.19.2', { looks: [...looks, [stone, wire + 20]] }, aims)
  assert.deepEqual(found.map(f => [f.state, f.point, f.sides]), [
    ['leaf_litter[segment_amount=1,facing=north]', [0.25, 0.03125, 0.25], 'd'],
    ['leaf_litter[segment_amount=2,facing=north]', [0.25, 0.03125, 0.5], 'd'],
    ['leaf_litter[segment_amount=3,facing=north]', [0.5, 0.03125, 0.5], 'd']
  ])
})

test('the display is started when it is installed, and a failed installation is told', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-tools-'))
  const file = path.join(dir, 'display')
  try {
    await assert.rejects(toolsReady(file, 150), /Xvfb was not installed within/)
    setTimeout(() => fs.writeFileSync(file, '0\n'), 50)
    await toolsReady(file, 5000)
    fs.writeFileSync(file, '100\n')
    fs.writeFileSync(`${file}.log`, 'Get:1\nE: Unable to locate package xvfb\n')
    await assert.rejects(toolsReady(file, 5000), /Xvfb could not be installed: .*Unable to locate/)
  } finally {
    fs.rmSync(dir, { recursive: true })
  }
})

test('several players wait for each other, and not for one who has left', async () => {
  const meet = meeting(3)
  const seen = []
  const player = async (name, rounds) => {
    for (let round = 1; round <= rounds; round++) {
      await meet.all()
      seen.push(`${name}${round}`)
    }
    meet.leave()
  }
  await Promise.all([player('a', 3), player('b', 1), player('c', 3)])
  assert.deepEqual(seen.map(s => s.slice(1)), ['1', '1', '1', '2', '2', '3', '3'])
})

test('players on one server ask its console one after the other', async () => {
  let asking = 0
  const server = shared({
    ask: async (line) => {
      assert.equal(++asking, 1)
      await new Promise(resolve => setTimeout(resolve, 5))
      asking--
      if (line === 'bad') throw new Error('no answer')
      return line
    },
    stop: () => 'stopped'
  })
  const answers = await Promise.allSettled(['one', 'bad', 'two'].map(line => server.ask(line)))
  assert.deepEqual(answers.map(a => a.value ?? a.reason.message), ['one', 'no answer', 'two'])
  await server.stop()
  assert.equal(server.end(), 'stopped')
})

test('what a game played is read from its own log, in each form it has had', () => {
  // 1.8.9, 1.12.2 and 1.21.4.
  assert.deepEqual(playedIn('[23:10:01] [Client thread/DEBUG]: Playing sound minecraft:sounds/mob/cow/hurt1.ogg for event minecraft:mob.cow.hurt as channel 0f'), { event: 'minecraft:mob.cow.hurt', file: 'mob/cow/hurt1' })
  assert.deepEqual(playedIn('[23:10:01] [Client thread/DEBUG]: Playing sound minecraft:mob/cow/hurt1 for event minecraft:entity.cow.hurt as channel 0f'), { event: 'minecraft:entity.cow.hurt', file: 'mob/cow/hurt1' })
  assert.deepEqual(playedIn('[23:10:01] [Render thread/DEBUG]: Playing sound refract:block/deepslate/step1 for event refract:block.deepslate.step'), { event: 'refract:block.deepslate.step', file: 'block/deepslate/step1' })
  assert.equal(playedIn('[23:10:01] [Render thread/INFO]: [System] [CHAT] Playing sound a'), null)
})

test('a recording is the right one by its name or by its bytes', () => {
  const judge = judgeOf(
    { files: new Map([['old/name', 'aa'], ['step/stone1', 'bb'], ['entity/old1', 'dd']]), sounds: new Map([['entity.old', ['entity/old1']]]) },
    { files: new Map([['new/name', 'aa'], ['new/other', 'cc']]), sounds: new Map([['entity.new', ['new/name', 'new/other']]]) },
    () => 'entity.old'
  )
  assert.equal(judge('entity.new', { file: 'new/other' }), 'right')
  assert.equal(judge('entity.new', { file: 'old/name' }), 'right')
  assert.equal(judge('entity.new', { file: 'step/stone1' }), 'another')
  assert.equal(judge('entity.new', { file: 'entity/old1' }), 'own')
  assert.equal(judge('entity.new', undefined), 'nothing')
})

test('each sound of a list gets what was played after its mark, and a step waits for the right one', async () => {
  const lines = ['CHAT', '[CHAT] sound 0', ': Playing sound minecraft:a for event minecraft:x', '[CHAT] sound 1', '[CHAT] sound 2', ': Playing sound minecraft:b for event minecraft:y']
  assert.deepEqual([...byMark(lines)].map(([n, played]) => [n, played.map(p => p.file)]), [[0, ['a']], [1, []], [2, ['b']]])
  assert.ok(asksWhatIsHeard({ sounds: 'all' }) && asksWhatIsHeard({ steps: [{ wait: 1 }, { hears: 'x' }] }))
  assert.ok(!asksWhatIsHeard({ subtitles: true, steps: [{ wait: 1 }] }))
  const t = { client: { lines }, ears: { judge: (sound, p) => p.file === sound ? 'right' : 'another' }, sleep: () => new Promise(resolve => setTimeout(resolve, 5)) }
  assert.equal(await hears(t, 'b', 0, 20), 'b')
  await assert.rejects(hears(t, 'a', 4, 20), /played b for minecraft:y/)
  assert.equal(await hears(t, ['c', 'b'], 0, 20, { times: 1, moreMs: 1 }), 'b')
  await assert.rejects(hears(t, 'b', 0, 20, { times: 2, moreMs: 1 }), /the game played/)
  t.client.lines.push(t.client.lines.at(-1))
  await assert.rejects(hears(t, 'b', 0, 20, { times: 1, moreMs: 1 }), /^Error: 2 times, not 1/)
  // Another recording of the same sound does only where the step says so.
  t.ears.judge = () => 'own'
  await assert.rejects(hears(t, 'b', 0, 20), /the game played/)
  assert.equal(await hears(t, 'b', 0, 20, { own: true }), 'a')
})

test('a visit says how long each stage and check took, and how much of it was waiting for nothing', async () => {
  let now = 1000
  const stages = []
  const stage = stopwatch(stages, () => now)
  for (const [name, ms] of [['the server', 1500], ['the scenes', 200], [null, 0]]) { stage(name); now += ms }
  assert.deepEqual(stages, [{ name: 'the server', ms: 1500 }, { name: 'the scenes', ms: 200 }])

  const report = { stages, shots: [], checks: [] }
  const t = makePlayer({ client: { name: 'A', alive: () => true }, server: { feet: 0, command () {} }, display: { shot () {} }, shotsDir: '', report, log () {} })
  await t.check('waits', () => t.sleep(30))
  await t.check('waits for something', async () => { let left = 1; await t.until('it', () => left-- === 0, 1000) })
  assert.deepEqual(report.checks.map(c => [c.ok, c.waitedMs]), [[true, 30], [true, 0]])
  assert.ok(report.checks[0].ms >= 25 && report.checks[1].ms >= 90)
  const checks = [{ name: 'waits', ms: 31, waitedMs: 30 }, { name: 'waits for something', ms: 104, waitedMs: 0 }]
  assert.equal(timesInWords({ stages, checks }), 'the server 1.5 s, the scenes 0.2 s. the longest checks: waits for something 0.1 s (0.0 s of it fixed waits), waits 0.0 s (0.0 s of it fixed waits). fixed waits in all checks: 0.0 s.')
})
