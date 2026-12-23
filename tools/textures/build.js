// Makes the engine's part of the packs: the recipe the plugin makes them by (engine/gen/textures.bin)
// and what the engine sends as what to a client that has one (engine/gen/looks.bin). It says what came of the
// blocks in docs/BLOCK_LOOKS.md.
//
// It reads which items and blocks each older game lacks from the engine's own mappings, and what they
// look like from Minecraft's clients, which it fetches to the folder of places.js. `--check` needs none of them
// and only says what of all it works by has changed since it last ran. `--only 1.16.5,1.21.1` makes those
// packs alone, to try something: what it leaves in engine/gen is not to be committed. A version nothing has changed for
// is as it was (kept.js); `--fresh` works through all of them again.
import fs from 'node:fs'
import path from 'node:path'
import { crc32 } from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { aims } from './aims.js'
import { CLIENTS } from './clients.js'
import { itemId, items, rarity } from './data.js'
import { factsOf } from './facts.js'
import { FACTS, facts } from './facts/all.mjs'
import { NAMED } from './items.js'
import { VERSION, clientFile, fetchJar, locate } from './jar.js'
import { clear, engine, hashOf, keep, kept, keyOf, sources, tables } from './kept.js'
import { Lanes } from './lanes.js'
import { above, below } from './mappings.js'
import { FLAT } from './old.js'
import { MINECRAFT_DATA, OUT, ROOT } from './places.js'
import { Bytes, finish, plan, recipe } from './recipe.js'
import { report } from './report.js'
import { WORN } from './version.js'
import { met } from './wanted.js'

const HERE = fileURLToPath(new URL('./', import.meta.url))
const GEN = path.join(ROOT, 'engine/gen')
const MADE = path.join(HERE, 'made.json')
const PAGE = path.join(ROOT, 'docs/BLOCK_LOOKS.md')
const AIMS = path.join(HERE, 'aims.json')

// The files of the client that `made` of files.js is made from.
const filesOf = ({ file, pictures = [], more = [] }) => [file, ...pictures.map(p => p.file), ...more].filter(Boolean)

// The games that speak `protocols`, as `1.16.2 to 1.16.5`.
function spoken (protocols, newest, folder) {
  const all = JSON.parse(fs.readFileSync(path.join(folder, 'data/pc/common/protocolVersions.json'), 'utf8'))
  // The numbers started over with 1.7: 47 was 1.4.2 as well.
  const names = all.filter(v => protocols.includes(v.version) && v.usesNetty && /^\d+(\.\d+)+$/.test(v.minecraftVersion)).sort((a, b) => a.dataVersion - b.dataVersion).map(v => v.minecraftVersion)
  return !names.length || names[0] === newest ? newest : `${names[0]} to ${newest}`
}

/** How a client with the pack tells its items apart. The numbers are those of `How` in looks.calx. */
const how = protocol => protocol < WORN ? 0 : protocol < 477 ? 3 : protocol < NAMED ? 1 : 2

// What is laid over stand-ins (coats.js), as the engine reads it.
function laid (one, coats) {
  const { items, patterns, blocks } = coats ?? { items: [], patterns: [], blocks: [] }
  one.varint(items.length)
  for (const id of items) one.varint(id)
  one.varint(patterns.length)
  for (const pattern of patterns) {
    one.varint(pattern.length)
    for (const models of pattern) { one.varint(models.length); for (const n of models) one.varint(n) }
  }
  one.varint(blocks.length)
  let last = 0
  for (const [first, pattern, model, item] of blocks) {
    one.varint(first - last).varint(pattern).varint(model).varint(item)
    last = first
  }
}

