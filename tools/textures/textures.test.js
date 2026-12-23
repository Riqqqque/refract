import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { embedded, stale } from './build.js'
import { CLIENTS, meta } from './clients.js'
import { items } from './data.js'
import { Files } from './files.js'
import { dressWorn, restsFor, staysFor } from './items.js'
import { sources } from './kept.js'
import { clouds, faults } from './verify.js'
import { lackedWorn, runs } from './version.js'
import { wornModel } from './worn.js'

const HERE = new URL('./', import.meta.url)
const engine = name => new URL(`../../engine/gen/${name}`, import.meta.url)
const made = JSON.parse(fs.readFileSync(new URL('made.json', HERE), 'utf8'))

test('the packs are made from what is here now', () => {
  assert.deepEqual(stale(made), [], 'run node tools/textures/build.js')
  const [recipe, looks] = ['textures.bin', 'looks.bin'].map(f => fs.readFileSync(engine(f)))
  assert.equal(fs.readFileSync(engine('looks.calx'), 'utf8').replaceAll('\r\n', '\n'), embedded(recipe.length, looks.length))
  // The engine's table names the packs by the SHA-1s written down here.
  for (const { sha1 } of made.packs) assert.ok(looks.includes(Buffer.from(sha1, 'hex')), sha1)
})

test('what the packs were made from and is another now is named', () => {
  const from = { ...made.from, 'tools/textures/match.js': '0', 'the mappings of 1.16.5': '0', 'tools/textures/gone.js': '0' }
  assert.deepEqual(stale({ from }).sort(), ['the mappings of 1.16.5', 'tools/textures/gone.js', 'tools/textures/match.js'])
})

test('a version is made again for a change in any file its pack goes by', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-reads-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  // What the programs of lane.js open while they start. What they open for one version is in `keyOf`.
  const reads = pathToFileURL(fileURLToPath(new URL('../../tests/harness/lib/reads.js', HERE))).href
  const env = { ...process.env, NODE_OPTIONS: `--import=${reads}`, REFRACT_READS: folder, REFRACT_READS_FOR: 'lane.js' }
  const programs = ['version.js', 'verify.js', 'report.js'].map(f => `import '${new URL(f, HERE).href}'`).join('\n')
  execFileSync(process.execPath, ['--input-type=module', '-e', programs], { env })
  const opened = fs.readdirSync(folder).flatMap(f => fs.readFileSync(path.join(folder, f), 'utf8').split('\n').slice(1).filter(Boolean))
  assert.ok(opened.includes('tools/textures/match.js'))
  const known = sources('lane.js')
  // The mappings count by version, and the programs that ask for the facts by the folder of their answers.
  const apart = f => f === 'engine/mappings/mappings.bin' || /^tools\/(textures\/facts|blocks)\//.test(f) || f === 'tests/harness/lib/reads.js' || f === '.git'
  assert.deepEqual(opened.filter(f => !(f in known) && !apart(f)), [])
})

test('every item a game from 1.14 on lacks has a look', () => {
  const all = CLIENTS.filter(c => c.protocols[0] >= 477)
  assert.deepEqual(made.packs.filter(p => p.protocols[0] >= 477).map(p => p.version), all.map(c => c.version))
  for (const p of made.packs.filter(p => p.protocols[0] >= 477)) assert.equal(p.items, p.missingItems, p.version)
})

test('from 1.9 to 1.13.2 an item is its stand-in in the hand if that one does more there than a sword', () => {
  const rests = (name, base) => restsFor({ name, base }, items)
  // Not a block, or shown as something that isn't one.
  for (const [name, base] of [['copper_ingot', 'iron_ingot'], ['lantern', 'glowstone_dust'], ['white_cushion', 'white_carpet'], ['blue_egg', 'egg'], ['bee_spawn_egg', 'pig_spawn_egg'], ['music_disc_pigstep', 'music_disc_cat']]) assert.equal(rests(name, base), undefined, name)
  // Put down at once, eaten, drunk, a rest between two, what goes in a loom, and a boat.
  for (const [name, base] of [['deepslate', 'stone'], ['lantern', 'torch'], ['sweet_berries', 'apple'], ['honey_bottle', 'potion'], ['wind_charge', 'experience_bottle'], ['blue_dye', 'lapis_lazuli'], ['creeper_banner_pattern', 'paper'], ['cherry_boat', 'oak_boat']]) assert.ok(rests(name, base), name)
  // The game shows more of these than a picture. A box is just a block before there were any.
  assert.deepEqual([['jungle_pyramid_map', 'filled_map'], ['shulker_box', 'purple_shulker_box'], ['shulker_box', 'trapped_chest'], ['deepslate', 'stone']].map(([name, base]) => staysFor({ name, base })), ['map', 'box', undefined, undefined])
})

