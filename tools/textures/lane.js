// A thread of build.js: makes the packs of some versions, and reads the finished ones back.
import { parentPort, workerData } from 'node:worker_threads'
import { FACTS } from './facts/all.mjs'
import { factsOf } from './facts.js'
import { NAMED } from './items.js'
import { Jar, VERSION, fetchJar } from './jar.js'
import { counts } from './report.js'
import { faults, oldStrangers, strangers } from './verify.js'
import { make } from './version.js'

const { minecraftData, often } = workerData
const newest = await fetchJar(VERSION)
const world = { jar: newest, facts: factsOf(FACTS, VERSION, newest), often }
const all = new Map()

// The part of what `make` gives that build.js needs, without what only leads to it.
function told (p) {
  if (!p) return null
  const name = ({ block, ...more }) => ({ ...more, block: { name: block.name } })
  const { client, chosen: c, list, files, ...rest } = p
  return {
    ...rest,
    files: [...files],
    chosen: c && {
      missing: c.missing.map(b => b.name),
      shown: c.shown.map(s => ({ ...name({ block: s.block }), fewer: s.fewer, aimed: s.looks.some(l => !l.carrier.only) })),
      left: c.left.map(name),
      spare: c.spare.map(s => ({ by: s.by })),
      free: c.free.map(s => ({ by: s.by }))
    },
    blocks: c && counts(c)
  }
}

async function made (entry) {
  if (!all.has(entry.version)) all.set(entry.version, await make(entry, world, minecraftData))
  return all.get(entry.version)
}

/** What is wrong with the finished pack `bytes` of `entry`. */
async function check (entry, bytes) {
  const p = await made(entry)
  all.delete(entry.version)
  const zip = new Jar(p.version, '', Buffer.from(bytes))
  const seen = !p.chosen ? [] : p.list ? strangers(zip, p.client, newest, p.chosen.shown, p.list) : oldStrangers(zip, p.client, newest, p.chosen.shown)
  // From 1.21.2 an item names a model of its own, so looks for items alone change nothing the game has.
  const hides = p.protocols[0] >= NAMED && !p.states.length ? [...zip.files.keys()].filter(f => f.startsWith('assets/') && p.client.files.has(f)) : []
  return [...faults(zip, p.client, p.protocols[0]), ...seen, ...hides.map(f => `${f} is the game's own`)].map(f => `${p.version}: ${f}`)
}

parentPort.on('message', async message => {
  if (message === 'done') return parentPort.close()
  const { entry, zip } = message
  try {
    parentPort.postMessage({ said: zip ? await check(entry, zip) : told(await made(entry)) })
  } catch (error) {
    parentPort.postMessage({ error })
  }
})
