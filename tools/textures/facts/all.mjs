// Asks every game what its blocks are to the player, several games at a time, and keeps the answers in the shared folder
// of places.js:
//   node tools/textures/facts/all.mjs [version...]
// It says which folder. Each game is asked once, and again when a program that asks has changed. `build.js` does this
// by itself. It takes a Java of 25 or newer.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { CLIENTS } from '../clients.js'
import { VERSION } from '../jar.js'
import { SHARED } from '../places.js'
import { classes } from './java.mjs'
import { clientOf } from './mojang.mjs'

const at = file => fileURLToPath(new URL(file, import.meta.url))
const [CLIENT, THIRTEEN, OLD, SERVER] = ['fetch.mjs', 'thirteen.mjs', 'old.mjs', '../../blocks/old-facts.mjs'].map(at)
const PROGRAMS = [CLIENT, THIRTEEN, OLD, SERVER, ...['BlockFacts.java', 'OldLooks.java', '../../blocks/OldBlockFacts.java'].map(at)]

/** Where the answers lie that these programs give. Another branch, with other programs, has another folder. */
export const FACTS = path.join(SHARED, 'facts', PROGRAMS.reduce((h, f) => h.update(fs.readFileSync(f, 'utf8').replaceAll('\r\n', '\n')), createHash('sha256')).digest('hex').slice(0, 12))
// What the servers of 1.8 to 1.13.2 answer, which know the shapes and the digging time.
const SERVERS = path.join(FACTS, 'servers')

/** What to run for the answers of `version`, in order, each as [the file it makes, the program, what it is told]. */
function steps (version) {
  const own = `${version}.json`
  const server = [path.join('servers', own), SERVER, SERVERS, version]
  if (/^1\.13(\.|$)/.test(version)) return [...steps('1.14.4'), server, [own, THIRTEEN, FACTS, SERVERS, version]]
  if (/^1\.([89]|1[0-2])(\.|$)/.test(version)) return [server, [own, OLD, FACTS, SERVERS, version]]
  return [[own, CLIENT, FACTS, version]]
}

/** A game with its libraries takes up to 1.5 GB, and 4 GB stay free for others. */
const lanes = () => Math.max(1, Math.min(os.availableParallelism(), 8, Math.floor((os.freemem() / 2 ** 30 - 4) / 1.5)))

// Runs `most` of what it is given at a time.
function limit (most) {
  let free = most
  const waiting = []
  return async work => {
    if (free > 0) free--
    else await new Promise(resolve => waiting.push(resolve))
    try {
      return await work()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else free++
    }
  }
}

/** Sees to it that the answers of `versions` are in FACTS. */
export async function facts (versions) {
  // Fetching a game leaves the processor idle, so the next ones come while others are asked.
  const [fetching, asking] = [limit(4), limit(lanes())]
  const run = promisify(execFile)
  const begun = new Map()
  const step = ([file, ...command]) => {
    if (!begun.has(file)) begun.set(file, answer(file, command))
    return begun.get(file)
  }
  const answer = async (file, command) => {
    if (fs.existsSync(path.join(FACTS, file))) return
    classes() // Once, before several games want them.
    if ([CLIENT, OLD].includes(command[0])) await fetching(() => clientOf(command.at(-1)))
    try {
      const { stdout } = await asking(() => run(process.execPath, command, { maxBuffer: 1 << 26 }))
      console.log(stdout.trim())
    } catch (e) {
      throw new Error(`${file}: ${e.stdout?.trim() || e.stderr || e.message}`)
    }
  }
  await Promise.all(versions.map(async version => { for (const s of steps(version)) await step(s) }))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const asked = process.argv.slice(2)
  await facts(asked.length ? asked : [...CLIENTS.map(c => c.version), VERSION])
  console.log(FACTS)
}
