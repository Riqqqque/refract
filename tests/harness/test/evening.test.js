import assert from 'node:assert/strict'
import test from 'node:test'
import { glide, lookVector } from '../lib/evening/glide.js'
import { fly, open, roam } from '../lib/evening/land.js'
import { homeOf, numbers } from '../lib/evening/player.js'
import { averages, orderOf } from '../lib/evening/pair.js'
import { growing, readMspt, readProfile, readThreads, readTicks, summarize, told } from '../lib/evening/summary.js'

/** A client on land where `solid(x, y, z)` says what is there. */
function clientOn (solid, at) {
  const sent = []
  return {
    sent, at,
    alive () {}, selfId: () => 1, write () {}, inAir () {},
    position () { return { ...this.at } },
    block: p => solid(p.x, p.y, p.z) ? { air: false, name: 'stone' } : { air: true, name: 'air' },
    soar (p, onGround) { this.at = { x: p.x, y: p.y, z: p.z }; sent.push({ ...p, onGround }) }
  }
}

test('an elytra carries a player far for the height it takes', () => {
  assert.equal(Math.round(lookVector(0, 0).z), 1)
  let motion = { x: 0, y: -0.1, z: 0 }
  let [far, down] = [0, 0]
  for (let n = 0; n < 400; n++) { motion = glide(motion, 0, n < 25 ? 35 : 4); far += motion.z; down -= motion.y }
  assert.ok(far > 400 && far < 600, `${far} blocks`)
  assert.ok(down > 40 && down < 90, `${down} blocks down`)
  assert.ok(Math.abs(motion.x) < 1e-9)
})

test('a flight ends before the hill, not in it', async () => {
  const hill = clientOn((x, y, z) => y < 0 || z >= 12, { x: 0.5, y: 30, z: 0.5 })
  await fly(hill, 0, 4000)
  assert.ok(hill.at.z <= 11.7, `${hill.at.z}`)
  assert.ok(hill.sent.every(p => !p.onGround))
})

test('a flier the server puts back goes on from there', async () => {
  const sky = clientOn((x, y, z) => y < 0 || z >= 30, { x: 0.5, y: 60, z: 0.5 })
  const { soar } = sky
  let back = null
  sky.soar = function (p, onGround) {
    soar.call(this, p, onGround)
    if (!back && p.z > 5) { back = this.sent.length; this.at = { x: 0.5, y: 60, z: 0.5 } }
  }
  await fly(sky, 0, 2500)
  const next = sky.sent[back]
  assert.ok(next.z < 1 && next.y > 59, JSON.stringify(next))
})

test('on foot a player steps up one block and never stands in one', async () => {
  const solid = (x, y, z) => y < (z >= 3 ? 1 : 0)
  const walker = clientOn(solid, { x: 0.5, y: 0, z: 0.5 })
  await roam(walker, 0, 1800, () => 0)
  assert.equal(walker.at.y, 1)
  assert.ok(walker.at.z > 4)
  for (const p of walker.sent) for (const dz of [-0.3, 0.3]) assert.ok(open(walker, p.x, p.y + 0.01, p.z + dz), JSON.stringify(p))
})

test('a walker who died goes on from the spawn', async () => {
  const walker = clientOn((x, y, z) => y < 0, { x: 0.5, y: 0, z: 0.5 })
  const { soar } = walker
  let died = null
  walker.soar = function (p, onGround) {
    soar.call(this, p, onGround)
    if (!died && this.sent.length === 10) { died = 10; this.at = { x: 100.5, y: 0, z: 0.5 } }
  }
  await roam(walker, 0, 1000, () => 0)
  assert.ok(walker.sent.slice(died).every(p => p.x > 100), JSON.stringify(walker.sent[died]))
})

test('every player has a house of their own, and the same evening each time', () => {
  assert.equal(new Set(Array.from({ length: 110 }, (_, n) => JSON.stringify(homeOf(n)))).size, 110)
  const [a, b] = [numbers(7), numbers(7)]
  for (let n = 0; n < 20; n++) { const x = a(); assert.equal(x, b()); assert.ok(x >= 0 && x < 1) }
})

