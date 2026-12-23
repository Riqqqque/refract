// How the plugin gets the textures of newer blocks: a first start that fetches them from Mojang, a
// second that finds them, and every way the fetch can go wrong. No players.
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { startCalcite } from './backend.js'
import { repoRoot } from './paths.js'
import { portsFor } from './ports.js'

const READY = /Newer textures are ready/
const ENDED = /Newer textures are ready|No newer textures for (some )?players|Could not start fetching newer/
const FAULT = /ran past|budget|plugin-.*\.txt|panicked|disabled/

export const packsIn = dir => path.join(dir, 'plugins', 'refract', 'files', 'textures')

// The packs the engine names, as tools/textures/build.js noted them.
export function wantedPacks () {
  const made = JSON.parse(fs.readFileSync(new URL('../../../tools/textures/made.json', import.meta.url), 'utf8'))
  return made.packs.map(p => `${p.sha1}.zip`).sort()
}

// Servers that stand in for Mojang's and do one thing wrong each. `line` is what the log must say.
const WRONG = {
  missing: { answer: (req, res) => { res.writeHead(404); res.end() }, line: /answered 404/ },
  whole: { answer: (req, res) => { res.writeHead(200); res.end(Buffer.alloc(100000)) }, line: /gave the whole file/ },
  other: {
    answer: (req, res) => {
      const [, from, to] = /bytes=(\d+)-(\d+)/.exec(req.headers.range)
      res.writeHead(206)
      res.end(Buffer.alloc(to - from + 1))
    },
    line: /isn't what 26\.4\.1's client has there/
  },
  short: { answer: (req, res) => { res.writeHead(206); res.end('abc') }, line: /3 bytes came for part 1/ },
  cut: { answer: (req, res) => { res.writeHead(206, { 'content-length': 5000 }); res.write('abc', () => res.destroy()) }, line: /3 bytes came for part 1|fetching them failed/ },
  refused: { answer: null, line: /fetching them failed/ }
}

async function listen (answer, port) {
  const requests = []
  const server = http.createServer((req, res) => { requests.push({ url: req.url, ...req.headers }); answer(req, res) })
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve) })
  return { requests, stop: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections() }) }
}

/**
 * Hands out Minecraft's client as Mojang does, but late: `delay` is how many milliseconds for each part, or a
 * function that says how long one waits. With null it says that there is none. The first `atOnce` parts are there at once.
 */
export async function slowMojang (port, delay, { atOnce = 0 } = {}) {
  const recipe = fs.readFileSync(path.join(repoRoot(), 'engine', 'gen', 'textures.bin')).subarray(0, 200).toString('latin1')
  const [url] = /https:\/\/[\w./-]+client\.jar/.exec(recipe)
  let asked = 0
  const { stop } = await listen(async (req, res) => {
    if (delay === null) return res.writeHead(404).end()
    try {
      const part = fetch(url, { headers: { range: req.headers.range } }).then(async r => ({ status: r.status, body: Buffer.from(await r.arrayBuffer()) }))
      const wait = asked++ < atOnce ? null : typeof delay === 'number' ? sleep(delay) : delay()
      const [answer] = await Promise.all([part, wait])
      res.writeHead(answer.status)
      res.end(answer.body)
    } catch {
      res.destroy()
    }
  }, port)
  return { source: `http://127.0.0.1:${port}/client.jar`, stop }
}

// The name the pack behind `file` ought to have by its bytes, or "nothing".
async function served (port, file) {
  const answer = await fetch(`http://127.0.0.1:${port}/${file}`).catch(() => null)
  if (answer?.status !== 200) return 'nothing'
  return `${crypto.createHash('sha1').update(Buffer.from(await answer.arrayBuffer())).digest('hex')}.zip`
}

async function until (check, ms) {
  for (const deadline = Date.now() + ms; ; await sleep(50)) {
    const value = check()
    if (value || Date.now() > deadline) return value
  }
}

