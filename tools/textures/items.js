// How each item an older game lacks gets its own look there.
//
// Up to 1.21.1 the stand-in item gets a number, its `custom_model_data`, on which the stand-in's own
// model picks another. From 1.21.2 a stack names its model itself (`item_model`), and from 1.21.4 the
// name is that of an item definition, which the pack can take from the newest client as it is. From 1.9
// to 1.13.2 there is only how worn an item is (worn.js).
import { places, use } from '../../tests/harness/lib/item-kinds.js'
import { bare, edit, resolve, text, tint } from './files.js'
import { shape } from './shapes.js'
import { wornModel } from './worn.js'

/** The first protocol whose stacks name their model, and the first with item definitions. */
export const NAMED = 768
export const DEFINED = 769

/** The first protocol whose game draws trims on armor: 1.20. */
const TRIMS = 763

/** An item's `custom_model_data` is this plus its ID. */
export const NUMBERS = 14000000

// The parts of a set of armor: the slot each is worn in, as an `equippable` numbers them, and the layer it is drawn on.
const PARTS = { boots: [1, 'humanoid'], leggings: [2, 'humanoid_leggings'], chestplate: [3, 'humanoid'], helmet: [4, 'humanoid'], horse_armor: [6, 'horse_body'] }

// Items the game colors by itself, whatever model they have, up to 1.21.3 (`ItemColors`). A picture
// that has its colors already would get them twice, so those go on another item.
const COLORED = /^(vine|lily_pad|(short_|tall_)?grass|(large_)?fern|(oak|spruce|birch|jungle|acacia|dark_oak|mangrove)_leaves|leather_\w+)$/

// The item of 26.4 to send in place of the stand-in `base`, if that one's colors would be wrong.
function uncolored (base, definition, flat) {
  // Eggs come in two colors the game picks. The ghast's are nearly white.
  if (base.endsWith('_spawn_egg')) return 'ghast_spawn_egg'
  if (definition.model.tints?.[0].type === 'minecraft:grass') return 'short_grass'
  // The game colors every potion. Milk is drunk too, one to a slot.
  if (base === 'potion') return 'milk_bucket'
  return flat && COLORED.test(base) ? 'paper' : null
}

/**
 * The leather armor a newer piece goes as in the player's own windows, dyed in the color of the piece, or undefined. The engine has the
 * same rule, and why (`own_leather` in engine/steps/s777_778/armor.calx).
 */
export function leatherFor (name, protocol) {
  const [, kind, part] = /^(copper|netherite)_(boots|leggings|chestplate|helmet)$/.exec(name) ?? []
  const is = kind === 'copper' ? protocol < TRIMS && !(part === 'boots' && protocol >= 755) : kind && protocol > 47 && protocol < 735
  return is ? `leather_${part}` : undefined
}

// The model of a piece that goes as leather armor. The game puts the dye on the first layer of any model that one has, so the piece's own
// picture is there twice, and the second covers the first.
function overDye (files, name) {
  const { textures: { layer0, ...others }, elements } = resolve(files.newest, `item/${name}`)
  if (elements || Object.keys(others).length) throw new Error(`${name} is drawn another way now`)
  files.texture(layer0)
  files.put(`assets/refract/models/item/${name}.json`, text({ parent: 'item/generated', textures: { layer0, layer1: layer0 } }))
  return `refract:item/${name}`
}

/**
 * The model of a block that keeps its own colors on the stand-in `base`: where the game would color it by
 * that one, it gets a copy the game leaves alone. A color of the item's own is put on its picture.
 */
function kept (files, name, base, model, definition) {
  const colored = resolve(files.newest, model).elements?.some(e => Object.values(e.faces).some(f => f.tintindex !== undefined))
  if (!COLORED.test(base) || !colored) return model
  const own = definition.model.tints?.[0]
  if (!own) return files.untinted(model)
  if (own.type !== 'minecraft:constant') throw new Error(`${name} has the color ${own.type} on ${base}`)
  return inColor(files, name, model, own.value)
}

// `model` with its one picture in the color `value`, for an item the game doesn't color.
function inColor (files, name, model, value) {
  const { parent, textures } = files.newest.json(`models/${bare(model)}.json`)
  const [key, picture] = Object.entries(textures)[0]
  files.put(`assets/refract/textures/item/${name}.png`, tint(`textures/${bare(picture)}.png`, value & 0xFFFFFF))
  files.put(`assets/refract/models/item/${name}.json`, text({ parent: resolve(files.newest, model).elements ? files.untinted(parent) : parent, textures: { [key]: `refract:item/${name}` } }))
  return `refract:item/${name}`
}

