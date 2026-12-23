// What the packs are made from, and what was made from it before. A version is only worked through again when something it
// goes by has changed: a program, the mappings to it, its facts or its client. What came of it lies in the shared
// folder of places.js under a hash of all that, so whoever has the same gets the same, in any worktree.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { gunzipSync, gzipSync } from 'node:zlib'
import { dataPath } from './data.js'
import { FACTS } from './facts/all.mjs'
import { VERSION, about } from './jar.js'
import { above, below } from './mappings.js'
import { FLAT } from './old.js'
import { ROOT, SHARED, writeWhole } from './places.js'

const HERE = fileURLToPath(new URL('./', import.meta.url))
// The mappings count by what they say of a version (`tables`), or a new one for 1.21.5 would have all of them made again.
export const MAPPINGS = ['engine/mappings/mappings.bin', 'engine/mappings/data.calx']
// What of the engine puts a pack together, as pack.calx does.
const ENGINE = ['tools/textures/pack.calx', 'engine/textures/recipe.calx', 'engine/textures/cutout.calx', 'engine/textures/picture.calx', 'engine/textures/zip.calx']

/** The first 16 digits of the SHA-256 of `parts`, texts or bytes. */
export function hashOf (...parts) {
  const hash = createHash('sha256')
  for (const p of parts) hash.update(String(p.length)).update('\0').update(p)
  return hash.digest('hex').slice(0, 16)
}

/** The hash of a file, whatever its line ends are here. */
export const hashFile = file => hashOf(/\.(bin|jar)$/.test(file) ? fs.readFileSync(file) : fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n'))

const named = file => path.relative(ROOT, file).replaceAll('\\', '/')

/**
 * The files of the repository that `program` goes by, as { path: hash }: what it imports, what it names by `new URL`, and
 * so on with those. Of a folder it names, the files it says the names of.
 */
export function sources (program) {
  const out = {}
  const read = file => {
    const name = named(file)
    if (name in out || MAPPINGS.includes(name)) return
    out[name] = hashFile(file)
    if (!/\.m?js$/.test(file)) return
    const text = fs.readFileSync(file, 'utf8')
    for (const [, from] of text.matchAll(/^(?:import|export)\b[^'\n]*?(?:from )?'(\.[^']+\.m?js)'$/gm)) read(path.resolve(path.dirname(file), from))
    for (const [, from] of text.matchAll(/new URL\('([^']+)', import\.meta\.url\)/g)) {
      const at = path.resolve(path.dirname(file), from)
      const is = fs.statSync(at, { throwIfNoEntry: false })
      if (is?.isFile()) read(at)
      if (is?.isDirectory() && at !== path.resolve(HERE) && at !== path.resolve(ROOT)) for (const f of fs.readdirSync(at)) if (text.includes(`'${f}'`)) read(path.join(at, f))
    }
  }
  read(path.join(HERE, program))
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a < b ? -1 : 1))
}

/** What of the engine makes the packs, as `sources`. */
export const engine = () => Object.fromEntries(ENGINE.map(f => [f, hashFile(path.join(ROOT, f))]))

/** The hash of what the mappings say of the items and blocks of `protocols`. */
export const tables = protocols => hashOf(...protocols.flatMap(p => ['item', 'block_state'].flatMap(r => [below(p, r), above(p, r)])).map(t => t.join()))

/** The hash of everything the pack for `entry` of clients.js goes by. `programs` is what `sources` says of lane.js. */
export async function keyOf (entry, programs, minecraftData) {
  const { version, protocols } = entry
  const flat = protocols.at(-1) < FLAT
  const games = [VERSION, version, ...flat ? ['1.13.2'] : []]
  const jars = await Promise.all(games.map(async v => (await about(v)).downloads.client.sha1))
  const lists = [...protocols[0] > 47 ? [[version, 'items']] : [], ...flat ? [['1.13.2', 'blocks']] : [[version, 'blocks']]]
  return hashOf(
    JSON.stringify([entry, programs, jars]),
    tables([...protocols, ...flat ? [404] : []]),
    ...games.map(v => hashFile(path.join(FACTS, `${v}.json`))),
    ...lists.map(([v, kind]) => hashFile(dataPath(minecraftData, v, kind)))
  )
}

const file = (folder, key) => path.join(SHARED, folder, key)

/** What `keep` put there, or undefined. */
export function kept (folder, key) {
  const at = file(folder, key)
  if (!fs.existsSync(at)) return
  const now = new Date()
  fs.utimesSync(at, now, now)
  return gunzipSync(fs.readFileSync(at))
}

/** Keeps `bytes` until nobody has asked for them for a week. */
export function keep (folder, key, bytes) {
  writeWhole(file(folder, key), gzipSync(bytes, { level: 1 }))
}

/** Clears away what nobody has asked for in a week. */
export function clear (...folders) {
  for (const folder of folders) {
    const at = path.join(SHARED, folder)
    for (const f of fs.existsSync(at) ? fs.readdirSync(at) : []) {
      if (Date.now() - fs.statSync(path.join(at, f)).mtimeMs > 7 * 24 * 3600e3) fs.rmSync(path.join(at, f), { force: true })
    }
  }
}
