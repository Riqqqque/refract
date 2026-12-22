// Writes tools/datagen/mappings/recordings.txt: for every sound a version added, the sound of the version before it that
// plays the same recordings, and for every version the newer sounds that are among its files although its list lacks them.
//   node tools/registries/recordings.mjs <folder outside the repository>
// Which recordings a sound plays comes from each version's sounds.json and its list of files, from Mojang; the folder
// keeps them. Only the names of sounds are written down. It takes a few seconds.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { VERSIONS } from './collect.mjs'
import { load } from './lists.mjs'

const OUT = fileURLToPath(new URL('../datagen/mappings/recordings.txt', import.meta.url))
const FIRST = 107
// A sound that shares fewer of its recordings than this is another sound.
const SHARED = 0.34
const plain = name => name.replace(/^minecraft:/, '')

async function fetched (file, url) {
  if (!fs.existsSync(file)) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`${url} answered ${response.status}`)
    fs.writeFileSync(file, await response.text())
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

/** What `version` plays for each sound: the files with their hashes, how high and how loud. */
async function played (version, folder, manifest) {
  const { assetIndex } = await fetched(path.join(folder, `${version}.json`), manifest.find(v => v.id === version).url)
  const { objects } = await fetched(path.join(folder, `index-${assetIndex.sha1}.json`), assetIndex.url)
  const { hash } = objects['minecraft/sounds.json']
  const all = await fetched(path.join(folder, `sounds-${hash}.json`), `https://resources.download.minecraft.net/${hash.slice(0, 2)}/${hash}`)
  const files = (name, depth) => (all[name]?.sounds ?? []).flatMap(s => {
    const one = typeof s === 'string' ? { name: s } : s
    const pitch = one.pitch ?? 1; const volume = one.volume ?? 1
    // A parrot that imitates a zombie is the zombie's sound, higher and quieter.
    if (one.type === 'event') return depth < 4 ? files(plain(one.name), depth + 1).map(f => ({ ...f, pitch: f.pitch * pitch, volume: f.volume * volume })) : []
    const file = plain(one.name)
    return [{ file, hash: objects[`minecraft/sounds/${file}.ogg`]?.hash ?? file, pitch, volume }]
  })
  return new Map(Object.keys(all).map(name => [name, files(name, 0)]))
}

/** How alike `a` and `b` are to hear: the share of their recordings they have in common, and what tells equals apart. */
function alike (a, b, sameName) {
  const theirs = new Set(b.map(r => r.id)); const ours = new Set(a.map(r => r.id))
  const shared = [...ours].filter(id => theirs.has(id)).length / Math.max(ours.size, theirs.size, 1)
  const mean = (list, key) => list.reduce((sum, r) => sum + r[key], 0) / Math.max(list.length, 1)
  return { shared, off: Math.abs(mean(a, 'pitch') - mean(b, 'pitch')) + Math.abs(mean(a, 'volume') - mean(b, 'volume')) / 2, sameName }
}

const words = name => name.split(/[._]/)
const inCommon = (a, b) => words(a).filter(w => words(b).includes(w)).length

/** The sounds of a version by the recordings in them. */
export function byRecording (sounds) {
  const out = new Map()
  for (const [name, recordings] of sounds) for (const { id } of recordings) (out.get(id) ?? out.set(id, new Set()).get(id)).add(name)
  return out
}

export function closest (name, newer, older, gone, index = byRecording(older)) {
  let best
  const near = new Set(newer.get(name).flatMap(({ id }) => [...index.get(id) ?? []]))
  for (const [other, recordings] of older) {
    // In the tables of 1.19.3 and older the click of a button stands for silence.
    if (!near.has(other) || other === 'ui.button.click') continue
    const found = { other, ...alike(newer.get(name), recordings, inCommon(name, other)), renamed: gone.has(other) }
    if (found.shared < SHARED) continue
    if (!best || found.shared - best.shared > 0.01 || (Math.abs(found.shared - best.shared) <= 0.01 && (found.renamed - best.renamed || best.off - found.off || found.sameName - best.sameName || best.other.length - other.length) > 0)) best = found
  }
  return best
}

async function main (folder) {
  fs.mkdirSync(folder, { recursive: true })
  const { versions: manifest } = await (await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')).json()
  const lists = load('sound')
  const protocols = Object.keys(VERSIONS).map(Number).filter(p => p >= FIRST)
  const all = new Map(await Promise.all(protocols.map(async p => [p, await played(VERSIONS[p], folder, manifest)])))
  // The game encoded its recordings anew now and then. A file of the same name in the next version is the same one.
  const same = new Map(); const latest = new Map()
  const root = id => { while (same.has(id)) id = same.get(id); return id }
  for (const p of protocols) {
    for (const { file, hash } of [...all.get(p).values()].flat()) {
      if (latest.has(file) && root(latest.get(file)) !== root(hash)) same.set(root(hash), root(latest.get(file)))
      latest.set(file, hash)
    }
  }
  for (const sounds of all.values()) for (const r of [...sounds.values()].flat()) r.id = root(r.hash)
  const lines = []
  for (const [k, hi] of protocols.entries()) {
    if (!k) continue
    const lo = protocols[k - 1]
    const [newer, older] = [hi, lo].map(p => new Map(lists.get(p).list.filter(n => n && all.get(p).get(n)?.length).map(n => [n, all.get(p).get(n)])))
    const gone = new Set([...older.keys()].filter(n => !lists.get(hi).list.includes(n)))
    const index = byRecording(older)
    const step = `s${String(lo).padStart(3, '0')}_${hi}`
    for (const name of [...newer.keys()].filter(n => !lists.get(lo).list.includes(n)).sort()) {
      const found = closest(name, newer, older, gone, index)
      if (found) lines.push(`recording ${step} ${name} -> ${found.other}${found.shared < 0.99 ? ` -- ${Math.round(found.shared * 100)} % of them` : ''}`)
    }
  }
  // The files a version loads were often made for the next one, so they hold sounds that no number stands for. A client
  // plays one by its name.
  const newest = protocols.at(-1); let hidden = 0
  const latestSounds = new Map(lists.get(newest).list.filter(n => all.get(newest).get(n)?.length).map(n => [n, all.get(newest).get(n)]))
  lines.push('')
  for (const p of protocols.slice(0, -1)) {
    const numbered = new Set(lists.get(p).list)
    const files = new Map([...all.get(p)].filter(([, recordings]) => recordings.length))
    const index = byRecording(files)
    for (const name of [...latestSounds.keys()].filter(n => !numbered.has(n)).sort()) {
      const found = closest(name, latestSounds, files, numbered, index)
      if (found && !numbered.has(found.other)) { hidden++; lines.push(`named ${p} ${name} -> ${found.other}`) }
    }
  }
  fs.writeFileSync(OUT, '# GENERATED by tools/registries/recordings.mjs from the games\' own files. Do not edit: a rule in fallbacks.txt or an override\n' +
    '# in prefer.txt says otherwise where one of these is wrong.\n#\n' +
    '# recording: for a sound the newer version of a step added, the one of the older version that plays the same recordings.\n' +
    '# named: a sound of the newest version that this one has among its files but not in its list, and what it calls it there.\n\n' + lines.join('\n') + '\n')
  console.log(`${lines.length - hidden - 1} sounds have their recordings under another name in the version before; ${hidden} can only be played by name`)
}

if (process.argv[1] && import.meta.url === new URL(`file:///${path.resolve(process.argv[1]).replaceAll('\\', '/')}`).href) {
  if (!process.argv[2]) throw new Error('say which folder keeps the files, outside the repository')
  await main(process.argv[2])
}
