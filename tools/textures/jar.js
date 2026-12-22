// Minecraft's clients: the newest, whose textures and models the packs show, and the older ones the
// packs go on top of. Nothing of them is in the repository: they are fetched from Mojang to the shared
// folder of places.js, and of the newest `build.js` only writes down where in the jar each file lies.
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'
import { SHARED, writeWhole } from './places.js'

/** The newest version Refract translates from. */
export const VERSION = '26.4.1'

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
const ADDRESS = /^https:\/\/(piston-data|launcher)\.mojang\.com\/v1\/objects\/([0-9a-f]{40})\/client\.jar$/

// The plugin asks for one stretch of the jar at a time. A stretch may hold up to GAP bytes nobody
// needs between two files, and is at most MOST long: the plugin has 10 ms a tick to take it in.
const GAP = 48 * 1024
const MOST = 256 * 1024

const sha1 = bytes => createHash('sha1').update(bytes).digest('hex')

// Node gives an address a quarter of a second to answer. Mojang's take longer at times.
net.setDefaultAutoSelectFamilyAttemptTimeout(5000)

/** What `url` answers, which must have the SHA-1 `wanted` if there is one. */
export async function get (url, wanted) {
  let last
  for (let time = 0; time < 5; time++) {
    if (time) await new Promise(resolve => setTimeout(resolve, 1000 * time))
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(120000) })
      if (!response.ok) throw new Error(`answered ${response.status}`)
      const bytes = Buffer.from(await response.arrayBuffer())
      if (wanted && sha1(bytes) !== wanted) throw new Error('is not the file Mojang lists')
      return bytes
    } catch (e) { last = e }
  }
  throw new Error(`${url}: ${last.cause?.message ?? last.message}`)
}

/** The path of `file`, which is fetched from `url` unless it is there already. */
export async function fetched (file, url, wanted) {
  if (!fs.existsSync(file) || sha1(fs.readFileSync(file)) !== wanted) writeWhole(file, await get(url, wanted))
  return file
}

let versions
/** What Mojang says of `version`: where its files are, and their SHA-1s. */
export async function about (version) {
  const kept = path.join(SHARED, 'versions', `${version}.json`)
  if (fs.existsSync(kept)) return JSON.parse(fs.readFileSync(kept, 'utf8'))
  versions ??= get(MANIFEST).then(m => JSON.parse(m).versions)
  const entry = (await versions).find(v => v.id === version)
  if (!entry) throw new Error(`Mojang has no version ${version}`)
  const bytes = await get(entry.url, entry.sha1)
  writeWhole(kept, bytes)
  return JSON.parse(bytes)
}

/** The path of the client of `version`, which may lie in the shared folder already. */
export async function clientFile (version) {
  const { url, sha1: wanted } = (await about(version)).downloads.client
  if (ADDRESS.exec(url)?.[2] !== wanted) throw new Error(`the client's address has changed its form: ${url}`)
  return fetched(path.join(SHARED, 'clients', `${version}.jar`), url, wanted)
}

/** The client of `version`. */
export async function fetchJar (version) {
  const file = await clientFile(version)
  return new Jar(version, (await about(version)).downloads.client.url, fs.readFileSync(file))
}

export class Jar {
  constructor (version, url, bytes) {
    Object.assign(this, { version, url, bytes, files: directory(bytes), parsed: new Map() })
  }

  /** Whether the client has `file`, a path under assets/minecraft. */
  has (file) { return this.files.has(`assets/minecraft/${file}`) }

  /** The client's files in `folder`, a path under assets/minecraft that ends in a slash. */
  list (folder) {
    const whole = `assets/minecraft/${folder}`
    return [...this.files.keys()].filter(f => f.startsWith(whole) && !f.endsWith('/')).map(f => f.slice('assets/minecraft/'.length))
  }

  entry (file) {
    const found = this.files.get(`assets/minecraft/${file}`)
    if (!found) throw new Error(`${this.version} has no ${file}`)
    return found
  }

  read (file) {
    this.entry(file)
    return this.readPath(`assets/minecraft/${file}`)
  }

  /** The file at `path`, from the top of the zip. */
  readPath (path) {
    const { from, packed, method } = this.files.get(path)
    const bytes = this.bytes.subarray(from, from + packed)
    return method === 0 ? bytes : inflateRawSync(bytes)
  }

  json (file) {
    if (!this.parsed.has(file)) this.parsed.set(file, JSON.parse(this.read(file)))
    return this.parsed.get(file)
  }
}

// The jar's files by path: where the packed bytes start, how many there are, and what the zip says
// about them.
function directory (jar) {
  const end = jar.lastIndexOf('PK\x05\x06', undefined, 'latin1')
  const files = new Map()
  let at = jar.readUInt32LE(end + 16)
  for (let left = jar.readUInt16LE(end + 10); left > 0; left--) {
    const [name, extra, comment] = [28, 30, 32].map(o => jar.readUInt16LE(at + o))
    const local = jar.readUInt32LE(at + 42)
    files.set(jar.toString('utf8', at + 46, at + 46 + name), {
      from: local + 30 + jar.readUInt16LE(local + 26) + jar.readUInt16LE(local + 28),
      packed: jar.readUInt32LE(at + 20),
      size: jar.readUInt32LE(at + 24),
      crc: jar.readUInt32LE(at + 16),
      method: jar.readUInt16LE(at + 10)
    })
    at += 46 + name + extra + comment
  }
  return files
}

/**
 * Where `names`, paths under assets/minecraft, lie in the jar, in its order, and the parts to fetch:
 * each with its SHA-256 and with how many of the files it holds.
 */
export function locate (jar, names) {
  const files = [...new Set(names)].map(name => ({ name, ...jar.entry(name) })).sort((a, b) => a.from - b.from)
  const parts = []
  for (const f of files) {
    const last = parts.at(-1)
    const to = f.from + f.packed
    if (last && f.from - last.to <= GAP && to - last.from <= MOST) {
      last.to = to
      last.files++
    } else parts.push({ from: f.from, to, files: 1 })
  }
  for (const p of parts) p.sha256 = createHash('sha256').update(jar.bytes.subarray(p.from, p.to)).digest('hex')
  return { version: jar.version, url: jar.url, parts, files }
}
