// What Mojang's launcher does to start a game version: read the version's description, download
// the client, its libraries, its natives, its assets and the Java it asks for from Mojang's own
// servers, check every file's SHA-1, and put the start line together.
//
// Nothing downloaded here may be committed, cached or uploaded. The caller gives a folder outside
// the repository and throws it away.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
const RUNTIMES = 'https://piston-meta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json'
const ASSETS = 'https://resources.download.minecraft.net'

const HOSTS = new Set([
  'piston-meta.mojang.com', 'piston-data.mojang.com', 'launchermeta.mojang.com', 'launcher.mojang.com',
  'libraries.minecraft.net', 'resources.download.minecraft.net'
])

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))
const sha1 = (data) => crypto.createHash('sha1').update(data).digest('hex')

/** Fetches `url` from one of Mojang's hosts, and checks its SHA-1 when one is known. */
async function fetchChecked (url, hash) {
  if (!HOSTS.has(new URL(url).hostname)) throw new Error(`${url} is not on one of Mojang's download hosts`)
  let last
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt) await sleep(1000 * attempt)
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(120000) })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = Buffer.from(await response.arrayBuffer())
      if (hash && sha1(data) !== hash) throw new Error(`SHA-1 is ${sha1(data)}, not ${hash}`)
      return data
    } catch (e) { last = e }
  }
  throw new Error(`could not download ${url}: ${last.message}`)
}

async function download ({ url, sha1: hash, file, executable }) {
  if (!hash) throw new Error(`${url} has no SHA-1 to check it by`)
  if (fs.existsSync(file) && sha1(fs.readFileSync(file)) === hash) return
  const data = await fetchChecked(url, hash)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, data, { mode: executable ? 0o755 : 0o644 })
}

/** Downloads a list of files, `lanes` at a time. */
async function downloadAll (files, lanes = 48) {
  const queue = [...files]
  await Promise.all(Array.from({ length: lanes }, async () => {
    while (queue.length) await download(queue.shift())
  }))
}

/**
 * Whether a rule list lets something through, as the launcher reads it: refused unless a rule
 * allows it, and the last rule that matches decides.
 */
export function allowed (rules, { os = 'linux', arch = 'x86_64', features = {} } = {}) {
  if (!rules) return true
  let result = false
  for (const rule of rules) {
    if (rule.os?.name && rule.os.name !== os) continue
    if (rule.os?.arch && rule.os.arch !== arch) continue
    if (rule.os?.version || rule.os?.versionRange) continue
    if (rule.features && !Object.entries(rule.features).every(([k, v]) => Boolean(features[k]) === v)) continue
    result = rule.action === 'allow'
  }
  return result
}

/** The library files a version needs on 64-bit Linux: what goes on the classpath and what is unpacked. */
export function librariesOf (version) {
  const classpath = []
  const natives = []
  for (const lib of version.libraries) {
    if (!allowed(lib.rules)) continue
    if (lib.downloads?.artifact) classpath.push(lib.downloads.artifact)
    const classifier = lib.natives?.linux?.replace('${arch}', '64')
    if (classifier && lib.downloads?.classifiers?.[classifier]) natives.push(lib.downloads.classifiers[classifier])
  }
  const once = (list) => [...new Map(list.map(a => [a.path, a])).values()]
  return { classpath: once(classpath), natives: once(natives) }
}

/** Fills in `${name}` in an argument. An unknown name is a mistake here, not something to pass on. */
export function fill (text, values) {
  return text.replace(/\$\{([a-zA-Z_]+)\}/g, (_all, name) => {
    if (!(name in values)) throw new Error(`the version asks for \${${name}}, which has no value`)
    return String(values[name])
  })
}

function argumentsOf (list, features, values) {
  const out = []
  for (const item of list) {
    if (typeof item === 'string') out.push(fill(item, values))
    else if (allowed(item.rules, { features })) out.push(...[item.value].flat().map(v => fill(v, values)))
  }
  return out
}

