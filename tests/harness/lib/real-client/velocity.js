// Two Calcite with Refract behind a real Velocity, and what a player does who goes from one to the other and back.
// How an owner sets it up is in plugin/README.md, "A Velocity proxy", and this does the same.

import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { startVelocity } from '../velocity.js'
import { sleep } from './client.js'
import { startGate } from './gate.js'
import { expect } from './player.js'
import { playsOn } from './restart.js'
import { calciteServer } from './server.js'

/** The two servers, by the ground under a player. */
export const GROUND = { first: 'grass_block', second: 'sandstone' }

/** Where Velocity listens. `port` is the first of the run's own, and the gate and the login service have the second and the fourth. */
export const velocityPort = port => port + 4

/** Velocity needs Java 25, which GitHub's machines have beside their usual one. */
const java = () => process.env.REFRACT_JAVA ?? (process.env.JAVA_HOME_25_X64 && path.join(process.env.JAVA_HOME_25_X64, 'bin', 'java'))

/**
 * Starts all three, and gives back one server's handle that stands for the one the player is on: `goes(name)` says which.
 * With an `account` Velocity is in online mode and asks its service who the player is. `packs` are those the game has fetched, from
 * the servers themselves, since Velocity can't hand them out.
 */
export async function serversBehindVelocity ({ port, dir, logFile, account, properties, ...rest }) {
  const secret = randomBytes(16).toString('hex')
  const running = []
  const keep = async (starting) => { const it = await starting; running.push(it); return it }
  const stop = async () => { for (const it of running.splice(0).reverse()) await it.stop() }
  const named = (name) => name === 'first' ? logFile : logFile.replace(/\.log$/, `-${name}.log`)
  const packs = []
  const start = async (name, at, packsAt) => {
    const gate = await keep(startGate({ port: packsAt, to: at, packs }))
    const server = await calciteServer({
      ...rest,
      port: at,
      dir: path.join(dir, name),
      logFile: named(name),
      args: account?.server.args,
      forwardingSecret: secret,
      calciteProperties: { 'plugin-resource-pack-url': `http://127.0.0.1:${gate.port}/` },
      properties: { ...properties, 'generator-settings': JSON.stringify({ layers: [{ block: 'minecraft:bedrock', height: 1 }, { block: 'minecraft:dirt', height: 2 }, { block: `minecraft:${GROUND[name]}`, height: 1 }], biome: 'minecraft:plains' }) }
    })
    return keep(server)
  }
  try {
    fs.mkdirSync(dir, { recursive: true })
    const [first, second] = await Promise.all([
      start('first', port, port + 5), start('second', port + 2, port + 6),
      keep(startVelocity({ port: velocityPort(port), servers: { first: port, second: port + 2 }, secret, sessionServer: account && `${account.client.origin}/session/minecraft/hasJoined`, java: java(), copyLogTo: named('velocity') }))
    ])
    const servers = { first, second }
    let now = 'first'
    const handle = { ...first, packs, servers, goes: (name) => { now = name }, crashes: () => [...first.crashes(), ...second.crashes()], stop }
    for (const what of ['ask', 'waitFor', 'command']) handle[what] = (...given) => servers[now][what](...given)
    return Object.defineProperty(handle, 'lines', { get: () => servers[now].lines, enumerable: true })
  } catch (e) {
    await stop()
    throw e
  }
}

/** On the first server, over to the second, and back. Each time the ground, a thing with a look of its own, a walk and a word. */
export async function visitBoth (t) {
  const { server, name } = t
  const here = (where) => (notes) => playsOn(t, notes, { where: `the ${where} server`, word: where, slot: where === 'first' ? 0 : 1, count: where === 'first' ? 3 : 5 })
  const has = async (wanted) => {
    const line = await server.ask(`data get entity ${name} Inventory`, /entity data/)
    expect(wanted.every(w => new RegExp(`count: ${w}\\b`).test(line)) && (wanted.length || line.trim().endsWith('[]')), `the player has ${line.slice(line.indexOf('data:') + 5, 300)}`)
  }
  await t.check('the first server', here('first'))
  await t.check('go to the second server', async (notes) => {
    notes.ms = await t.toServer('second')
    t.shot('just come to the second server')
    await has([])
  })
  await t.check('the second server', here('second'))
  await t.check('go back to the first server', async (notes) => {
    notes.ms = await t.toServer('first')
    t.shot('just come back to the first server')
    await has([3])
  })
  await t.check('the first server again', here('first'))
  await t.check('stay for 35 seconds', async () => {
    await sleep(35000)
    expect(t.client.alive(), 'the client ended')
    t.shot('after the stay')
  })
}