/** Runs every case on servers of its own, one after another. */
export async function runFetching ({ task, plugin, calcite, logDir, log, only }) {
  const ports = portsFor(task)
  const url = `http://127.0.0.1:${ports.spare[0]}/`
  fs.mkdirSync(logDir, { recursive: true })
  const cases = []
  const go = async (name, { config = '', capabilities, properties, dir, line, packs, quiet }) => {
    if (only && !only.includes(name)) return
    const own = dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'refract-textures-'))
    const problems = []
    const backend = await startCalcite({ port: ports.backend, plugin: dir ? null : plugin, calcite, dir: own, keep: true, capabilities, pluginConfig: config, calciteProperties: properties, copyLogTo: path.join(logDir, `${name}.log`) })
    let took
    try {
      const lines = () => backend.proc.lines
      const ended = await until(() => lines().find(l => ENDED.test(l)), quiet ? 3000 : 40000)
      if (quiet && ended) problems.push(`the log has ${ended}`)
      if (!quiet && !ended) problems.push('the log says nothing of how it went')
      if (line && !line.test(ended ?? '')) problems.push(`the log says ${ended}, expected ${line}`)
      await sleep(500)
      const said = lines().filter(l => ENDED.test(l)).length
      if (!quiet && said !== 1) problems.push(`${said} lines about how it went`)
      problems.push(...lines().filter(l => FAULT.test(l)))
      const there = fs.existsSync(packsIn(own)) ? fs.readdirSync(packsIn(own)).sort() : []
      if (JSON.stringify(there) !== JSON.stringify(packs ?? [])) problems.push(`the folder has ${JSON.stringify(there)}`)
      // The server hands out what it says is ready, and nothing before.
      for (const file of wantedPacks()) {
        const got = await served(ports.backend, file)
        const want = line === READY ? file : 'nothing'
        if (got !== want) problems.push(`the server gives ${got} for ${file}`)
      }
      took = lines().filter(l => /Done \(|Fetching the textures|Newer textures are/.test(l)).map(l => l.replace(/^\[([\d:]+)\].*?: /, '$1 '))
      cases.push({ name, problems, took, dir: own })
      log(`fetch ${name}: ${problems.length ? problems.slice(0, 4).join(' | ') : 'ok'} ${took.join(' / ')}`)
    } finally {
      await backend.stop()
      if (!dir && name !== 'first') fs.rmSync(own, { recursive: true, force: true })
    }
    return own
  }

  const packs = wantedPacks()
  // From Mojang, for real: two megabytes.
  const first = await go('first', { line: READY, packs })
  if (first) {
    const dead = `newer_textures_source = "${url}"\n`
    // Nothing listens there, so a start that still fetches fails.
    await go('second', { dir: first, config: dead, line: READY, packs })
    await go('no-memory', { dir: first, config: dead, capabilities: '[plugins.refract]\ndeny = ["persistence"]\n', line: READY, packs })
    // It can make them again only with its memory, which the last case took.
    const capabilities = fs.readFileSync(path.join(repoRoot(), 'plugin', 'capabilities.toml'), 'utf8')
    fs.writeFileSync(path.join(packsIn(first), packs[0]), 'half a pack')
    fs.writeFileSync(path.join(packsIn(first), `${'0'.repeat(40)}.zip`), 'an older one')
    fs.writeFileSync(path.join(packsIn(first), 'mine.zip'), 'not ours')
    await go('damaged', { dir: first, capabilities, line: READY, packs: [...packs, 'mine.zip'].sort() })
    fs.copyFileSync(path.join(packsIn(first), packs[1]), path.join(packsIn(first), packs[2]))
    await go('swapped', { dir: first, capabilities, line: READY, packs: [...packs, 'mine.zip'].sort() })
    fs.rmSync(first, { recursive: true, force: true })
  }
  for (const [name, { answer, line }] of Object.entries(WRONG)) {
    const server = answer && await listen(answer, ports.spare[0])
    try {
      await go(name, { config: `newer_textures_source = "${url}client.jar"\n`, line })
    } finally {
      await server?.stop()
    }
  }
  await go('off', { config: 'newer_textures = false\n', quiet: true })
  // Strict mode loads a prebuilt plugin only if it is trusted, and then grants it what it declares.
  await go('strict', { properties: { 'require-trusted-plugins': true, 'trusted-plugins': 'refract' }, line: READY, packs })
  await go('no-http', { capabilities: '[plugins.refract]\ndeny = ["net_http"]\n', line: /isn't granted `net_http`/ })
  await go('no-files', { capabilities: '[plugins.refract]\ndeny = ["files"]\n', line: /isn't granted `files`/ })
  return { ok: cases.length > 0 && cases.every(c => !c.problems.length), cases }
}
