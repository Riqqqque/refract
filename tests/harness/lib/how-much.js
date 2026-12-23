// How much of the newest version each older one has as itself, and uses in the same way.
//
// Nothing here is typed by hand: every number is counted from a table Refract itself uses, or read from the "by version"
// table of a page that is generated from one. So a change to those moves it, and `ci` asks for a new COMPATIBILITY.md.
import fs from 'node:fs'
import path from 'node:path'
import { repoRoot } from './paths.js'
import { RELEASES, PROTOCOLS } from './versions.js'
import { blocks, items, states } from '../../../tools/textures/data.js'
import { above, below } from '../../../tools/textures/mappings.js'
import { FLAT, toldOf } from '../../../tools/textures/old.js'

const read = name => fs.readFileSync(path.join(repoRoot(), name), 'utf8')
const releases = [...RELEASES.values()].flat()
/** The protocols whose own numbers nothing is translated to: those players see what the server has. */
const OWN = id => id >= 778
/** On 1.8 each player turns the pack on by themselves, so what it shows isn't counted there. */
const PACK = id => id > 47 && !OWN(id)

/** The protocols of `1.9 to 1.9.4`, `1.9–1.9.4` or `1.11`. */
export function protocolsOf (range) {
  const [first, last = first] = range.split(/ to |–/).map(v => releases.indexOf(v))
  if (first < 0 || last < first) throw new Error(`No such versions: ${range}`)
  return PROTOCOLS.filter(id => RELEASES.get(id).some(v => releases.indexOf(v) >= first && releases.indexOf(v) <= last))
}

/** The rows of the first table of a page that has these columns, each as a map from the column's name. */
export function rowsOf (page, columns) {
  const cells = line => line.replace(/^\|\s*|\s*\|\s*$/g, '').split(/\s*\|\s*/)
  const lines = page.replaceAll('\r', '').split('\n')
  const at = lines.findIndex(l => l.startsWith('|') && columns.every(c => cells(l).includes(c)))
  if (at < 0) throw new Error(`No table with ${columns.join(', ')}`)
  const names = cells(lines[at])
  const end = lines.findIndex((l, i) => i > at && !l.startsWith('|'))
  return lines.slice(at + 2, end < 0 ? undefined : end).map(l => Object.fromEntries(cells(l).map((c, i) => [names[i], c])))
}

/** What the "by version" table of a page says of each protocol: `column` as a number. */
function byVersion (name, version, column) {
  const out = new Map()
  for (const row of rowsOf(read(name), [version, column])) {
    const count = Number(row[column])
    if (!Number.isInteger(count)) throw new Error(`${name}: ${row[column]} is no number`)
    for (const id of protocolsOf(row[version])) {
      if (out.has(id)) throw new Error(`${name} has protocol ${id} twice`)
      out.set(id, count)
    }
  }
  return out
}

const total = (name, pattern) => {
  const found = read(name).match(pattern)
  if (!found) throw new Error(`${name} no longer says how many there are`)
  return Number(found[1].replaceAll(',', ''))
}

/** The blocks of the newest version that have no state of their own on `protocol`. */
function blocksMissing (protocol) {
  const [down, up] = [below(protocol), above(protocol)]
  return [...blocks.values()].filter(b => ![...states(b)].some(([id]) => up[down[id]] === id))
}

/** How many of the windows WINDOWS.md names the client opens as another one, and of how many. */
function windows () {
  const page = read('docs/WINDOWS.md')
  const all = page.match(/^Every kind of window: (.+)\.$/m)?.[1].split(', ')
  if (!all) throw new Error('docs/WINDOWS.md no longer names every kind of window')
  const other = new Map(PROTOCOLS.map(id => [id, 0]))
  for (const { Window: names, Clients: clients } of rowsOf(page, ['Window', 'Clients', 'Opens as'])) {
    const before = clients.match(/^before ([\d.]+)$/)?.[1]
    if (!releases.includes(before)) throw new Error(`docs/WINDOWS.md: before which version is "${clients}"?`)
    for (const name of names.toLowerCase().split(', ')) {
      if (!all.includes(name)) throw new Error(`docs/WINDOWS.md doesn't name the ${name} among the windows`)
      for (const id of PROTOCOLS) if (releases.indexOf(RELEASES.get(id).at(-1)) < releases.indexOf(before)) other.set(id, other.get(id) + 1)
    }
  }
  return { of: all.length, other }
}