test('from 1.9 to 1.13.2 every other item a game lacks has a look', () => {
  const all = CLIENTS.filter(c => c.protocols[0] > 47 && c.protocols[0] < 477)
  const packs = made.packs.filter(p => p.protocols[0] > 47 && p.protocols[0] < 477)
  assert.deepEqual(packs.map(p => p.version), all.map(c => c.version))
  const looks = protocol => lackedWorn(protocol).filter(i => !staysFor(i)).map(i => i.name)
  for (const { version, protocols, items: count } of packs) {
    const has = looks(protocols.at(-1))
    // Before 1.13 up to six blocks go as a stone with a silverfish in it.
    const stones = count - has.length
    assert.ok(stones >= 0 && stones <= (protocols[0] < 393 ? 6 : 0), `${version}: ${count} of ${has.length}`)
    // 1.11 shares its pack with 1.11.2, which has iron nuggets.
    for (const p of protocols) assert.deepEqual(looks(p).filter(name => !has.includes(name)), p === 315 ? ['iron_nugget'] : [], `${p} in the pack of ${version}`)
  }
})

test('a model goes by how worn a stack is, and a real one looks like itself', () => {
  const jar = json => ({ version: 'test', json: () => json, read: () => Buffer.from(JSON.stringify(json)) })
  // As the game does it: the last whose every number is reached.
  const seen = ({ json }, damage, damaged, more = {}) => {
    const has = { damage: damage / 250, damaged: damaged ? 1 : 0, ...more }
    return json.overrides.findLast(o => Object.entries(o.predicate).every(([k, v]) => (has[k] ?? 0) >= v))?.model ?? 'itself'
  }
  const own = { parent: 'item/handheld', textures: { layer0: 'item/x' } }
  const model = wornModel({ newest: jar(own), client: jar(own) }, 'x', 250, ['copper', 'disc'], 1)
  assert.deepEqual([0, 1, 2, 3, 200].map(n => seen(model, n, false)), ['itself', 'copper', 'disc', 'item/x', 'item/x'])
  // The numbers of engine/textures/worn.calx: a stretch is 10 long, and 3 to 5 of each show the look.
  assert.deepEqual([1, 2, 3, 5, 6, 10, 16, 18, 122, 123, 125, 126, 249].map(n => seen(model, n, true)),
    ['item/x', 'item/x', 'copper', 'copper', 'item/x', 'item/x', 'item/x', 'item/x', 'item/x', 'copper', 'copper', 'item/x', 'item/x'])
  // A bow that is drawn looks drawn, worn or not.
  const bow = { ...own, overrides: [{ predicate: { pulling: 1 }, model: 'drawn' }] }
  const both = wornModel({ newest: jar(own), client: jar(bow) }, 'x', 250, ['crossbow'], 1)
  assert.deepEqual([[0, false], [40, false], [40, true], [43, true]].map(([n, d]) => seen(both, n, d, { pulling: 1 })), ['drawn', 'drawn', 'drawn', 'crossbow'])
  assert.throws(() => wornModel({ newest: jar(own), client: jar(own) }, 'x', 20, Array(6).fill('y'), 6), /don't fit/)
})

test('a picture a game before 1.13 misreads is written anew for it', () => {
  const png = (color, chunk = '') => Buffer.concat([Buffer.alloc(25), Buffer.from([color]), Buffer.from(chunk)])
  const pictures = { gray: png(0), clear: png(0, 'tRNS'), faint: png(4), hole: png(2, 'tRNS'), full: png(6), color: png(2), palette: png(3, 'tRNS') }
  const newest = { has: file => !file.endsWith('.mcmeta'), read: file => pictures[/(\w+)\.png$/.exec(file)[1]] }
  const kinds = protocol => {
    const files = new Files(newest, { has: () => false }, protocol)
    for (const name of Object.keys(pictures)) files.texture(`item/${name}`)
    return [...files.files.values()].map(f => f.kind)
  }
  assert.deepEqual(kinds(340), [2, 2, 2, 2, 1, 1, 1])
  assert.deepEqual(kinds(393), [1, 1, 1, 1, 1, 1, 1])
})

test('the page about blocks has the counts of the packs', () => {
  const page = fs.readFileSync(new URL('../../docs/BLOCK_LOOKS.md', import.meta.url), 'utf8')
  const rows = page.split('\n').filter(l => / \| \*\*\d+\*\* \| /.test(l)).map(l => l.split('|').slice(1, -1).map(c => c.trim()))
  const packs = made.packs.filter(p => p.blocks)
  assert.ok(packs.length)
  assert.deepEqual(packs.map(p => p.version), CLIENTS.filter(c => c.blocks).map(c => c.version))
  for (const [i, { version, blocks: b }] of packs.entries()) {
    const [name, missing, shown, displays, ...rest] = rows[i]
    assert.ok(name.endsWith(version), `${name} is ${version}`)
    assert.deepEqual([Number(missing), shown, rest.at(-1)], [b.missing, `**${b.shown}**`, `${b.used} of ${b.spare}`])
    const left = Object.values(b.left).reduce((n, m) => n + m, 0)
    assert.equal(rest.slice(0, -1).reduce((n, c) => n + Number(c), 0), left)
    assert.equal(displays, b.coats ? `**${b.coats}**` : '')
    assert.equal(b.shown + b.coats + left, b.missing)
  }
})

test('nothing of Mojang\'s is here, and it is fetched from them', () => {
  const recipe = fs.readFileSync(engine('textures.bin')).toString('latin1')
  assert.match(recipe.slice(0, 200), /https:\/\/piston-data\.mojang\.com\/v1\/objects\/[0-9a-f]{40}\/client\.jar/)
  assert.equal(recipe.indexOf('PNG'), -1)
  const here = fs.readdirSync(HERE, { recursive: true }).filter(f => /\.(png|jar|zip|class)$/.test(f))
  assert.deepEqual(here, [])
})

test('a game is told its own format, in the words it knows', () => {
  assert.deepEqual(Object.keys(meta(6).pack), ['pack_format', 'description'])
  assert.deepEqual(Object.keys(meta(69).pack), ['min_format', 'max_format', 'description'])
})

test('worn armor has the layers the game knows, in the file it reads', () => {
  const jar = files => ({ files, has: f => f in files, list: at => Object.keys(files).filter(f => f.startsWith(at)), json: f => files[f] })
  const copper = { layers: { humanoid: [{ texture: 'minecraft:copper' }], nautilus_body: [{ texture: 'minecraft:copper' }] } }
  for (const [protocol, folder] of [[768, 'models/equipment'], [769, 'equipment']]) {
    const files = new Files(jar({ 'equipment/copper.json': copper }), jar({ [`${folder}/iron.json`]: { layers: { humanoid: [] } } }), protocol)
    assert.equal(files.equipment('copper', 'horse_body'), undefined)
    assert.equal(files.files.size, 0)
    assert.equal(files.equipment('copper', 'humanoid'), 'minecraft:copper')
    assert.deepEqual([...files.files.keys()], [`assets/minecraft/${folder}/copper.json`, 'assets/minecraft/textures/entity/equipment/humanoid/copper.png'])
    assert.deepEqual(files.files.get(`assets/minecraft/${folder}/copper.json`).json, { layers: { humanoid: [{ texture: 'minecraft:copper' }] } })
    // One the game has a file for goes beside it.
    const own = new Files(jar({ 'equipment/copper.json': copper }), jar({ [`${folder}/copper.json`]: { layers: { humanoid: [] } } }), protocol)
    assert.equal(own.equipment('copper', 'humanoid'), 'refract:copper')
    assert.equal([...own.files.keys()][0], `assets/refract/${folder}/copper.json`)
  }
})

test('copper armor is a trim where a stack can\'t say what is worn', () => {
  const jar = { has: () => true, list: () => [], json: () => ({}) }
  const files = new Files(jar, jar, 767)
  files.trims('copper')
  const pictures = ['worn_copper', 'worn_leggings_copper']
  assert.deepEqual([...files.files.keys()], [...pictures.map(p => `assets/refract/textures/trims/models/armor/${p}.png`), 'assets/minecraft/atlases/armor_trims.json'])
  assert.deepEqual(files.files.get('assets/minecraft/atlases/armor_trims.json').json.sources.map(s => s.resource), pictures.map(p => `refract:trims/models/armor/${p}`))
  assert.throws(() => files.trims('bronze'), /no trim for bronze/)
})

test('up to 1.16.5 a pack takes the clouds away, and later none does', () => {
  const pack = (...paths) => ({ files: new Map(paths.map(p => [p, {}])) })
  const files = new Files({ has: () => true, read: () => Buffer.alloc(40, 6) }, { has: () => true }, 754)
  files.clearSky()
  const clear = pack(...files.files.keys())
  assert.deepEqual([47, 754].flatMap(p => clouds(clear, p)), [])
  assert.deepEqual([755, 777].flatMap(p => clouds(pack(), p)), [])
  assert.match(clouds(pack(), 754)[0], /at sea level/)
  assert.match(clouds(clear, 755)[0], /no clouds/)
})

test('what a pack lacks is found', () => {
  const zip = files => ({ files: new Map(Object.keys(files).map(f => [`assets/minecraft/${f}`, {}])), readPath: p => Buffer.from(JSON.stringify(files[p.slice(17)])) })
  const client = zip({ 'textures/item/there.png': null, 'atlases/a.json': { sources: [{ textures: ['trims/x'], permutations: { gold: 'y' } }] } })
  const look = (model, protocol = 754) => faults(zip({ 'models/item/a.json': model }), client, protocol)
  assert.deepEqual(look({ parent: 'builtin/generated', textures: { layer0: 'item/there', layer1: 'minecraft:trims/x_gold' } }), [])
  assert.match(look({ parent: 'item/none' })[0], /item\/none, which is nowhere/)
  assert.match(look({ textures: { layer0: 'item/none' } })[0], /which is nowhere/)
  assert.match(look({ textures: { layer0: { sprite: 'item/there' } } })[0], /no text/)
  assert.deepEqual(look({ textures: { layer0: { sprite: 'item/there' } } }, 775), [])
  assert.match(look({ elements: [{ from: [0, 0, 0], to: [1, 1, 1], faces: {}, rotation: { angle: 30, axis: 'x' } }] })[0], /turned by 30/)
  assert.match(look({ textures: { particle: '#side', side: 'item/there' } }, 498)[0], /particle names a picture through another/)
})

const jar = files => {
  const texts = new Map(Object.entries(files).map(([f, json]) => [`models/${f}.json`, JSON.stringify(json)]))
  return { has: f => texts.has(f), read: f => Buffer.from(texts.get(f)), json: f => JSON.parse(texts.get(f)) }
}

test('a model that reaches far out of its block has no soft shadow', () => {
  const petal = (angle, own) => ({ elements: [{ from: [8, 15.7, 0], to: [24, 15.7, 16], faces: {}, rotation: { origin: [8, 16, 0], axis: 'z', angle } }], ...own })
  const newest = jar({ 'block/far': petal(-22.5), 'block/up': petal(-90), 'block/said': petal(0, { ambientocclusion: true }) })
  const files = new Files(newest, jar({}), 754)
  const edits = name => { files.model(name); return files.files.get(`assets/minecraft/models/${name}.json`).edits }
  assert.deepEqual(edits('block/far'), [[1, 0, '"ambientocclusion": false,']])
  assert.equal(edits('block/up'), undefined)
  assert.equal(edits('block/said'), undefined)
})

test('before 1.15 a picture has its own name, and not that of another one', () => {
  const elements = [{ from: [0, 0, 0], to: [16, 16, 16], faces: { up: { texture: '#side' } } }]
  const textures = { particle: '#side', side: '#wall', wall: { sprite: 'block/wall' }, waits: '#waits', given: '#child' }
  const newest = { ...jar({ 'block/roots': { textures, elements } }), has: () => true }
  const read = protocol => {
    const files = new Files(newest, { has: () => false }, protocol)
    files.texture = () => {}
    files.model('block/roots')
    const { edits = [] } = files.files.get('assets/minecraft/models/block/roots.json')
    let s = newest.read('models/block/roots.json').toString()
    for (const [at, length, by] of [...edits].reverse()) s = s.slice(0, at) + by + s.slice(at + length)
    return JSON.parse(s)
  }
  const own = { particle: 'block/wall', side: 'block/wall', wall: 'block/wall', waits: '#waits', given: '#child' }
  assert.deepEqual(read(498).textures, own)
  assert.deepEqual(read(498).elements, elements)
  assert.deepEqual(read(573).textures, { ...own, particle: '#side', side: '#wall' })
})

test('what is made of a model that has changed shape since gets the newer one', () => {
  const bed = height => ({ elements: [{ from: [0, 0, 0], to: [16, height, 16], faces: {} }] })
  const newest = jar({ 'block/bed': bed(2), 'block/same': bed(1), 'block/a': { parent: 'minecraft:block/bed' }, 'block/b': { parent: 'block/same' } })
  const files = new Files(newest, jar({ 'block/bed': bed(1), 'block/same': bed(1) }), 763)
  files.model('block/a')
  files.model('block/b')
  assert.deepEqual([...files.files.keys()].sort(), ['assets/minecraft/models/block/a.json', 'assets/minecraft/models/block/b.json', 'assets/refract/models/block/bed.json'])
  assert.match(JSON.stringify(files.files.get('assets/minecraft/models/block/a.json').edits), /refract:block\/bed/)
  assert.equal(files.files.get('assets/minecraft/models/block/b.json').kind, 1)
})

test('up to 1.12.2 an item whose model has the name of another one there gets the newer one', () => {
  const stairs = side => ({ elements: [{ from: [0, 0, 0], to: [16, 8, 16], faces: {} }], textures: { side } })
  const both = files => ({ ...jar(files), version: 'test' })
  const newest = both({ 'block/stone_stairs': stairs('minecraft:block/stone') })
  const definition = { model: { type: 'minecraft:model', model: 'minecraft:block/stone_stairs' } }
  newest.json = (json => f => f.startsWith('items/') ? definition : json(f))(newest.json)
  const files = new Files(newest, both({ 'block/stone_stairs': stairs('blocks/cobblestone'), 'item/diamond_pickaxe': {} }), 340)
  files.texture = () => {}
  const { id } = items.get('stone_stairs')
  dressWorn(files, [{ name: 'stone_stairs', id, base: 'cobblestone_stairs' }], name => name, () => 1561, items)
  assert.match(JSON.stringify(files.files.get('assets/minecraft/models/item/diamond_pickaxe.json')), /refract:block\/stone_stairs/)
  assert.ok(files.files.has('assets/refract/models/block/stone_stairs.json'))
})

test('runs and pairs say the same', () => {
  const pairs = [[1, 9], [2, 9], [3, 9], [7, 20], [8, 21], [9, 22], [10, 5]]
  const back = runs(pairs).flatMap(([first, count, target, step]) => Array.from({ length: count }, (_, i) => [first + i, target + i * step]))
  assert.deepEqual(back, pairs)
  assert.deepEqual(runs(pairs, id => id < 3 ? 'copper' : 'waxed_copper'), [[1, 2, 9, 0], [3, 1, 9, 0], [7, 3, 20, 1], [10, 1, 5, 0]])
})
