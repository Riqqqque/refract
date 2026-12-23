// The *carriers* of a version: block states its client has twice. Two states that look and act the
// same are one too many, so the engine sends real blocks as one of them, and the other is free to
// show a block the client lacks.
//
// Which properties of a block change nothing a player notices is known from the games' code, class by
// class, and is said here with what the client still does with them. The program then checks each pair
// of states against the client's own files and facts: a pair that is drawn, felt, aimed at or dug in
// two ways is no carrier, whatever this list says. docs/dev/LEGACY_TEXTURES.md tells how the code was
// read and what each entry gives.
import { states } from './data.js'
import { drawings } from './states.js'

/**
 * By the name of the block's class: the properties that change nothing (`free`), and
 * `kept`: a state that isn't free with those either.
 * `clicks`: the client takes a click for its own (it opens, it is tuned), so it sends the click but
 *   does nothing more by itself: what the player holds in the other hand isn't used.
 * `turns`: up to 1.18.2 the client itself changes such a state when a block next to it changes, and
 *   keeps the change. The engine has the neighbors sent again (`turns` of engine/textures/looks.calx).
 * `grows`: the states look alike but are aimed at a pixel or two higher or lower.
 * `only`: carries nothing but blocks of the same class, because the client does something with it that only
 *   fits those: a door opens.
 */
export const FREE = {
  // The note stays, for the color of the note that comes out.
  NoteBlock: { free: ['instrument', 'powered'], clicks: true, turns: true },
  BeehiveBlock: { free: ['honey_level'], kept: p => p.honey_level === '5' },
  TargetBlock: { free: ['power'] },
  DispenserBlock: { free: ['triggered'], clicks: true },
  DropperBlock: { free: ['triggered'], clicks: true },
  CrafterBlock: { free: ['triggered', 'crafting'], clicks: true },
  LeavesBlock: { free: ['distance', 'persistent'] },
  CherryLeavesBlock: { free: ['distance', 'persistent'] },
  MangroveLeavesBlock: { free: ['distance', 'persistent'] },
  TintedParticleLeavesBlock: { free: ['distance', 'persistent'] },
  UntintedParticleLeavesBlock: { free: ['distance', 'persistent'] },
  ChorusFlowerBlock: { free: ['age'] },
  HugeMushroomBlock: { free: [] },
  // What is on a tripwire, and what it is tied to, shows in no way or in one several others share.
  TripWireBlock: { free: ['powered', 'disarmed', 'attached', 'north', 'east', 'south', 'west'], turns: true },
  WeightedPressurePlateBlock: { free: ['power'] },
  SugarCaneBlock: { free: ['age'] },
  // What is sown takes a day or two to grow, and looks different only now and then.
  CarrotBlock: { free: ['age'], turns: true, grows: true },
  PotatoBlock: { free: ['age'], turns: true, grows: true },
  NetherWartBlock: { free: ['age'], turns: true, grows: true },
  SaplingBlock: { free: ['stage'], turns: true },
  MangrovePropaguleBlock: { free: ['stage', 'age'], turns: true },
  WeepingVines: { free: ['age'], turns: true },
  WeepingVinesBlock: { free: ['age'], turns: true },
  TwistingVines: { free: ['age'], turns: true },
  TwistingVinesBlock: { free: ['age'], turns: true },
  CaveVinesBlock: { free: ['age'], turns: true },
  KelpBlock: { free: ['age'], turns: true },
  CactusBlock: { free: ['age'] },
  // Fire of another color only: it crackles and smokes, gives light and burns. One that climbs a wall keeps its sides.
  FireBlock: { free: ['age'], kept: p => Object.values(p).includes('true'), turns: true, only: true },
  FarmBlock: { free: ['moisture'], kept: p => p.moisture === '7' },
  FarmlandBlock: { free: ['moisture'], kept: p => p.moisture === '7' },
  DaylightDetectorBlock: { free: ['power'], clicks: true },
  SculkSensorBlock: { free: ['power', 'sculk_sensor_phase'], kept: p => p.sculk_sensor_phase === 'active' },
  CalibratedSculkSensorBlock: { free: ['power', 'sculk_sensor_phase'], kept: p => p.sculk_sensor_phase === 'active' },
  HopperBlock: { free: ['enabled'], clicks: true },
  LecternBlock: { free: ['powered'], clicks: true },
  DoorBlock: { free: ['powered'], only: true },
  WeatheringCopperDoorBlock: { free: ['powered'], only: true },
  TrapDoorBlock: { free: ['powered'], only: true },
  WeatheringCopperTrapDoorBlock: { free: ['powered'], only: true },
  // Whether it stands in a wall the client works out by itself, and right.
  FenceGateBlock: { free: ['powered'], only: true },
  TntBlock: { free: ['unstable'] },
  CreakingHeartBlock: { free: ['natural'] }
}

/** The properties a block of `type` may be drawn wrong by, or null if its states need not go one to one. */
export const idle = type => FREE[type]?.only ? FREE[type].free : null

// Blocks that are another block to the player in everything, by how their names begin: wax and what
// is inside show nowhere. `petrified` is the oak slab from before 1.3, which sounds like stone. Only a command gives
// one, so nobody misses that sound.
const DOUBLES = /^(waxed|infested|petrified)_/