/** The releases on which bots played every check of windows. */
function windowsPlayed () {
  const rows = rowsOf(read('docs/WINDOWS.md'), ['Time there and back', 'Versions that pass all of them'])
  return new Set(rows.flatMap(row => row['Versions that pass all of them'].replace(/^all \d+, from /, '').split(/, | and /).flatMap(range =>
    range.includes(' to ') ? protocolsOf(range).flatMap(id => RELEASES.get(id)) : releases.filter(v => v === range))))
}

/**
 * For each protocol what of the newest version it has: `blocks`, `items`, `mobs` and `sounds` as themselves for a player who said yes to
 * the pack, and in `use` what works the same way. `acts` has the blocks that act otherwise (`everyBlock`). Each is `{ count, of }`, or null where nothing counts it.
 */
export function howMuch (acts) {
  const packs = JSON.parse(read('tools/textures/made.json')).packs
  const lacksItems = byVersion('docs/ITEMS.md', 'Version', 'Not in that game')
  const usedAlike = byVersion('docs/ITEMS.md', 'Version', 'Used alike')
  const itself = byVersion('docs/ENTITIES.md', 'Client', 'Itself')
  const [recordings, brought] = ['The same recordings', 'From the pack'].map(head => byVersion('docs/SOUNDS.md', 'Client', head))
  for (const [id, n] of brought) recordings.set(id, recordings.get(id) + n)
  const sums = { mobs: total('docs/ENTITIES.md', /each of the ([\d,]+) entity types/), sounds: total('docs/SOUNDS.md', /Each of the ([\d,]+) sounds/), items: total('docs/ITEMS.md', /Each of the ([\d,]+) items/) }
  const kinds = items.size - 1 // but for air
  if (sums.items !== kinds) throw new Error(`docs/ITEMS.md counts ${sums.items} items, and there are ${kinds}`)
  const { of, other } = windows()
  const played = windowsPlayed()
  const out = new Map()
  for (const id of PROTOCOLS) {
    const own = OWN(id)
    const pack = PACK(id) ? packs.find(p => p.protocols.includes(id)) : undefined
    if (PACK(id) && !pack) throw new Error(`No pack for protocol ${id}`)
    const counted = (table, all) => own ? { count: all, of: all } : table.has(id) ? { count: table.get(id), of: all } : null
    const lent = pack?.blocks
    const missing = own ? [] : blocksMissing(id)
    const lacks = missing.length
    // Such as a banner, which has its color without the pack too.
    const right = lent ? lent.shown + lent.coats + (lent.left.same ?? 0) : id < FLAT ? missing.filter(b => toldOf(b.name, id)).length : 0
    if (lent && lent.missing !== lacks) throw new Error(`Protocol ${id} lacks ${lacks} blocks, and ${lent.missing} by the pack`)
    const lacked = own ? 0 : lacksItems.get(id)
    const row = {
      blocks: { count: blocks.size - lacks + right, of: blocks.size },
      items: { count: kinds - lacked + (pack?.items ?? 0), of: kinds },
      mobs: counted(itself, sums.mobs),
      sounds: counted(recordings, sums.sounds),
      use: {
        blocks: { count: blocks.size - (own ? 0 : acts.get(id).size), of: blocks.size },
        items: counted(usedAlike, kinds),
        windows: { count: of - (own ? 0 : other.get(id)), of, played: RELEASES.get(id).find(v => played.has(v)) }
      }
    }
    for (const n of [row.blocks, row.items, row.mobs, row.sounds, ...Object.values(row.use)]) {
      if (n && !(n.count >= 0 && n.count <= n.of)) throw new Error(`Protocol ${id} has ${n.count} of ${n.of}`)
    }
    out.set(id, row)
  }
  return out
}

/** A share in whole percent, rounded down: 100 only when all are there. */
export const percent = ({ count, of }) => Math.floor(100 * count / of)
/** The lowest of several, so that a row for many versions promises nothing one of them lacks. */
export const lowest = list => list.includes(null) ? null : list.reduce((a, b) => b.count / b.of < a.count / a.of ? b : a)

/** What each colour stands for: from this many percent on. */
export const COLOURS = [['green', 90, '🟩'], ['yellow', 75, '🟨'], ['orange', 50, '🟧'], ['red', 0, '🟥']]
export const colourOf = share => COLOURS.find(([, from]) => percent(share) >= from)