/** The engine's table, as engine/textures/looks.calx reads it. */
export function table (packs, sizes) {
  const named = new Map()
  for (const { items: list, protocols } of packs) {
    for (const { id, name, as, worn } of list) {
      const known = named.get(id) ?? { key: '', title: '', rare: 0 }
      if (worn && known.worn && worn[1] !== known.worn[1]) throw new Error(`${name} is worn as ${known.worn[1]} and as ${worn[1]}`)
      if (worn) known.worn = worn
      if (how(protocols[0]) === 2) known.key = name
      if (as) {
        known.title = items.get(name).displayName
        known.rare = Math.max(known.rare, rarity(name, as))
      }
      if (known.key || known.title) named.set(id, known)
    }
  }
  const names = new Bytes().varint(named.size)
  let last = 0
  for (const [id, { key, title, rare, worn }] of [...named].sort((a, b) => a[0] - b[0])) {
    names.varint(id - last).text(key).text(title).varint(rare).varint(worn ? worn[0] : 0)
    if (worn) names.text(worn[1])
    last = id
  }
  const out = new Bytes()
  out.varint(packs.length)
  for (const [i, { protocols, items: list, bases, states, turns = [], coats }] of packs.entries()) {
    const one = new Bytes().varint(protocols.length)
    for (const p of protocols) one.varint(p)
    one.raw(Buffer.from(sizes[i].sha1, 'hex')).varint(sizes[i].size)
    one.varint(turns.length)
    last = 0
    for (const [first, count] of turns) { one.varint(first - last).varint(count); last = first + count }
    one.raw([how(protocols[0])])
    // The stand-ins of these items when the pack was made, as items of 26.4 where the protocols that share
    // it number them differently. A test compares them with the mappings.
    const [down, up] = [below(protocols[0], 'item'), above(protocols[0], 'item')]
    one.u32(crc32(list.reduce((b, { id }) => b.varint(how(protocols[0]) === 3 ? up[down[id]] : down[id]), new Bytes()).done()))
    one.varint(list.length)
    last = 0
    for (const { id, as, look, carried, rests, uses } of list) {
      one.varint(id - last).varint(as ? itemId(as) + 1 : 0)
      if (how(protocols[0]) === 3) one.varint(look * 4 + (rests ? 2 : 0) + (carried ? 1 : 0)).varint(uses)
      last = id
    }
    if (how(protocols[0]) === 3) {
      one.varint(bases.length)
      for (const { id, uses, looks, worn } of bases) one.varint(id).varint(uses).varint(looks).varint(worn)
    }
    one.varint(states.length)
    last = 0
    for (const [first, count, target, step] of states) {
      if (step < 0) throw new Error('a run of states goes backwards')
      one.varint(first - last).varint(count).varint(target).varint(step)
      last = first
    }
    laid(one, coats)
    out.varint(one.length).raw(one.done())
  }
  const head = new Bytes().raw('RFLK').raw([6])
  return head.u32(head.length + 4 + out.length).raw(out.done()).raw(names.done()).done()
}

export const embedded = (recipeSize, tableSize) => `// GENERATED by tools/textures from Minecraft's clients and the engine's mappings. Do not edit: run
// \`node tools/textures/build.js\` again.

/// The resource packs that show newer blocks and items to older clients: how the plugin makes them
/// (\`textures/recipe.calx\`), and what a client that has one gets in place of what
/// (\`textures/looks.calx\`).
module gen.looks

pub const RECIPE: [u8; ${recipeSize}] = embed("textures.bin")
pub const LOOKS: [u8; ${tableSize}] = embed("looks.bin")
`

/** What the packs are made from, as { name: hash }: the programs, 26.4's names, what makes the packs of the engine, and what the mappings say of each version. */
export function inputs () {
  return {
    ...sources('build.js'),
    ...engine(),
    ...Object.fromEntries(CLIENTS.map(c => [`the mappings of ${c.version}`, tables(c.protocols)]))
  }
}

/** The names in `inputs` that aren't what they were when made.json was written. */
export function stale (made = JSON.parse(fs.readFileSync(MADE, 'utf8'))) {
  const now = inputs()
  return [...new Set([...Object.keys(now), ...Object.keys(made.from)])].filter(name => now[name] !== made.from[name])
}

const run = (...args) => execFileSync('calx', ['run', 'pack.calx', '--', ...args], { cwd: HERE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })

function write (made, packs) {
  const { bytes, packs: sizes, entries, pieces } = recipe(made)
  const looks = table(packs, sizes.length ? sizes : packs.map(() => ({ sha1: '0'.repeat(40), size: 0 })))
  fs.writeFileSync(path.join(GEN, 'textures.bin'), bytes)
  fs.writeFileSync(path.join(GEN, 'looks.bin'), looks)
  fs.writeFileSync(path.join(GEN, 'looks.calx'), embedded(bytes.length, looks.length))
  return { sizes, entries, pieces, recipe: bytes.length, table: looks.length }
}

const listed = all => `{\n${Object.entries(all).map(e => `  ${e.map(v => JSON.stringify(v)).join(': ')}`).join(',\n')}\n}\n`