// Two states may be told apart by how long they take to dig, but no more than nobody notices. The
// server finishes a dig from 0.7 of the time on.
const alike = (a, b) => a === b || (a > 0 && b > 0 && a / b >= 0.75 && a / b <= 1.34)

const felt = is => JSON.stringify([is.collision, is.outline, is.light, is.dims, is.solid, is.moved])
export const wetness = (block, props) => props.waterlogged === 'true' || /^(kelp|kelp_plant|seagrass|tall_seagrass|bubble_column)$/.test(block.name)

/**
 * Every spare state of a client: { id, to, block, props, all, is, facts, wet, by, ... }, where `to` is
 * the state real blocks are sent as instead and `all` are the properties of all of the block's states. `list` are the version's blocks as minecraft-data has them.
 * Also `states`, what each state ID of the version is.
 */
export function carriers (jar, facts, list) {
  const drawn = drawings(jar)
  const all = []
  for (const block of list) {
    const own = facts.get(block.name)
    if (!own) throw new Error(`no facts about ${block.name}`)
    if (own.first !== block.minStateId) throw new Error(`${block.name} starts at ${own.first}, not ${block.minStateId}`)
    const every = [...states(block)]
    const list = every.map(([, props]) => props)
    for (const [id, props] of every) all[id] = { id, block: block.name, props, all: list, is: own.at(id - own.first), facts: own, wet: wetness(block, props) }
  }
  const out = new Map()
  const spare = (state, to, by, how) => { if (!out.has(state.id)) out.set(state.id, { ...state, to: to.id, by, ...how }) }
  for (const block of list) {
    const own = facts.get(block.name)
    const rule = FREE[own.class]
    if (!rule) continue
    const groups = new Map()
    for (let id = block.minStateId; id <= block.maxStateId; id++) {
      const s = all[id]
      if (rule.kept?.(s.props)) continue
      const rest = Object.entries(s.props).filter(([k]) => !rule.free.includes(k))
      const key = JSON.stringify([drawn(s.block, s.props), rule.grows ? felt({ ...s.is, outline: null }) : s.is.key, rest])
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(s)
    }
    for (const group of groups.values()) {
      const [first, ...others] = group.sort((a, b) => busy(a) - busy(b) || a.id - b.id)
      for (const s of others) spare(s, first, own.class, rule)
    }
  }
  // Blocks that are all of another block.
  for (const block of list) {
    const plain = list.find(b => b.name === block.name.replace(DOUBLES, ''))
    if (!plain || plain === block || !facts.has(plain.name)) continue
    if (plain.maxStateId - plain.minStateId !== block.maxStateId - block.minStateId) continue
    const pairs = Array.from({ length: block.maxStateId - block.minStateId + 1 }, (_, i) => [all[block.minStateId + i], all[plain.minStateId + i]])
    if (!pairs.every(([a, b]) => same(drawn, a, b, block.name.startsWith('petrified')))) continue
    for (const [a, b] of pairs) spare(a, b, block.name.match(DOUBLES)[1], {})
  }
  // Two slabs on each other, and mushroom blocks with no skin on any side: a whole block of one
  // picture, which another block is too.
  const whole = new Map()
  for (const s of all) {
    if (!s || s.facts.class === 'SlabBlock' || FREE[s.facts.class]?.free.length || DOUBLES.test(s.block)) continue
    if (!s.is.solid) continue
    const key = drawn(s.block, s.props)
    if (key && (!whole.has(key) || inside(whole.get(key)) < inside(s))) whole.set(key, s)
  }
  for (const s of all) {
    if (!s) continue
    const slab = s.facts.class === 'SlabBlock' && s.props.type === 'double' && s.props.waterlogged === 'false'
    if (!slab && !(s.facts.class === 'HugeMushroomBlock' && inside(s))) continue
    const twin = whole.get(drawn(s.block, s.props))
    if (twin && twin.id !== s.id && same(drawn, s, twin)) spare(s, twin, slab ? 'two slabs' : 'mushroom inside', {})
  }
  // A waxed door with a signal is sent as one without, and that as one without wax.
  const end = id => out.has(id) ? end(out.get(id).to) : id
  for (const s of out.values()) s.to = end(s.to)
  return { spare: [...out.values()], states: all }
}

// How far a state is from an idle block's: the one of a group nothing happens to is sent for all.
const busy = ({ props }) => Object.values(props).filter(v => v === 'true').length + (Number(props.power) || 0) + (Number(props.age) || 0) + (props.instrument && props.instrument !== 'harp' ? 1 : 0)

const inside = s => s.facts.class === 'HugeMushroomBlock' && Object.values(s.props).every(v => v === 'false') ? (s.block === 'mushroom_stem' ? 2 : 1) : 0

// `silent`: what they sound like doesn't count.
function same (drawn, a, b, silent = false) {
  const look = drawn(a.block, a.props)
  return look !== null && look === drawn(b.block, b.props) && felt(a.is) === felt(b.is) && alike(a.is.hard, b.is.hard) &&
    (silent || a.facts.sound === b.facts.sound) && a.facts.layer === b.facts.layer && !a.facts.tinted === !b.facts.tinted && a.wet === b.wet
}