/** The arguments after `java`, joining `server` ("host", "port") at once. */
export function startLine (version, { values, jvm = [], server, width, height }) {
  const features = { has_custom_resolution: true }
  const quickPlay = JSON.stringify(version.arguments ?? {}).includes('--quickPlayMultiplayer')
  if (server && quickPlay) {
    features.has_quick_plays_support = true
    features.is_quick_play_multiplayer = true
  }
  const all = {
    ...values,
    resolution_width: width,
    resolution_height: height,
    quickPlayPath: 'quickPlay/log.json',
    quickPlayMultiplayer: server ? `${server.host}:${server.port}` : ''
  }
  const line = [...jvm]
  if (version.arguments?.jvm) line.push(...argumentsOf(version.arguments.jvm, features, all))
  else line.push(fill('-Djava.library.path=${natives_directory}', all), '-cp', all.classpath)
  line.push(version.mainClass)
  if (version.arguments?.game) line.push(...argumentsOf(version.arguments.game, features, all))
  else line.push(...version.minecraftArguments.split(' ').map(a => fill(a, all)), '--width', String(width), '--height', String(height))
  if (server && !quickPlay) line.push('--server', server.host, '--port', String(server.port))
  return line
}

/** The UUID a server in offline mode gives a name: version 3 of "OfflinePlayer:<name>". */
export function offlineUuid (name) {
  const h = crypto.createHash('md5').update(`OfflinePlayer:${name}`).digest()
  h[6] = (h[6] & 0x0f) | 0x30
  h[8] = (h[8] & 0x3f) | 0x80
  return h.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}

/** The description of a version, checked against the manifest's SHA-1. */
export async function describe (id) {
  const manifest = JSON.parse(await fetchChecked(MANIFEST))
  const entry = manifest.versions.find(v => v.id === id)
  if (!entry) throw new Error(`Mojang's manifest has no version ${id}`)
  return JSON.parse(await fetchChecked(entry.url, entry.sha1))
}

/** One of the game's files by its SHA-1. */
export const recording = (hash) => fetchChecked(`${ASSETS}/${hash.slice(0, 2)}/${hash}`, hash)

/**
 * The recordings of version `id`, from its list of files: `files`, the SHA-1 of each, and `sounds`, the names of those each
 * sound plays. Names are as sounds.json has them, without folder and ending.
 */
export async function soundFiles (id) {
  const { url, sha1 } = (await describe(id)).assetIndex
  const { objects } = JSON.parse(await fetchChecked(url, sha1))
  const { hash } = objects['minecraft/sounds.json']
  const all = JSON.parse(await recording(hash))
  const plain = (name) => name.replace(/^minecraft:/, '')
  // A sound can stand for another one, which can do so too.
  const played = (name, depth = 0) => (all[name]?.sounds ?? []).flatMap(s => {
    if (s.type === 'event') return depth < 4 ? played(plain(s.name), depth + 1) : []
    return [plain(s.name ?? s)]
  })
  const files = Object.entries(objects).filter(([k]) => /^minecraft\/sounds\/.*\.ogg$/.test(k)).map(([k, o]) => [k.slice('minecraft/sounds/'.length, -'.ogg'.length), o.hash])
  return { files: new Map(files), sounds: new Map(Object.keys(all).map(name => [name, [...new Set(played(name))]])) }
}

/**
 * Puts what it takes to run a version's own classes in two folders, for `tools/texts/games.mjs`: `<id>.jar`, `<id>.json` and, before
 * 26.1, `<id>.txt` with its mappings, and the libraries side by side. What is there already stays.
 */
export async function fetchGame (id, jars, libraries) {
  const [jar, about, mappings] = ['jar', 'json', 'txt'].map(end => path.join(jars, `${id}.${end}`))
  fs.mkdirSync(jars, { recursive: true })
  const version = fs.existsSync(about) ? JSON.parse(fs.readFileSync(about, 'utf8')) : await describe(id)
  const { client, client_mappings: names } = version.downloads
  await downloadAll([
    { ...client, file: jar }, ...(names ? [{ ...names, file: mappings }] : []),
    ...librariesOf(version).classpath.map(a => ({ ...a, file: path.join(libraries, path.basename(a.path)) }))
  ])
  if (!fs.existsSync(about)) fs.writeFileSync(about, JSON.stringify(version))
}