async function main () {
  const { values: options } = parseArgs({ options: { check: { type: 'boolean' }, fresh: { type: 'boolean' }, only: { type: 'string' }, 'minecraft-data': { type: 'string', default: MINECRAFT_DATA } } })
  if (options.check) {
    const not = stale()
    if (not.length) throw new Error(`what the packs are made from has changed since they were: ${not.join(', ')}`)
    return
  }
  const started = inputs()
  const asked = options.only?.split(',')
  const entries = CLIENTS.filter(c => !asked || asked.includes(c.version))
  await facts([VERSION, ...entries.map(c => c.version), ...entries.some(c => c.protocols.at(-1) < FLAT) ? ['1.13.2'] : []])
  const newest = await fetchJar(VERSION)
  // What came of a version before stays, unless something it goes by has changed.
  const programs = sources('lane.js')
  const keys = new Map(await Promise.all(entries.map(async e => [e, await keyOf(e, programs, options['minecraft-data'])])))
  const before = new Map(entries.map(e => [e, options.fresh ? undefined : kept('made', keys.get(e))]).filter(([, bytes]) => bytes))
  const lanes = new Lanes(entries.length - before.size, () => ({ minecraftData: options['minecraft-data'], often: met(newest) }))
  const packs = await Promise.all(entries.map(async entry => {
    const bytes = before.get(entry) ?? Buffer.from(JSON.stringify(await lanes.ask(entry)))
    if (!before.has(entry)) keep('made', keys.get(entry), bytes)
    const pack = JSON.parse(bytes)
    return pack && { ...pack, entry, files: new Map(pack.files) }
  }))
  const there = packs.filter(Boolean)
  const first = plan(newest, locate(newest, there.flatMap(p => [...p.files.values()].flatMap(filesOf))), there)
  // The files the plugin changes are made by the engine's own code, which must have the recipe for
  // them first. With those the packs can be laid out, and the engine makes them all as a check.
  write(first, there)
  const jar = await clientFile(VERSION)
  const changed = path.join(OUT, 'changed')
  fs.rmSync(changed, { recursive: true, force: true })
  fs.mkdirSync(changed, { recursive: true })
  run('changed', jar, changed)
  const second = finish(first, first.made.map((_, i) => fs.readFileSync(path.join(changed, String(i)))))
  const done = write(second, there)
  const said = new Map([...run('packs', jar, OUT).matchAll(/^(\d+) ([0-9a-f]{40}) (\d+)$/gm)].map(m => [Number(m[1]), m[2]]))
  const versions = there.map((p, i) => {
    const { sha1, size, files } = done.sizes[i]
    if (said.get(p.protocols[0]) !== sha1) throw new Error(`the engine makes another pack for ${p.version}: ${said.get(p.protocols[0])}, not ${sha1}`)
    return { version: p.version, protocols: p.protocols, missingItems: p.lacks, items: p.items.length - p.swaps, states: p.states.reduce((n, r) => n + r[1], 0), files, size, sha1, ...(p.chosen && { blocks: p.blocks }) }
  })
  // Read back as the game would, unless the same pack made from the same was.
  const wrong = (await Promise.all(there.map(async (p, i) => {
    const well = `${keys.get(p.entry)}-${done.sizes[i].sha1}`
    if (!options.fresh && kept('made', well)) return []
    const said = await lanes.ask(p.entry, fs.readFileSync(path.join(OUT, `${done.sizes[i].sha1}.zip`)))
    if (!said.length) keep('made', well, 'read back')
    return said
  }))).flat()
  lanes.close()
  if (wrong.length) throw new Error(`${wrong.length} faults in the packs:\n${wrong.slice(0, 40).join('\n')}`)
  const { parts, files } = first.where
  if (!asked) fs.writeFileSync(PAGE, report(there.filter(p => p.chosen).map(p => ({ versions: spoken(p.protocols, p.version, options['minecraft-data']), chosen: p.chosen }))))
  if (!asked) fs.writeFileSync(AIMS, listed(aims(factsOf(FACTS, VERSION, newest), new Set(there.flatMap(p => p.chosen?.shown ?? []).filter(s => s.aimed).map(s => s.block.name)))))
  if (!asked) fs.writeFileSync(MADE, `{
  "inputs": ${JSON.stringify(hashOf(JSON.stringify(started)))},
  "version": ${JSON.stringify(VERSION)},
  "fetched": ${JSON.stringify({ parts: parts.length, bytes: parts.reduce((n, p) => n + p.to - p.from, 0), files: files.length, used: files.reduce((n, f) => n + f.packed, 0) })},
  "pieces": ${JSON.stringify(done.pieces)},
  "changed": ${first.made.length},
  "packs": [
${versions.map(v => `    ${JSON.stringify(v)}`).join(',\n')}
  ],
  "from": {
${Object.entries(started).map(e => `    ${e.map(v => JSON.stringify(v)).join(': ')}`).join(',\n')}
  }
}
`)
  clear('made')
  console.log(`${lanes.done} versions worked through${before.size ? `, ${before.size} as they were` : ''}`)
  for (const v of versions) console.log(`${v.version}: ${v.items} of ${v.missingItems} items, ${v.files} files, ${v.size} bytes`)
  console.log(`${files.length} files in ${parts.length} parts, ${parts.reduce((n, p) => n + p.to - p.from, 0)} bytes to fetch; ${done.entries} entries; recipe ${done.recipe}, table ${done.table}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => {
    console.error(`${e.stack}\nRun node tools/textures/build.js`)
    process.exit(1)
  })
}
