// What each block state is to the player in one version, as facts/BlockFacts.java read it from the
// game: what they bump into and aim at, how long it takes to dig, its sound and its light.
import fs from 'node:fs'
import path from 'node:path'

const KEYS = ['collision', 'outline', 'light', 'dims', 'solid', 'hard', 'moved', 'replaced', 'hides']

/**
 * The blocks of `version` by name, each with `at(n)`: what its `n`th state is. `server` is the same of the server's version
 * where its tags tell the client which tools dig a block, from 1.17 on.
 */
export function factsOf (folder, version, jar, server) {
  const { blocks, shapes } = JSON.parse(fs.readFileSync(path.join(folder, `${version}.json`), 'utf8'))
  const tools = toolsOf(jar)
  return new Map(Object.entries(blocks).map(([name, b]) => {
    const kinds = b.states.map(([, values]) => {
      const one = Object.fromEntries(KEYS.map((k, i) => [k, values[i]]))
      return Object.freeze({ ...one, collision: shapes[one.collision], outline: shapes[one.outline], key: values.join() })
    })
    const each = b.states.flatMap(([count], i) => Array(count).fill(kinds[i]))
    return [name, { ...b, name, dug: server?.get(name)?.dug ?? b.dug?.split(' ') ?? tools.get(name) ?? [], count: each.length, at: n => each[n] }]
  }))
}

// The tools that dig a block faster: tags of the game's data from 1.17 on.
function toolsOf (jar) {
  const out = new Map()
  for (const tool of ['pickaxe', 'axe', 'shovel', 'hoe']) {
    for (const block of tagged(jar, `mineable/${tool}`)) out.set(block, [...out.get(block) ?? [], tool])
  }
  return out
}

/** The blocks in the block tag `name`, or none if the version has no such tag. */
export function tagged (jar, name) {
  const at = ['block', 'blocks'].map(f => `data/minecraft/tags/${f}/${name}.json`).find(p => jar.files.has(p))
  if (!at) return []
  return JSON.parse(jar.readPath(at)).values.flatMap(v => {
    const id = (v.id ?? v).replace('minecraft:', '')
    return id.startsWith('#') ? tagged(jar, id.slice(1).replace('minecraft:', '')) : [id]
  })
}

// How much of a block's space the boxes of `a` take that those of `b` leave free, 0 to 1.
function beyond (a, b) {
  const cuts = [0, 1, 2].map(i => [...new Set([...a, ...b].flatMap(box => [box[i], box[i + 3]]))].sort((x, y) => x - y))
  const holds = (boxes, p) => boxes.some(box => [0, 1, 2].every(i => box[i] < p[i] && p[i] < box[i + 3]))
  let sum = 0
  const mid = (list, i) => (list[i] + list[i + 1]) / 2
  for (let x = 0; x + 1 < cuts[0].length; x++) {
    for (let y = 0; y + 1 < cuts[1].length; y++) {
      for (let z = 0; z + 1 < cuts[2].length; z++) {
        const p = [mid(cuts[0], x), mid(cuts[1], y), mid(cuts[2], z)]
        if (holds(a, p) && !holds(b, p)) sum += (cuts[0][x + 1] - cuts[0][x]) * (cuts[1][y + 1] - cuts[1][y]) * (cuts[2][z + 1] - cuts[2][z])
      }
    }
  }
  return sum / 4096
}

const known = new Map()
/** [what of `real` is missing in `shown`, what `shown` has that `real` hasn't], in blocks. */
export function apart (real, shown) {
  if (real === shown) return [0, 0]
  if (!known.has(real)) known.set(real, new Map())
  const those = known.get(real)
  if (!those.has(shown)) those.set(shown, [beyond(real, shown), beyond(shown, real)])
  return those.get(shown)
}

const SPACE = [0, 0, 0, 16, 16, 16]

// Where the line from `eye` along `way` enters a box: [how far along, by which axis], or null if it goes past.
function enters (box, eye, way) {
  let [first, last, by] = [-Infinity, Infinity, 0]
  for (let i = 0; i < 3; i++) {
    if (Math.abs(way[i]) < 1e-9) {
      if (eye[i] < box[i] || eye[i] > box[i + 3]) return null
      continue
    }
    const ends = [(box[i] - eye[i]) / way[i], (box[i + 3] - eye[i]) / way[i]]
    if (Math.min(...ends) > first) [first, by] = [Math.min(...ends), i]
    last = Math.min(last, Math.max(...ends))
  }
  return first <= last && last > 0 ? [first, by] : null
}

// Eyes one and a half and two and a half blocks away on all sides, for a block at the player's feet, at their
// head and up to two above it.
const EYES = [24, 40].flatMap(far => Array.from({ length: 8 }, (_, i) => (i + 0.5) * Math.PI / 4).flatMap(a => [26, 10, -6, -22].map(y => [8 + far * Math.cos(a), y, 8 + far * Math.sin(a)])))
const ACROSS = 9

