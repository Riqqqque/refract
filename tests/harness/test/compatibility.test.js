import assert from 'node:assert/strict'
import test from 'node:test'
import { directClients, directResult, directResults, minimum, realClientResult, refresh } from '../lib/compatibility.js'
import { PROTOCOLS, toProtocol } from '../lib/versions.js'

test('joining alone never certifies gameplay', () => {
  const report = { protocol: 573, announced: 573, ok: true, leftCleanly: true, stages: ['login:pass', 'spawn:pass', 'chunks:pass'] }
  assert.deepEqual(directResult(report), { join: true, play: false })
  assert.throws(() => directResult({ ...report, announced: 477 }), /matching handshake/)
  assert.throws(() => directResult({ ...report, announced: undefined }), /matching handshake/)
  const rest = 'move chat blocks inventory entities container weather sign tablist damage death dimension explore stay leave'
  report.stages.push(...rest.split(' ').map(name => name + ':pass'))
  assert.deepEqual(directResult(report), { join: true, play: true })
  const unresolved = { ...report, translations: { issues: [{ reason: 'unknown sound event' }] } }
  assert.deepEqual(directResult(unresolved), { join: false, play: false })
  assert.equal(directResult({ ...report, leftCleanly: false }).play, false)
  assert.equal(directResult({ ...report, ok: false }).play, false)
  assert.throws(() => directResults([report], 'explicit-grant'), /default one-file/)
  assert.equal(directResults([report], 'drop-in')[573].play, true)
  const failed = { ...report, ok: false, stages: [] }
  assert.deepEqual(directResults([failed, report])[573], { join: false, play: false })
})

test('only a whole tour in Mojang\'s own client counts as one', () => {
  const report = { version: '1.12.2', server: 'calcite', ok: true, checks: [{ name: 'pack: yes', ok: true }, { name: 'play on after joining again', ok: true }] }
  assert.deepEqual(realClientResult(report), { 340: { client: '1.12.2' } })
  assert.deepEqual(realClientResult({ ...report, ok: false, checks: [] }), { 340: { client: false } })
  assert.throws(() => realClientResult({ ...report, checks: report.checks.slice(0, 1) }), /whole tour/)
  assert.throws(() => realClientResult({ ...report, server: 'vanilla' }), /on Calcite/)
  assert.throws(() => realClientResult({ ...report, version: '1.7.10' }), /on Calcite/)
})

test('the README chart and release table match recorded results', () => refresh({}, true))

test('the direct matrix covers every enabled protocol including native', () => {
  const protocols = directClients().map(toProtocol)
  assert.deepEqual(protocols, PROTOCOLS.filter(id => id >= minimum).reverse())
  assert.deepEqual(protocols.slice(0, 5), [779, 778, 777, 776, 775])
  assert.equal(minimum, 47)
  assert.deepEqual(protocols.slice(-14), [404, 401, 393, 340, 338, 335, 316, 315, 210, 110, 109, 108, 107, 47])
  assert.equal(new Set(protocols).size, protocols.length)
  assert.deepEqual(protocols.filter(id => id >= 477 && id <= 498), [498, 490, 485, 480, 477])
})
