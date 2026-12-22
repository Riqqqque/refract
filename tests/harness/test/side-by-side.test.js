import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { sideBySide } from '../lib/side-by-side.js'

test('versions that play at the same time are all reported, in order, and none that failed is lost', async t => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-side-'))
  t.after(() => fs.rmSync(outDir, { recursive: true, force: true }))
  // What each does: report well, report a failure, report nothing, or report well and then end with an error.
  const does = {
    a: "setTimeout(() => say({ client: 'a', ok: true }), 200)",
    b: "say({ client: 'b', ok: false, error: 'chunks: none' }); process.exitCode = 1",
    c: "console.error('gone'); process.exit(3)",
    d: "say({ client: 'd', ok: true }); process.exitCode = 1",
    e: "say({ client: 'e', ok: true })"
  }
  const workers = []
  const said = []
  const results = await sideBySide(Object.keys(does), 2, {
    outDir,
    command: (client, worker, out) => {
      workers.push(worker)
      return ['-e', `const say = c => require('fs').writeFileSync(${JSON.stringify(out)}, JSON.stringify({ clients: [c] })); ${does[client]}`]
    },
    log: m => said.push(m)
  })
  assert.deepEqual(results.map(r => r.client), ['a', 'b', 'c', 'd', 'e'])
  assert.deepEqual(results.map(r => r.ok), [true, false, false, false, true])
  assert.match(results[2].error, /no report/)
  assert.equal(results[3].error, 'ended with 1')
  assert.deepEqual([...new Set(workers)].sort(), [0, 1])
  assert.equal(said.length, 5)
})
