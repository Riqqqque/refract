// Release protocols and the game versions that speak them, as ARCHITECTURE.md lists them
// ("Release protocols"). The engine's generated `engine/gen/versions.calx` is the authority for
// the engine; this copy only lets the harness turn "47", "1.8.9" or "26.4.1" into a protocol and
// a set of version data.

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { repoRoot } from './paths.js'

const require = createRequire(import.meta.url)
const minecraftData = require('minecraft-data')

// minecraft-data gives 1.20.5 to 1.21.1 a potion name that came with 1.21.2 (`PotionContents` of the
// 1.20.6, 1.21.1 and 1.21.3 jars), and a banner recipe that numbers every recipe type after it one too
// high (registry reports of 1.20.6 and 1.21.1). minecraft-protocol reads the same objects.
for (const version of ['1.20.5', '1.20.6', '1.21', '1.21.1']) {
  const data = minecraftData(version)?.protocol
  const potion = data?.types.SlotComponent[1].find(f => f.name === 'data').type[1].fields.potion_contents[1]
  const name = potion?.findIndex(f => f.name === 'customName') ?? -1
  if (name >= 0) potion.splice(name, 1)
  const recipe = data?.play.toClient.types.packet_declare_recipes[1][0].type[1].type[1].find(f => f.name === 'type').type[1]
  const kinds = recipe ? Object.values(recipe.mappings) : []
  const banner = kinds.indexOf('minecraft:crafting_special_banneraddpattern')
  if (banner >= 0) recipe.mappings = Object.fromEntries(kinds.toSpliced(banner, 1).map((kind, id) => [id, kind]))
}

// Two item components it gives in the form of another release: 1.21.2 and 1.21.3 have one number for a
// model (`CustomModelData` of the 1.21.3 jar), and 26.1 has no flag in front of an instrument
// (`InstrumentComponent` of the 26.1.2 jar).
const components = version => minecraftData(version)?.protocol.types.SlotComponent[1].find(f => f.name === 'data').type[1].fields
for (const version of ['1.21.2', '1.21.3']) if (components(version)) components(version).custom_model_data = 'varint'
if (components('26.1')) components('26.1').instrument = components('1.21.4').instrument

// In 1.20.3 and 1.20.4 the sound of an explosion is a name, where minecraft-data has a number, and where a vibration goes is a
// number, where it has a name (`ClientboundExplodePacket` and `PositionSourceType` of the 1.20.4 jar).
for (const version of ['1.20.3', '1.20.4']) {
  const sound = minecraftData(version)?.protocol.play.toClient.types.packet_explosion[1].find(f => f.name === 'sound')
  if (sound) sound.type = ['container', [{ name: 'soundName', type: 'string' }, { name: 'fixedRange', type: ['option', 'f32'] }]]
  const kinds = minecraftData(version)?.protocol.types.particleData[1].fields
  if (kinds) kinds[43] = minecraftData('1.20.5').protocol.types.Particle[1][1].type[1].fields.vibration
}

const field = (container, name) => container[1].find(f => f.name === name)
const leaveOut = (container, name) => { container[1] = container[1].filter(f => f.name !== name) }
const parts = types => field(types.SlotComponent, 'data').type[1].fields

const GLOBAL_POS = ['container', [{ name: 'dimensionName', type: 'string' }, { name: 'location', type: 'position' }]]

/**
 * What minecraft-data has wrong, and with it the supplement, which was made from it: the first and the last protocol and what is
 * right there. Mojang's own code says so (`tools/texts`), and docs/dev/TESTING.md lists the fields.
 */