/**
 * How item `name` looks when worn, for a stack that says so itself: `[slot, equipment asset]`, or nothing. The asset gets
 * its place in the pack. From 1.20 to 1.21.1 copper armor is iron armor with a trim (engine/textures/trims.calx), and a horse's has none.
 */
function worn (files, name) {
  const [, asset, part] = /^(\w+?)_(boots|leggings|chestplate|helmet|horse_armor)$/.exec(name) ?? []
  if (!part || files.protocol < TRIMS) return
  const [slot, layer] = PARTS[part]
  if (files.protocol < NAMED) {
    if (part === 'horse_armor') return
    files.trims(asset)
    return [slot, `minecraft:${asset}`]
  }
  const id = files.equipment(asset, layer)
  return id && [slot, id]
}

/** The one model of an item definition that shows best what the item is. */
export function mainModel (model) {
  switch (bare(model.type)) {
    case 'model': return model
    case 'condition': return mainModel(model.on_false)
    case 'select': return mainModel(shown(model))
    case 'range_dispatch': return mainModel(model.fallback ?? model.entries[0].model)
    default: throw new Error(`no single model shows an item that is ${model.type}`)
  }
}

// What an item looks like in the inventory where that depends on where it is seen.
function shown (select) {
  const inventory = select.cases.find(c => [c.when].flat().includes('gui'))
  return inventory && bare(inventory.model.type) === 'model' ? inventory.model : select.fallback
}

/**
 * Gives the items `missing` ([{ name, id, base }]) their look, puts what that takes in `files`, and
 * returns what the engine must know: [{ id, name, as, worn }], the items with a look, the item of 26.4 one
 * goes as where that isn't its usual stand-in, and what `worn` says. `named` gives the client's name for an
 * item of 26.4. `more` has further numbers for some of the client's items: name to [[number, model]].
 */
export function dressItems (files, missing, named, more = new Map()) {
  const { newest, client, protocol } = files
  const out = []
  const numbers = new Map()
  for (const { name, id, base } of missing) {
    const definition = newest.json(`items/${name}.json`)
    if (protocol >= DEFINED) {
      define(files, name, definition)
      out.push({ id, name, worn: worn(files, name) })
      continue
    }
    const leather = leatherFor(name, protocol)
    let model = leather ? overDye(files, name) : shape(files, name, definition.model)
    if (!model) model = kept(files, name, base, mainModel(definition.model).model, definition)
    files.model(model)
    const flat = !model.startsWith('refract:') && !resolve(newest, model).elements
    const other = leather ?? uncolored(base, definition, flat)
    const shownAs = other ? named(other) : base
    out.push({ id, name, ...(other && { as: other }), worn: worn(files, name) })
    if (protocol >= NAMED) {
      const own = `models/item/${name}.json`
      if (bare(model) !== `item/${name}`) files.put(`assets/minecraft/${own}`, text({ parent: model }))
      continue
    }
    if (!numbers.has(shownAs)) numbers.set(shownAs, [])
    numbers.get(shownAs).push([NUMBERS + id, model])
  }
  for (const [base, list] of more) numbers.set(base, [...numbers.get(base) ?? [], ...list])
  for (const [base, list] of numbers) {
    files.files.set(`assets/minecraft/models/item/${base}.json`, withNumbers(files, base, list.sort((a, b) => a[0] - b[0])))
  }
  return out
}

// From 1.21.4: the newest client's own definition, or one of ours for what the game has no code for.
function define (files, name, { model }) {
  const own = known(files, model) ? null : shape(files, name, model)
  if (own) files.put(`assets/minecraft/items/${name}.json`, text({ model: { type: 'minecraft:model', model: own } }))
  else files.definition(name)
}

// What an item goes as from 1.9 to 1.13.2 that doesn't wear out: a sword does nothing on a right click
// there, and tells the server of each. The others dig, till, or are put on.
const CARRIER = 'stone_sword'

// What a stack goes as. It needs a number for each of some 250 items, and a stone sword lasts 131 uses.
const STACKS = 'diamond_sword'

// Stand-ins the game puts down in one place only, farmland or a jungle log, and the items that go there too. Any other
// item loses nothing as a sword.
const SOWN = { wheat_seeds: ['torchflower_seeds', 'pitcher_pod'], cocoa_beans: [] }

// What the items of `restsFor` go as, a share of them as each. In the hand they are their stand-in, so anything that lasts
// long will do. A game goes through all the looks of an item each time it draws one, so they aren't all on the same.
const SHARES = ['diamond_pickaxe', 'diamond_axe', 'diamond_shovel', 'diamond_hoe']

