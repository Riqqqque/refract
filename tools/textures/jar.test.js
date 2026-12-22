import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fetched } from './jar.js'

test('a file is fetched again when it does not come whole, and once when it does', async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-jar-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  const answers = [[503, ''], [200, 'half'], [200, 'whole']]
  let asked = 0
  const server = http.createServer((_, response) => {
    const [status, body] = answers[Math.min(asked++, 2)]
    response.writeHead(status).end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const url = `http://127.0.0.1:${server.address().port}/client.jar`
  const sum = createHash('sha1').update('whole').digest('hex')
  const file = path.join(folder, 'clients', 'a.jar')
  assert.equal(await fetched(file, url, sum), file)
  assert.equal(fs.readFileSync(file, 'utf8'), 'whole')
  assert.equal(asked, 3)
  await fetched(file, url, sum)
  assert.equal(asked, 3)
  // One that broke since is fetched again.
  fs.writeFileSync(file, 'broken')
  await fetched(file, url, sum)
  assert.equal(fs.readFileSync(file, 'utf8'), 'whole')
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['a.jar'])
})