test('what `/profile plugins` and `/mspt` say is read', () => {
  const profile = readProfile(['Plugins  (1, since each loaded; ms/t is own time a tick over the last minute)', '  refract 0.1.0 (native)  2.40 ms/t  269089 calls  32.0 µs a call  max 24.44 ms  1 over budget, 2 faults  heap 15 KB', '    by handler: net 8618.95 ms (100%)  ·  on_load 3.31 ms (0%)'])
  assert.deepEqual({ ...profile, heap: Math.round(profile.heap * 1024) }, { perTick: 2.4, calls: 269089, perCall: 0.032, longest: 24.44, overBudget: 1, faults: 2, heap: 15, handlers: { net: 8618.95, on_load: 3.31 } })
  assert.equal(readProfile(['Plugins  (0)']), null)
  assert.deepEqual(readMspt(['  10s avg 5.74  p50 3.56  p95 17.82  p99 26.19  max 31.12 ms', '   1m avg 5.37  p50 3.34  p95 17.02  p99 49.71  max 75.42 ms']), { avg: 5.37, p50: 3.34, p95: 17.02, p99: 49.71, max: 75.42 })
})

test('the ticks of a profile are told whole, and Refract in them', () => {
  const ticks = Array.from({ length: 100 }, (_, n) => [(n + 1) * 1e6, n * 1e5])
  assert.deepEqual(readTicks({ ticks }), { ticks: 100, late: 50, whole: { mean: 50.5, middle: 51, p95: 96, p99: 100, most: 100 }, refract: { mean: 4.95, middle: 5, p95: 9.5, p99: 9.9, most: 9.9 } })
  assert.equal(readTicks(null), null)
})

test('what a thread ran and waited is told for each tick', () => {
  const samples = [{ threads: { 'Server thread': [1000, 50] } }, {}, { threads: { Light: [30, 0], 'Server thread': [5000, 450], Saver: [0, 0] } }]
  assert.deepEqual(readThreads(samples, 100), [['Server thread', 40, 4], ['Light', 0.3, 0]])
  assert.equal(readThreads([{}, {}], 100), null)
  assert.equal(readThreads(samples, undefined), null)
})

test('an evening comes down to memory a player, and what stayed after they left', () => {
  const samples = [[0, 100], [5, 100], [20, 180], [30, 200], [40, 220], [50, 240], [65, 150], [75, 140]].map(([at, mb]) => ({ at, private: mb, resident: mb, cpu: at / 1000, load: 0.5 }))
  const s = summarize({ players: 10, samples, profiles: [], late: [], stray: [], marks: { empty: 0, coming: 10, playing: 20, leaving: 60, left: 60, end: 80 }, people: [{ protocol: 47, joins: 2, joinMs: [300, 400], did: { build: 3 }, failed: { chest: ['never opened'] }, lost: [], far: 12, parseErrors: [], handlerErrors: [] }] })
  assert.deepEqual(s.memory, { empty: 100, quarters: [180, 200, 220, 240], most: 240, left: 140, perPlayer: 14, grew: 4 })
  assert.equal(growing(s, 4), null)
  assert.match(growing(s, 3), /^KEEPS GROWING: 180, 200, 220, 240 MiB .* 4 MiB more for each player/)
  assert.match(growing({ memory: { quarters: [180, null, 220, 240], grew: 24 } }, 30), /isn't known/)
  assert.deepEqual([s.done, s.failed, s.refract], [{ build: 3 }, { chest: ['47: never opened'] }, null])
  assert.ok(told(s).some(l => l.includes('chest failed 1x: 47: never opened')))
})

test('two builds play in turn, so that a machine that slows down does so for both', () => {
  assert.deepEqual(orderOf(2), ['before', 'after', 'after', 'before'])
  const evening = (name, whole, refract, perCall) => ({ name, summary: { ticks: { whole: { mean: whole }, refract: { mean: refract } }, refract: { perCall } } })
  const both = averages([evening('before', 80, 20, 0.018), evening('after', 70, 10, 0.009), evening('after', 72, 12, 0.011), evening('before', 82, 22, 0.02)])
  assert.deepEqual(both, { before: { refract: 21, each: [20, 22], perCall: 19, rest: 60 }, after: { refract: 11, each: [10, 12], perCall: 10, rest: 60 } })
})
