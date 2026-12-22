// What every block of the server is to every client: one row per block and version where what the client believes
// differs from what the server does, sorted into classes.
//
//   node tools/blocks/table.mjs <xlate> <facts folder>... [--json file] [--only class] [--clients 47,340]
//
// The facts come from the games themselves: tools/textures/facts for 1.14.4 and newer, old-facts.mjs for older.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { splitFrames } from '../../tests/harness/lib/framing.js'
import { parsePacket } from '../../tests/harness/lib/protocol.js'
import { capturedTags, tagGroups } from '../../tests/harness/lib/required-tags.js'
import { everyState, standIns } from '../../tests/harness/lib/stand-ins.js'
import { translate } from '../../tests/harness/lib/sweep.js'
import { loadVersion } from '../../tests/harness/lib/versions.js'

/** One client for each set of blocks: its protocol, and the version whose facts it has. */
export const CLIENTS = [
  [47, '1.8.9'], [110, '1.9.4'], [210, '1.10.2'], [316, '1.11.2'], [340, '1.12.2'], [404, '1.13.2'], [498, '1.14.4'], [578, '1.15.2'],
  [736, '1.16.1'], [754, '1.16.5'], [756, '1.17.1'], [758, '1.18.2'], [760, '1.19.2'], [761, '1.19.3'], [762, '1.19.4'], [763, '1.20.1'],
  [764, '1.20.2'], [765, '1.20.4'], [766, '1.20.6'], [767, '1.21.1'], [768, '1.21.3'], [769, '1.21.4'], [770, '1.21.5'], [771, '1.21.6'],
  [772, '1.21.8'], [773, '1.21.10'], [774, '1.21.11'], [775, '26.1.2'], [776, '26.2'], [777, '26.3']
]
export const TOOLS = ['pickaxe', 'axe', 'shovel', 'hoe']

/**
 * Facts by state: `{ block, hit, aim, hardness, needsTool, dug, use }`, boxes in sixteenths. Stairs pass a click on to
 * the block they are made of, which does nothing with it.
 */
export function readFacts (file) {
  const { blocks, shapes } = JSON.parse(fs.readFileSync(file, 'utf8'))
  const states = new Map()
  for (const [name, b] of Object.entries(blocks)) {
    const old = !Array.isArray(b.states)
    const about = { name, needsTool: b.tool, dug: b.dug?.split(' ') ?? [], use: /_stairs$/.test(name) ? false : old ? b.use : !!(b.does.use || b.does.useWithoutItem || b.does.useItemOn), attack: old ? b.attack : !!b.does.attack }
    const put = (id, hit, aim, hardness, replaced) => states.set(id, { block: about, hit: shapes[hit], aim: shapes[aim], hardness, replaced: !!replaced })
    // Up to 1.12.2 stairs name one whole block as what is aimed at, and then look at the boxes of the
    // steps after all (`BlockStairs.collisionRayTrace`).
    if (old) for (const [id, s] of Object.entries(b.states)) put(Number(id), s[0], /_stairs$/.test(name) ? s[0] : s[1], s[2], s[3])
    else {
      let id = b.first
      for (const [count, s] of b.states) for (let n = 0; n < count; n++) put(id++, s[0], s[1], s[5], s[7])
    }
  }
  return states
}

/** The parts of the boxes `a` that lie in none of `b`. */
export function outside (a, b) {
  const cuts = k => [...new Set([...a, ...b].flatMap(x => [x[k], x[k + 3]]))].sort((x, y) => x - y)
  const [X, Y, Z] = [0, 1, 2].map(cuts)
  const has = (l, x, y, z) => l.some(c => x > c[0] && x < c[3] && y > c[1] && y < c[4] && z > c[2] && z < c[5])
  const out = []
  for (let i = 0; i + 1 < X.length; i++) {
    for (let j = 0; j + 1 < Y.length; j++) {
      for (let k = 0; k + 1 < Z.length; k++) {
        const m = [(X[i] + X[i + 1]) / 2, (Y[j] + Y[j + 1]) / 2, (Z[k] + Z[k + 1]) / 2]
        if (has(a, ...m) && !has(b, ...m)) out.push([X[i], Y[j], Z[k], X[i + 1], Y[j + 1], Z[k + 1]])
      }
    }
  }
  return out
}

const top = boxes => boxes.length ? Math.max(...boxes.map(b => b[4])) : 0

/** Ticks to dig with a diamond tool of kind `tool`, or by hand, as `getDestroyProgress` counts them. */
export function ticks ({ hardness, block }, tool) {
  if (hardness < 0) return Infinity
  if (hardness === 0) return 0
  const right = block.dug.includes(tool)
  const progress = (right ? 8 : 1) / hardness / (right || !block.needsTool ? 30 : 100)
  return progress >= 1 ? 0 : Math.ceil(1 / progress)
}