const CORRECTIONS = [
  [755, 758, (types, play) => {
    const to = field(play.packet_sculk_vibration_signal, 'destination').type[1]
    to.fields = { 'minecraft:block': to.fields.block, 'minecraft:entity': to.fields.entityId }
  }],
  [759, 759, types => { Object.assign(types.entityMetadataItem[1].fields, { 19: 'varint', 20: 'varint', 22: 'varint' }) }],
  [759, 760, types => { types.entityMetadataItem[1].fields[21] = ['option', GLOBAL_POS] }],
  [761, 761, types => { types.entityMetadataItem[1].fields[22] = ['option', GLOBAL_POS] }],
  [762, 765, types => { types.entityMetadataItem[1].fields.optional_global_pos = ['option', GLOBAL_POS] }],
  [765, 765, types => { types.Particle = ['container', [{ name: 'type', type: 'varint' }, { name: 'data', type: ['particleData', { compareTo: 'type' }] }]] }],
  [766, 772, types => { field(types.entityMetadataEntry, 'value').type[1].fields.optional_global_pos = ['option', GLOBAL_POS] }],
  [759, 764, types => {
    const vibration = Object.values(types.particleData[1].fields).find(f => field(f, 'entityEyeHeight'))
    field(vibration, 'entityEyeHeight').type[1].fields['minecraft:entity'] = 'f32'
    field(vibration, 'destination').type[1] = { compareTo: 'positionType', fields: { 'minecraft:block': 'position' }, default: 'void' }
  }],
  [766, 766, types => {
    const values = field(types.entityMetadataEntry, 'value').type[1].fields
    for (const name of ['wolf_variant', 'painting_variant']) values[name] = 'varint'
    leaveOut(parts(types).food, 'usingConvertsTo')
  }],
  [766, 767, types => {
    field(field(parts(types).food, 'effects').type[1].type, 'effect').type = 'ItemPotionEffect'
    field(types.InstrumentData, 'useDuration').type = 'varint'
    leaveOut(types.InstrumentData, 'description')
    field(field(types.ArmorTrimMaterial, 'overrideArmorAssets').type[1].type, 'key').type = 'varint'
  }],
  [766, 768, types => { const f = types.ArmorTrimMaterial[1]; f.splice(f.findIndex(f => f.name === 'ingredientId') + 1, 0, { name: 'itemModelIndex', type: 'f32' }) }],
  [766, 769, types => { for (const f of field(types.ItemBlockProperty, 'value').type[1].fields.false[1]) f.type = ['option', 'string'] }],
  [767, 767, types => {
    field(parts(types).food, 'usingConvertsTo').type = ['option', 'Slot']
    for (const name of ['title', 'author']) leaveOut(types.EntityMetadataPaintingVariant, name)
  }],
  [767, 779, types => { for (const name of ['width', 'height']) field(types.EntityMetadataPaintingVariant, name).type = 'varint' }],
  [768, 779, (types, play) => {
    const step = field(play.packet_move_minecart, 'steps').type[1].type
    for (const f of step[1]) if (f.type === 'vec3f') f.type = 'vec3f64'
    for (const name of ['yaw', 'pitch']) field(step, name).type = 'i8'
  }],
  // The bot stopped sending anything at the first checksum above 127.
  [774, 774, (types, play, says) => { field(says.packet_chat_command_signed, 'checksum').type = 'u8' }],
  [773, 779, types => { field(parts(types).bees, 'bees').type[1].type[1].unshift({ name: 'entityType', type: 'varint' }) }],
  [775, 779, types => { for (const name of ['damage_resistant', 'provides_banner_patterns']) parts(types)[name] = 'IDSet' }],
  [775, 779, types => { field(parts(types).blocks_attacks, 'bypassedBy').type = ['option', 'IDSet'] }],
  [775, 779, types => { for (const name of ['chicken/variant', 'chicken/sound_variant', 'zombie_nautilus/variant']) parts(types)[name] = 'varint' }],
  [775, 775, types => { parts(types).damage_type = 'varint' }],
  [775, 775, types => { for (const [name, of] of [['provides_trim_material', 'material'], ['jukebox_playable', 'song']]) parts(types)[name] = field(parts(types)[name], of).type[1].fields.true }],
  [777, 779, types => { types.ItemConsumeEffect[1].find(f => f.anon).type[1].fields.teleport_randomly[1].push({ name: 'directionalParticles', type: 'bool' }) }]
]

function correct (protocol, json) {
  for (const [first, last, mend] of CORRECTIONS) if (protocol >= first && protocol <= last) mend(json.types, json.play.toClient.types, json.play.toServer.types)
}
// The bots read minecraft-data's own objects.
for (const version of ['1.17.1', '1.18.1', '1.18.2', '1.19', '1.19.2', '1.19.3', '1.19.4', '1.20.1', '1.20.2', '1.20.4', '1.20.6', '1.21.1', '1.21.3', '1.21.4', '1.21.5', '1.21.6', '1.21.8', '1.21.9', '1.21.11', '26.1']) {
  const data = minecraftData(version)
  if (data?.protocol && !data.protocol.corrected) {
    correct(data.version.version, data.protocol)
    Object.defineProperty(data.protocol, 'corrected', { value: true })
  }
}