// The grass of an item: `GrassColor.getDefaultColor`, of the temperature 0.5 and the downfall 1 its definitions name.
const GRASS = 0x7CBD6B

// Why an item is its stand-in in the player's own hand from 1.9 to 1.13.2: that one does there what it does, and a sword
// can't. Everywhere else it is itself. The first are those that stack. `base` is the stand-in, both are named as in 26.4.
// Refract itself shows the loom to these games, in a chest, and has to know what lies in it
// (engine/steps/s767_768/choices.calx).
const RESTS = {
  block: (name, base) => places(name) && places(base) && (SOWN[base]?.includes(name) ?? true),
  food: name => ['eat', 'drink'].includes(use(name)),
  rest: name => name === 'wind_charge',
  loom: name => name.endsWith('_dye')
}
const RESTS_ALONE = {
  box: name => name.endsWith('shulker_box'),
  boat: name => /_(boat|raft)$/.test(name),
  bucket: name => name.endsWith('bucket'),
  stew: name => name.endsWith('_stew'),
  loom: name => name.endsWith('_banner_pattern')
}

/** Which of these an item of 26.4 is where `base` is its stand-in, or undefined if it is itself in the hand too. */
export const restsFor = ({ name, base }, items) =>
  Object.entries(items.get(name).stackSize > 1 ? RESTS : RESTS_ALONE).find(([, is]) => is(name, base))?.[0]

// Why an item is its stand-in everywhere, though it could have a look: the game shows more of that one than a picture.
const STAYS = {
  // What is drawn on it, in the hand and in a frame.
  map: base => base === 'filled_map',
  // What is in it, when the player points at it.
  box: base => base.endsWith('shulker_box')
}

/** Which of these an item of 26.4 is where `base` is its stand-in, or undefined if it gets a look. */
export const staysFor = ({ base }) => Object.entries(STAYS).find(([, is]) => is(base))?.[0]

/**
 * The same for 1.9 to 1.13.2, for the items `missing` ([{ name, id, base }], `base` an item of 26.4)
 * that `staysFor` has nothing on. `uses` gives how often the client lets an item of 26.4 be used, 0 if it doesn't wear
 * out. Returns { looks: [{ id, name, as, look, uses, carried, rests }], bases: [{ id, name, uses, looks, worn, models }] }: what each
 * goes as, its number there, how long it lasts itself, whether the two have nothing in common, whether it is its stand-in
 * in the hand, and what the numbers of each base are, with the model of each.
 */
export function dressWorn (files, missing, named, uses, items) {
  const { newest } = files
  const groups = new Map()
  const all = missing.filter(i => !staysFor(i))
  const resting = all.filter(i => restsFor(i, items))
  for (const item of all) {
    const { name, id, base } = item
    const { stackSize, maxDurability = 0 } = items.get(name)
    const nth = resting.indexOf(item)
    const as = leatherFor(name, files.protocol) ?? (nth >= 0 ? SHARES[Math.floor(nth * SHARES.length / resting.length)] : stackSize > 1 ? STACKS : maxDurability && uses(base) ? base : CARRIER)
    if (!groups.has(as)) groups.set(as, [])
    groups.get(as).push({ id, name, as, uses: maxDurability, carried: as !== base, rests: nth >= 0 })
  }
  const looks = []
  const bases = []
  for (const [as, group] of groups) {
    // Those that wear out come first.
    group.sort((a, b) => (b.uses > 0) - (a.uses > 0) || a.id - b.id)
    const worn = group.filter(i => i.uses).length
    const models = group.map(({ name }) => {
      const definition = newest.json(`items/${name}.json`)
      const model = leatherFor(name, files.protocol) ? overDye(files, name) : dyed(files, name, definition.model) ?? shape(files, name, definition.model) ?? painted(files, name, mainModel(definition.model))
      // Up to 1.12.2 `stone_stairs` is cobblestone, and `pumpkin` has a face.
      return model.startsWith('refract:') ? model : bare(files.named(model))
    })
    files.files.set(`assets/minecraft/models/item/${named(as)}.json`, wornModel(files, named(as), uses(as), models, worn))
    looks.push(...group.map((i, n) => ({ ...i, look: n + 1 })))
    bases.push({ id: items.get(as).id, name: as, uses: uses(as), looks: group.length, worn, models })
  }
  return { looks, bases: bases.sort((a, b) => a.id - b.id) }
}