/** The classes a state falls in for a client that has `theirs` where the server has `ours`. */
export function compare (ours, theirs) {
  if (!theirs) return ['unknown state']
  const out = []
  const missing = outside(ours.hit, theirs.hit)
  const extra = outside(theirs.hit, ours.hit)
  if (missing.length) out.push(!theirs.hit.length ? 'not solid for the client' : top(theirs.hit) < top(ours.hit) ? 'lower for the client' : 'narrower for the client')
  if (extra.length) out.push(!ours.hit.length ? 'solid only for the client' : top(theirs.hit) > top(ours.hit) ? 'higher for the client' : 'wider for the client')
  if (ours.aim.length && !theirs.aim.length) out.push('can\'t be aimed at')
  const best = TOOLS.find(t => ours.block.dug.includes(t))
  for (const [how, tool] of [['with its tool', best], ['by hand', undefined]]) {
    if (how === 'with its tool' && !best) continue
    const [s, c] = [ticks(ours, tool), ticks(theirs, tool)]
    if (s === c) continue
    if (c === Infinity) out.push(`never breaks ${how}`)
    else if (c === 0) out.push(`one click ${how}`)
    else if (c < s * 0.7) out.push(`too early ${how}`)
    else if (c > s * 1.5 && c - s > 5) out.push(`too slow ${how}`)
  }
  if (ours.block.use && !theirs.block.use) out.push('a click does something the client doesn\'t expect')
  if (!ours.block.use && theirs.block.use) out.push('the client expects a click to do something')
  return out
}

// Numbers before 1.13 leave out what the client works out from the blocks around, so a lone block tells nothing.
export const DERIVED = ({ block, props }) => /_door$/.test(block.name) || Object.entries(props).some(([k, v]) =>
  (/^(north|south|east|west|up)$/.test(k) && !/^(false|none)$/.test(v)) || (k === 'shape' && v !== 'straight') ||
  (k === 'waterlogged' && v === 'true') || (k === 'type' && /^(left|right)$/.test(v)))

/** The blocks each tool digs, by ID, from a tags packet: from 1.17 on the server says so. */
export function digs (protocol, packet) {
  const groups = tagGroups(parsePacket(loadVersion(protocol), 'play', 'toClient', packet).data).get('minecraft:block')
  return new Map(TOOLS.map(t => [t, new Set(groups.get('minecraft:mineable/' + t) ?? [])]))
}

export function table (xlate, folders, protocols) {
  const file = v => folders.map(f => path.join(f, v + '.json')).find(f => fs.existsSync(f))
  const server = readFacts(file('26.4.1'))
  const all = everyState()
  const tags = capturedTags()
  const own = digs(779, splitFrames(tags)[0].payload)
  for (const { block, id } of all.source) server.get(id).block.dug = TOOLS.filter(t => own.get(t).has(block.id))
  const rows = []
  for (const [protocol, version] of CLIENTS) {
    if (protocols && !protocols.includes(protocol)) continue
    if (!file(version)) {
      console.error(`${version}: no facts`)
      continue
    }
    const theirs = readFacts(file(version))
    const shown = standIns(xlate, protocol, all)
    if (protocol >= 755) {
      const told = digs(protocol, splitFrames(translate(xlate, protocol, tags))[0].payload)
      for (const { state, shownBlock } of shown) if (theirs.has(state)) theirs.get(state).block.dug = TOOLS.filter(t => told.get(t).has(shownBlock?.id))
    }
    const found = new Map()
    for (const s of shown) {
      if (protocol < 393 && DERIVED(s)) continue
      const c = theirs.get(s.state)
      for (const kind of compare(server.get(s.id), c)) {
        const as = c?.block.name ?? `${s.state >> 4}:${s.state & 15}`
        const key = [kind, s.block.name, as].join('|')
        const row = found.get(key) ?? found.set(key, { protocol, version, kind, block: s.block.name, as, states: 0, example: { props: s.props, server: server.get(s.id), client: c } }).get(key)
        row.states++
      }
    }
    rows.push(...found.values())
  }
  return rows
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values, positionals: [xlate, ...folders] } = parseArgs({ allowPositionals: true, options: { json: { type: 'string' }, only: { type: 'string' }, clients: { type: 'string' } } })
  const rows = table(xlate, folders, values.clients?.split(',').map(Number))
  if (values.json) fs.writeFileSync(values.json, JSON.stringify(rows))
  const kinds = [...new Set(rows.map(r => r.kind))].sort()
  const versions = CLIENTS.filter(([p]) => rows.some(r => r.protocol === p))
  console.log(['class', ...versions.map(([, v]) => v)].join('\t'))
  for (const kind of kinds) console.log([kind, ...versions.map(([p]) => new Set(rows.filter(r => r.kind === kind && r.protocol === p).map(r => r.block)).size)].join('\t'))
  if (values.only) for (const r of rows.filter(r => r.kind === values.only)) console.log(r.version, r.block, r.block === r.as ? 'itself' : `-> ${r.as}`, `${r.states} states`)
}