/** protocol -> game versions that speak it, oldest first. The last one is the newest. */
export const RELEASES = new Map([
  [47, ['1.8', '1.8.1', '1.8.2', '1.8.3', '1.8.4', '1.8.5', '1.8.6', '1.8.7', '1.8.8', '1.8.9']],
  [107, ['1.9']],
  [108, ['1.9.1']],
  [109, ['1.9.2']],
  [110, ['1.9.3', '1.9.4']],
  [210, ['1.10', '1.10.1', '1.10.2']],
  [315, ['1.11']],
  [316, ['1.11.1', '1.11.2']],
  [335, ['1.12']],
  [338, ['1.12.1']],
  [340, ['1.12.2']],
  [393, ['1.13']],
  [401, ['1.13.1']],
  [404, ['1.13.2']],
  [477, ['1.14']],
  [480, ['1.14.1']],
  [485, ['1.14.2']],
  [490, ['1.14.3']],
  [498, ['1.14.4']],
  [573, ['1.15']],
  [575, ['1.15.1']],
  [578, ['1.15.2']],
  [735, ['1.16']],
  [736, ['1.16.1']],
  [751, ['1.16.2']],
  [753, ['1.16.3']],
  [754, ['1.16.4', '1.16.5']],
  [755, ['1.17']],
  [756, ['1.17.1']],
  [757, ['1.18', '1.18.1']],
  [758, ['1.18.2']],
  [759, ['1.19']],
  [760, ['1.19.1', '1.19.2']],
  [761, ['1.19.3']],
  [762, ['1.19.4']],
  [763, ['1.20', '1.20.1']],
  [764, ['1.20.2']],
  [765, ['1.20.3', '1.20.4']],
  [766, ['1.20.5', '1.20.6']],
  [767, ['1.21', '1.21.1']],
  [768, ['1.21.2', '1.21.3']],
  [769, ['1.21.4']],
  [770, ['1.21.5']],
  [771, ['1.21.6']],
  [772, ['1.21.7', '1.21.8']],
  [773, ['1.21.9', '1.21.10']],
  [774, ['1.21.11']],
  [775, ['26.1', '26.1.1', '26.1.2']],
  [776, ['26.2']],
  [777, ['26.3']],
  [778, ['26.4']],
  [779, ['26.4.1']]
])

export const PROTOCOLS = [...RELEASES.keys()]

// minecraft-data folders that carry a release protocol under a pre-release's name. The protocol
// number is the same, so the wire format is too.
const MCDATA_ALIASES = new Map([[108, ['1.9.1-pre2']]])

/** The protocol a game version speaks, or null. */
export function protocolOfGameVersion (gameVersion) {
  for (const [p, vs] of RELEASES) if (vs.includes(gameVersion)) return p
  return null
}

/** The newest game version for a protocol, or null. */
export function gameVersionOf (protocol) {
  const vs = RELEASES.get(protocol)
  return vs ? vs[vs.length - 1] : null
}

/** Turns "47", 47, "1.8.9" into a release protocol number. Throws on anything else. */
export function toProtocol (v) {
  if (typeof v === 'number' || /^\d+$/.test(String(v))) {
    const p = Number(v)
    if (!RELEASES.has(p)) throw new Error(`${p} is not a release protocol Refract knows`)
    return p
  }
  const p = protocolOfGameVersion(String(v))
  if (p === null) throw new Error(`unknown game version "${v}"`)
  return p
}

export function supplementRoot () {
  return process.env.REFRACT_SUPPLEMENT_DIR || path.join(repoRoot(), 'data', 'supplement', 'pc')
}

/**
 * Supplement versions on disk: `data/supplement/pc/<dir>/protocol.json`, matched to a protocol by
 * the folder's `version.json` (`{ "version": <protocol> }`, as minecraft-data writes it) or, when
 * that is missing, by the folder's name as a game version.
 */