// A model of an item that is dyed, in the color it has undyed: these games only color leather armor.
function dyed (files, name, { type, model, tints }) {
  if (bare(type) !== 'model' || bare(tints?.[0].type ?? '') !== 'dye') return null
  const { textures: { layer0, ...others }, elements } = resolve(files.newest, model)
  if (elements || tints.length > 1) throw new Error(`${name} is dyed another way now`)
  for (const t of Object.values(others)) files.texture(t)
  files.put(`assets/refract/textures/item/${name}.png`, tint(`textures/${layer0}.png`, tints[0].default & 0xFFFFFF))
  files.put(`assets/refract/models/item/${name}.json`, text({ parent: 'item/generated', textures: { layer0: `refract:item/${name}`, ...others } }))
  return `refract:item/${name}`
}

// A model of an item the newest game colors by itself, in that color.
function painted (files, name, { model, tints }) {
  if (!tints) return model
  const [{ type, value, temperature, downfall }, ...others] = tints
  const grass = bare(type) === 'grass' && temperature === 0.5 && downfall === 1
  if (others.length || !(grass || bare(type) === 'constant')) throw new Error(`${name} is colored another way now`)
  return inColor(files, name, model, grass ? GRASS : value)
}

// Whether the client can draw all of an item definition.
function known ({ protocol }, model) {
  const s = JSON.stringify(model)
  return !(protocol < 773 && s.includes('"minecraft:copper_golem_statue"')) && !(protocol < 775 && s.includes('"transformation"'))
}

/**
 * The model of item `base` as the client has it, with another for each [number, model] of `list`.
 * The first files of the pack that take the place of the client's own: all of theirs must stay.
 */
function withNumbers ({ newest, client }, base, list) {
  const file = `models/item/${base}.json`
  const ours = [...list, [list.at(-1)[0] + 1, `item/${base}`]].map(([n, model]) => ({ predicate: { custom_model_data: n }, model }))
  const own = client.json(file)
  const overrides = [...theirs(base, own.overrides ?? []), ...ours]
  // The newest client mostly still has the file, but for the overrides.
  if (newest.has(file) && JSON.stringify(settled(newest.json(file))) === JSON.stringify(settled(own))) {
    const s = newest.read(file).toString('utf8')
    return edit(file, [[s.lastIndexOf('}'), 0, `,"overrides":${JSON.stringify(overrides)}`]])
  }
  const { parent, textures, overrides: _, ...more } = own
  if (base === 'chest') {
    const kept = 'models/item/template_chest.json'
    const s = newest.read(kept).toString('utf8')
    if (JSON.stringify(newest.json(kept).display) !== JSON.stringify(own.display)) throw new Error('chests are held another way now')
    const head = { parent, textures, overrides }
    return edit(kept, [[s.indexOf('{'), 1, `${JSON.stringify(head).slice(0, -1)},`]])
  }
  if (Object.keys(more).length) throw new Error(`${client.version}: the model of ${base} has ${Object.keys(more)} the newest has no file for`)
  return text({ parent, textures, overrides })
}

const settled = ({ overrides, parent, textures = {}, ...more }) => ({ parent: parent && bare(parent), textures: Object.fromEntries(Object.entries(textures).map(([k, v]) => [k, bare(v.sprite ?? v)])), ...more })

// The overrides the client's own model has, written out by their rule, and checked to be just those.
function theirs (base, wanted) {
  if (!wanted.length) return []
  let made
  if (base === 'compass') {
    const at = i => i === 0 ? 0 : (2 * i - 1) / 64
    const frame = i => `item/compass${(16 + i) % 32 === 16 ? '' : `_${String((16 + i) % 32).padStart(2, '0')}`}`
    made = Array.from({ length: 33 }, (_, i) => ({ predicate: { angle: at(i) }, model: frame(i) }))
  } else if (base === 'bundle') {
    made = [{ predicate: { filled: 1e-7 }, model: 'item/bundle_filled' }]
  } else {
    const own = base.split('_')[0]
    made = ['quartz', 'iron', 'netherite', 'redstone', 'copper', 'gold', 'emerald', 'diamond', 'lapis', 'amethyst']
      .map((m, i) => ({ predicate: { trim_type: (i + 1) / 10 }, model: `item/${base}_${m}${m === own ? '_darker' : ''}_trim` }))
  }
  const plainly = l => JSON.stringify(l.map(o => [bare(o.model), o.predicate]))
  if (plainly(made) !== plainly(wanted)) throw new Error(`the overrides of ${base} are others than its rule gives:\n${plainly(wanted)}\n${plainly(made)}`)
  return made
}