async function installJava (root, component) {
  const all = JSON.parse(await fetchChecked(RUNTIMES))
  const [runtime] = all.linux[component] ?? []
  if (!runtime) throw new Error(`Mojang has no ${component} for Linux`)
  const home = path.join(root, 'java', component)
  const manifest = JSON.parse(await fetchChecked(runtime.manifest.url, runtime.manifest.sha1))
  const inside = (name) => {
    const file = path.resolve(home, name)
    if (!file.startsWith(path.resolve(home) + path.sep)) throw new Error(`the Java manifest names a file outside its folder: ${name}`)
    return file
  }
  const entries = Object.entries(manifest.files)
  await downloadAll(entries.filter(([, f]) => f.type === 'file').map(([name, f]) => ({
    ...f.downloads.raw, file: inside(name), executable: f.executable
  })))
  for (const [name, f] of entries) {
    if (f.type !== 'link') continue
    const file = inside(name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    if (!fs.existsSync(file)) fs.symlinkSync(f.target, file)
  }
  return { java: path.join(home, 'bin', 'java'), name: runtime.version.name }
}

async function installAssets (root, index) {
  const assets = path.join(root, 'assets')
  const text = await fetchChecked(index.url, index.sha1)
  const file = path.join(assets, 'indexes', `${index.id}.json`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
  const hashes = new Set(Object.values(JSON.parse(text).objects).map(o => o.hash))
  await downloadAll([...hashes].map(hash => ({
    url: `${ASSETS}/${hash.slice(0, 2)}/${hash}`, sha1: hash, file: path.join(assets, 'objects', hash.slice(0, 2), hash)
  })))
  return assets
}

/**
 * Downloads everything version `id` needs into `root`. Returns the version's description, the
 * Java to run it with and the paths its start line names. With `server`, also the version's own
 * dedicated server.
 */
export async function install (id, root, { server = false, log = () => {} } = {}) {
  const version = await describe(id)
  const at = (name) => path.join(root, name)
  const { classpath, natives } = librariesOf(version)
  const jar = at(`versions/${id}/${id}.jar`)
  const libraries = [...classpath, ...natives].map(a => ({ ...a, file: at(`libraries/${a.path}`) }))
  log(`${id}: the client and ${libraries.length} libraries`)
  await downloadAll([{ ...version.downloads.client, file: jar }, ...libraries])
  const nativesDir = at(`natives/${id}`)
  fs.mkdirSync(nativesDir, { recursive: true })
  for (const a of natives) {
    const unzip = spawnSync('unzip', ['-qo', at(`libraries/${a.path}`), '-d', nativesDir, '-x', 'META-INF/*'], { encoding: 'utf8' })
    if (unzip.status !== 0) throw new Error(`could not unpack ${a.path}: ${unzip.stderr || unzip.error?.message}`)
  }
  // 26.1 and newer look for theirs in folders of their own under it.
  for (const name of ['java', 'jna', 'lwjgl', 'netty']) fs.mkdirSync(path.join(nativesDir, name), { recursive: true })
  const component = version.javaVersion?.component ?? 'jre-legacy'
  log(`${id}: Java (${component})`)
  const java = await installJava(root, component)
  log(`${id}: assets (${version.assetIndex.id}, ${Math.round(version.assetIndex.totalSize / 1e6)} MB)`)
  const assets = await installAssets(root, version.assetIndex)
  let serverJar = null
  if (server) {
    serverJar = at(`versions/${id}/${id}-server.jar`)
    await download({ ...version.downloads.server, file: serverJar })
  }
  return {
    version,
    java,
    serverJar,
    values: {
      version_name: id,
      version_type: version.type,
      assets_root: assets,
      assets_index_name: version.assetIndex.id,
      natives_directory: nativesDir,
      library_directory: at('libraries'),
      classpath_separator: ':',
      launcher_name: 'refract-harness',
      launcher_version: '1',
      classpath: [...classpath.map(a => at(`libraries/${a.path}`)), jar].join(':')
    }
  }
}