export function supplementVersions (root = supplementRoot()) {
  const out = []
  if (!fs.existsSync(root)) return out
  for (const dir of fs.readdirSync(root)) {
    const full = path.join(root, dir)
    if (!fs.existsSync(path.join(full, 'protocol.json'))) continue
    let protocol = null
    const vj = path.join(full, 'version.json')
    if (fs.existsSync(vj)) {
      try { protocol = JSON.parse(fs.readFileSync(vj, 'utf8')).version ?? null } catch { protocol = null }
    }
    if (protocol === null) protocol = protocolOfGameVersion(dir)
    let derivedFrom = null
    if (fs.existsSync(vj)) {
      try { derivedFrom = JSON.parse(fs.readFileSync(vj, 'utf8')).derivedFrom ?? null } catch { derivedFrom = null }
    }
    out.push({ dir: full, name: dir, protocol, derivedFrom })
  }
  return out
}

/**
 * minecraft-data of a game version, with its known mistakes put right in the object that minecraft-protocol
 * reads too. 1.21.3 writes the push of an explosion as three doubles (`Vec3.STREAM_CODEC` in its jar), where
 * minecraft-data has floats.
 */
function gameData (gameVersion) {
  const md = minecraftData(gameVersion)
  if (md?.version?.version === 768) {
    const push = md.protocol.play.toClient.types.packet_explosion[1].find(f => f.name === 'playerKnockback')
    push.type = ['option', 'vec3f64']
  }
  return md
}

/**
 * Loads the version data for a protocol or game version:
 * `{ protocol, gameVersion, source, dataName, protocolJson }`. minecraft-data is used when it has
 * the version, and `data/supplement/pc` otherwise. `prefer: 'supplement'` reverses that.
 * Throws if neither has it.
 */
export function loadVersion (v, { prefer = 'minecraft-data' } = {}) {
  const protocol = toProtocol(v)
  const gameVersion = gameVersionOf(protocol)
  const fromMcData = () => {
    for (const gv of [...RELEASES.get(protocol)].reverse().concat(MCDATA_ALIASES.get(protocol) ?? [])) {
      let md = null
      try { md = gameData(gv) } catch { md = null }
      if (md && md.protocol && md.version && md.version.version === protocol) {
        // A copy: minecraft-protocol, in the same process, may change minecraft-data's object.
        return { protocol, gameVersion, source: 'minecraft-data', dataName: md.version.minecraftVersion, protocolJson: structuredClone(md.protocol) }
      }
    }
    return null
  }
  const fromSupplement = () => {
    const hit = supplementVersions().find(s => s.protocol === protocol)
    if (!hit) return null
    const protocolJson = JSON.parse(fs.readFileSync(path.join(hit.dir, 'protocol.json'), 'utf8'))
    correct(protocol, protocolJson)
    return { protocol, gameVersion, source: 'supplement', dataName: hit.name, dataDir: hit.dir, protocolJson }
  }
  const order = prefer === 'supplement' ? [fromSupplement, fromMcData] : [fromMcData, fromSupplement]
  for (const f of order) {
    const r = f()
    if (r) return r
  }
  throw new Error(`no version data for protocol ${protocol} (${gameVersion}): minecraft-data lacks it and ${supplementRoot()} has no folder for it`)
}

/**
 * The game version of minecraft-protocol's client to use for `protocol`, and the protocol number
 * it has to announce. minecraft-protocol has no client for a version minecraft-data lacks
 * (1.14.2); its supplement folder says which version it is a copy of (`derivedFrom`), and that
 * version's client, announcing the real protocol, speaks the same packets. `derived` is true then.
 */
export function clientLibrary (protocol) {
  const gameVersion = gameVersionOf(protocol)
  let md = null
  try { md = gameData(gameVersion) } catch { md = null }
  if (md && md.protocol && md.version?.version === protocol) return { version: gameVersion, announce: protocol, derived: false }
  for (const version of MCDATA_ALIASES.get(protocol) ?? []) {
    if (minecraftData(version)?.version?.version === protocol) return { version, announce: protocol, derived: false }
  }
  const hit = supplementVersions().find(s => s.protocol === protocol && s.derivedFrom)
  if (hit) return { version: hit.derivedFrom, announce: protocol, derived: true }
  return { version: gameVersion, announce: protocol, derived: false }
}

/** Which release protocols have data, and where from. */
export function coverage () {
  return PROTOCOLS.map(p => {
    try {
      const v = loadVersion(p)
      return { protocol: p, gameVersion: v.gameVersion, source: v.source, dataName: v.dataName }
    } catch {
      return { protocol: p, gameVersion: gameVersionOf(p), source: null, dataName: null }
    }
  })
}