// The sides something of `boxes` lies against with the most of it, by axis and end: there is a block behind those,
// and nobody looks through it. None for a whole block.
export function held (boxes) {
  const rests = [0, 1, 2].flatMap(i => [0, 1].map(end => boxes.filter(b => b[i + end * 3] === end * 16).reduce((n, b) => {
    const [j, k] = [0, 1, 2].filter(a => a !== i)
    return n + (b[j + 3] - b[j]) * (b[k + 3] - b[k])
  }, 0)))
  const most = Math.max(...rests)
  return rests.every(n => n === most) ? [] : rests.flatMap((n, i) => n && n === most ? [i] : [])
}

const rests = new Map()
/**
 * The outline of a state in the middle of its space. A plant stands a little off, by where in the world it is, and what
 * the pack draws on a carrier stands where that one does: off the middle or not, whatever the real one does.
 */
export function atRest ({ outline, moved }) {
  if (!moved || !outline.length) return outline
  if (!rests.has(outline)) {
    const [x, z] = [0, 2].map(i => 8 - (Math.min(...outline.map(b => b[i])) + Math.max(...outline.map(b => b[i + 3]))) / 2)
    rests.set(outline, outline.map(([a, b, c, d, e, f]) => [a + x, b, c + z, d + x, e, f + z]))
  }
  return rests.get(outline)
}

// Every line a player looks along who aims at `real`, from all sides that are open and mostly at the middle of what they
// see: [eye, way, how often].
function sights (real) {
  const shut = held(real)
  const out = []
  for (const eye of EYES) {
    // The directions to the corners, as how far they are to the right of the block's middle, and up.
    const ahead = Math.atan2(8 - eye[2], 8 - eye[0])
    const corners = real.flatMap(b => [0, 3].flatMap(x => [2, 5].flatMap(z => [1, 4].map(y => {
      const [dx, dy, dz] = [b[x] - eye[0], b[y] - eye[1], b[z] - eye[2]]
      const turn = Math.atan2(dz, dx) - ahead
      return [Math.atan2(Math.sin(turn), Math.cos(turn)), Math.atan2(dy, Math.hypot(dx, dz))]
    }))))
    const [[left, right], [low, high]] = [0, 1].map(i => corners.map(c => c[i])).map(l => [Math.min(...l), Math.max(...l)])
    for (let i = 0; i < ACROSS; i++) {
      for (let j = 0; j < ACROSS; j++) {
        const [u, v] = [(i + 0.5) / ACROSS, (j + 0.5) / ACROSS]
        const [turn, up] = [ahead + left + u * (right - left), low + v * (high - low)]
        const way = [Math.cos(turn) * Math.cos(up), Math.sin(up), Math.sin(turn) * Math.cos(up)]
        if (!real.some(b => enters(b, eye, way))) continue
        // What reaches out of its space, such as a fence, may be hit out there.
        const by = enters(SPACE, eye, way)?.[1]
        if (shut.includes(by * 2 + (way[by] < 0 ? 1 : 0))) continue
        out.push([eye, way, Math.exp(-8 * ((u - 0.5) ** 2 + (v - 0.5) ** 2))])
      }
    }
  }
  return out
}

const seen = new Map()
/** How often a player who aims at `real` misses `shown`, 0 to 1, and so hits what is behind it. Both are outlines. */
export function missed (real, shown) {
  if (real === shown || !real.length) return 0
  if (!seen.has(real)) seen.set(real, { lines: sights(real), past: new Map() })
  const { lines, past } = seen.get(real)
  if (!past.has(shown)) {
    const all = lines.reduce((n, l) => n + l[2], 0)
    past.set(shown, all && lines.filter(([eye, way]) => !shown.some(b => enters(b, eye, way))).reduce((n, l) => n + l[2], 0) / all)
  }
  return past.get(shown)
}

const straight = new Map()
const size = b => (b[3] - b[0] || 1) * (b[4] - b[1] || 1) * (b[5] - b[2] || 1)
/** The middle of the largest of some boxes, which is where a player points who clicks a block of that shape. */
export const middleOf = boxes => {
  const box = boxes.reduce((a, b) => size(b) > size(a) ? b : a)
  return [0, 1, 2].map(i => (box[i] + box[i + 3]) / 2)
}

/** The same for one who points right at the middle of `real`, as most do, from all the sides that are open. */
export function besideMiddle (real, shown) {
  if (real === shown || !real.length) return 0
  if (!straight.has(real)) {
    const shut = held(real)
    const middle = middleOf(real)
    straight.set(real, EYES.map(eye => [eye, middle.map((n, i) => n - eye[i])]).filter(([eye, way]) => {
      const by = enters(SPACE, eye, way)?.[1]
      return by === undefined || !shut.includes(by * 2 + (way[by] < 0 ? 1 : 0))
    }))
  }
  const lines = straight.get(real)
  return lines.length && lines.filter(([eye, way]) => !shown.some(b => enters(b, eye, way))).length / lines.length
}
