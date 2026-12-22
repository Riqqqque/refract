// docs/ITEMS.md, out of what the item sweep found.
import { lackedWorn } from '../../../tools/textures/version.js'
import { items as newest } from '../../../tools/textures/data.js'
import { restsFor, staysFor } from '../../../tools/textures/items.js'
import { gameVersionOf, PROTOCOLS, RELEASES, toProtocol } from './versions.js'

const COLORS = 'light_blue|light_gray|white|orange|magenta|yellow|lime|pink|gray|cyan|purple|blue|brown|green|red|black'
const COLOR = new RegExp(`^(${COLORS})_`)
const COPPER = /^(waxed_)?((exposed|weathered|oxidized)_)?(?=(cut_|chiseled_)?copper|lightning_rod)/
const family = name => name.replace(COLOR, '*_').replace(COPPER, '')
/** Names in one line, colours and stages of copper together when there are many. */
export const grouped = names => {
  const groups = new Map()
  for (const name of names) {
    const key = family(name)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(name)
  }
  return [...groups].flatMap(([key, own]) => own.length > 3 ? [`\`${key}\` (${own.length})`] : own.map(n => `\`${n}\``)).join(', ')
}
const oldest = p => RELEASES.get(p)[0]

/** Protocols as versions a player knows, runs of neighbours joined: "1.8 to 1.12.2, 1.21.4". */
export function versions (protocols) {
  const runs = []
  for (const p of [...new Set(protocols)].sort((a, b) => a - b)) {
    const at = PROTOCOLS.indexOf(p)
    if (runs.at(-1)?.[1] === at - 1) runs.at(-1)[1] = at
    else runs.push([at, at])
  }
  return runs.map(([a, b]) => {
    const [first, last] = [oldest(PROTOCOLS[a]), gameVersionOf(PROTOCOLS[b])]
    return first === last ? first : `${first} to ${last}`
  }).join(', ')
}

/** The protocols that `versions` made `text` of. */
export const protocolsOf = text => text.split(', ').flatMap(run => {
  const [first, last = first] = run.split(' to ').map(v => PROTOCOLS.indexOf(toProtocol(v)))
  return PROTOCOLS.slice(first, last + 1)
})

const table = (head, body) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...body.map(r => `| ${r.join(' | ')} |`), '']

// What the items that became usable look like now. Read in Mojang's 1.8.9, 1.10.2 and 1.12.2: which picture each
// stand-in has. All of them, new and old, are flat pictures in the inventory and in the hand.
const TRADE = [
  '**What that costs in looks.** Being usable goes before looks. Up to 1.12.2 a lantern shown as a torch could never be hung from a ceiling,',
  'so it is dust now, which looks less like one. Each still has its own name, and once placed the block looks as it did. In the',
  'inventory, in the hand and on the ground the game draws the stand-in, a flat picture. These are the same on 1.8, 1.9 to 1.11.2 and 1.12.2:', '',
  ...table(['Item', 'Looks like', 'Looked like', 'Better or worse'], [
    ['Lanterns, also soul and copper ones', 'A heap of glowstone dust', 'A torch', '**Worse.** All ten looked alike before too'],
    ['`candle`', 'A bone, held like a tool from 1.9 on', 'A torch', '**Worse**'],
    ['Colored candles', 'A dye of their color', 'A torch', 'The shape is worse. The color is right now, and tells the 16 apart'],
    ['Corals and their fans', 'A dye of their color', 'A flower of about that color', '**Worse**: the shape is gone, the color stays'],
    ['Dead corals and their fans', 'Gray dye', 'A dead bush', '**Worse**'],
    ['`crimson_roots`, `warped_roots`, `nether_sprouts`', 'Red or cyan dye', 'A dead bush', 'The shape is worse, the color better'],
    ['`hanging_roots`', 'A stick, held like a tool from 1.9 on', 'A dead bush', '**Worse**'],
    ['`weeping_vines`, `twisting_vines`', 'Red or cyan dye', 'Green vines', 'The shape is worse, the color better'],
    ['Campfires', 'Blaze powder', 'A torch', '**Worse**']
  ]),
  'Refract\'s resource pack changes this from 1.9 on, where all of these look like themselves. The pack for 1.8, which is off by default, has none of them.', ''
]

// Why an item is its stand-in with the pack on 1.9 to 1.13.2: always, by what `staysFor` calls it, and in the player's own hand,
// by what `restsFor` calls it.
const KEEPS = {
  map: ['A map', 'The game draws the map, in the hand and in a frame.'],
  box: ['A shulker box without a color, from 1.11 on', 'The game says what is in it when the player points at it.']
}
const RESTS = {
  block: ['A block shown as a block', 'The game puts it down at once.'],
  food: ['Food and drink', 'The game itself holds it to the mouth.'],
  rest: ['A wind charge', 'It rests between two, which every other item shown as that tool would show too.'],
  loom: ['A dye or a banner pattern', 'These games have no loom. Refract shows it in a chest, and has to know what lies in it. It is its stand-in there too.'],
  boat: ['A boat or raft', 'The game puts it down at once.'],
  bucket: ['A bucket with something in it', 'The game pours it out or drinks it by itself.'],
  box: ['A shulker box, up to 1.10.2', 'A block, which the game puts down at once.'],
  stew: ['Suspicious stew', 'The game itself holds it to the mouth.']
}

/** What the pack leaves as it is on 1.9 to 1.13.2, and why. From 1.14 on it has every item. */
function kept (reports) {
  const some = reports.map(r => r.protocol).filter(p => p > 47 && p < 477)
  if (!some.length) return []
  const missing = some.map(p => lackedWorn(p).map(i => ({ stays: staysFor(i), rests: staysFor(i) ? undefined : restsFor(i, newest) })))
  const range = counts => Math.min(...counts) === Math.max(...counts) ? `${counts[0]}` : `${Math.min(...counts)} to ${Math.max(...counts)}`
  const per = is => range(missing.map(m => m.filter(is).length))
  const rows = (all, key) => Object.entries(all).map(([why, [what, because]]) => [what, per(i => i[key] === why), because])
  return [
    '## With the pack on 1.9 to 1.13.2', '',
    'From 1.14 on Refract\'s resource pack shows every item as itself. These games choose a picture only by how worn an item is, so there an item goes',
    `as a sword, a tool or a piece of armor whose wear stands for it. That gives ${per(i => !i.stays)} of the ${range(missing.map(m => m.length))} missing items their own look. The others keep the`,
    'stand-in they have without the pack, because the game shows more of that one than a picture:', '',
    ...table(['Item', 'How many', 'Why'], rows(KEEPS, 'stays')),
    `Of those with a look ${per(i => i.rests)} are their stand-in in the player's own hands, in the slot of the hotbar that is chosen and in the other hand. It does`,
    'something there that a sword or a tool doesn\'t, and being usable goes before looks. They look like themselves in every other slot, in chests, on the ground, in frames and in', 'the hands of others:', '',
    ...table(['Item', 'How many', 'Why'], rows(RESTS, 'rests'))
  ]
}

// The faults of a stand-in, each with its heading and what it means to a player.
const OF_A_STAND_IN = {
  kind: ['Another kind of thing', 'What the item is and what it is shown as.'],
  places: ['A block for an item, or an item for a block', 'The game puts a block down by itself before the server has answered, or doesn\'t.', TRADE],
  'held back': ['Not let go everywhere', 'Up to 1.12.2 the game says nothing to the server of a block it thinks can\'t go there.'],
  use: ['Used another way', 'What holding the use button does in the player\'s own game.'],
  stack: ['Another stack size', 'The game takes its limit from the stand-in, and doesn\'t let the player stack past it.'],
  wear: ['Durability', 'Whether the item has a durability bar, and whether the bar is as long as the real one, new, worn and about to break.'],
  'made of': ['Another material', 'Told by the tool that digs it best. The game hears from Refract how fast the server digs it, so what differs is how it looks and sounds.'],
  language: ['A name the game has a word for', 'It is shown in English.'],
  name: ['Another name', ''],
  replaced: ['Has the item, and gets another', '']
}
// Those a player notices in the hand or in a slot. The rest is how it looks, sounds and is called.
const IN_USE = ['places', 'held back', 'use', 'stack', 'wear']
const BROKEN = ['failed', 'unreadable', 'unknown', 'count', 'text', 'inside', 'unread']
const BACK = ['lost', 'changed', 'added', 'other item', 'other count']

// Rows of the same fault, items and versions together.
function rows (reports, wanted, keyOf) {
  const found = new Map()
  for (const { protocol, faults, rows } of reports) {
    const shown = new Map(rows)
    for (const f of faults) {
      if (!wanted(f)) continue
      const id = `${keyOf(f, shown.get(f.item)?.shown)}\n${f.item}`
      if (!found.has(id)) found.set(id, new Set())
      found.get(id).add(protocol)
    }
  }
  const joined = new Map()
  for (const [id, protocols] of found) {
    const [key, item] = id.split('\n')
    const place = `${key}\n${versions(protocols)}`
    if (!joined.has(place)) joined.set(place, { key, span: versions(protocols), protocols: protocols.size, items: [] })
    joined.get(place).items.push(item)
  }
  return [...joined.values()].sort((a, b) => b.items.length * b.protocols - a.items.length * a.protocols || (a.key < b.key ? -1 : 1))
}

export function itemReport (reports, stacks, reasons) {
  const items = new Set(stacks.map(s => s.item)).size
  const plain = (r, c) => r.faults.filter(f => f.class === c && f.variant === 'plain').length
  const usedAlike = r => items - new Set(r.faults.filter(f => IN_USE.includes(f.class) && f.variant === 'plain').map(f => f.item)).size
  const wrongBack = r => new Set(r.faults.filter(f => BACK.includes(f.class)).map(f => `${f.item} ${f.variant} ${f.nr}`)).size
  const out = [
    '<!-- GENERATED by tests/harness/bin/item-table.js. Do not edit by hand. -->', '',
    '# Every item on every version', '',
    `Each of the ${items.toLocaleString('en')} items of 26.4.1, sent to each older client and back the way a player in creative mode sends a stack: as it is, and`,
    `with the components that change what it is or does, ${stacks.length.toLocaleString('en')} stacks in all. What a client gets is read with its own version's packets and`,
    'item list, and what comes back is compared with what the server sent. This is **schema-checked**: it shows what reaches a game,',
    'not what the game does with it. [TESTING.md](dev/TESTING.md#every-item) says how to run it.', '',
    'An item a game doesn\'t have is shown as another one, its *stand-in*, under its own name. The server never hears of that.', '',
    '## By version', '',
    `"Used alike" counts the items, of all ${items.toLocaleString('en')}, that have no mark under "Block or item", "Held back", "Used another way", "Stack size" or`,
    '"Durability". The columns from "Another kind" on count stand-ins that differ from the real item in a way a player can notice. The last column counts',
    'stacks that don\'t come back whole when a creative player moves them.', '',
    ...table(['Version', 'Not in that game', 'Used alike', 'Broken', 'Another kind', 'Block or item', 'Held back', 'Used another way', 'Stack size', 'Durability', 'Material', 'Known word in English', 'Changed on the way back'],
      reports.map(r => [
        versions([r.protocol]), r.rows.filter(([, x]) => !x.native).length, usedAlike(r), r.faults.filter(f => BROKEN.includes(f.class)).length,
        ...['kind', 'places', 'held back', 'use', 'stack', 'wear', 'made of', 'language'].map(c => plain(r, c)), `${wrongBack(r)} of ${r.sent}`
      ])),
    'Broken: a packet the game can\'t read, an item it doesn\'t have, a wrong count, or a stack Refract failed to translate.', ''
  ]
  const broken = rows(reports, f => BROKEN.includes(f.class), f => `${f.class}\t${f.variant}: ${f.detail}`)
  if (broken.length) out.push('## Broken', '', ...table(['Items', 'What', 'Versions'], broken.map(r => [grouped(r.items), r.key.split('\t').join(', '), r.span])))
  out.push('## Stand-ins that aren\'t like the real thing', '')
  for (const [name, [title, text, note = []]] of Object.entries(OF_A_STAND_IN)) {
    const found = rows(reports, f => f.class === name && f.variant === 'plain', (f, shown) => `${f.detail}\t${FAMILY(shown)}`)
    if (!found.length) continue
    const body = found.map(r => {
      const [detail, shown] = r.key.split('\t')
      return [grouped(r.items), detail, `\`${shown}\``, r.span, reasons(name, r.items, shown) ?? 'Open']
    })
    out.push(`### ${title}`, '', ...(text ? [text, ''] : []), ...table(['Items', 'What', 'Shown as', 'Versions', 'Why'], body), ...note)
  }
  out.push(...kept(reports))
  out.push('## What a creative player\'s stack loses', '',
    'In survival the server keeps every stack itself, and none of this happens. A server in creative mode keeps the stack the player\'s game sends.', '')
  const back = rows(reports, f => BACK.includes(f.class), f => `${f.variant}\t${f.class}\t${f.class === 'lost' ? f.detail : f.detail.split(':')[0]}`)
  out.push(...table(['Stack', 'What', 'Component', 'Items', 'Versions'], back.map(r => {
    const [variant, what, detail] = r.key.split('\t')
    return [variant, what, detail, r.items.length > 20 ? r.items.length : grouped(r.items), r.span]
  })))
  return out.join('\n').trimEnd() + '\n'
}
// Stand-ins that come in as many colors as the real thing make one row.
const FAMILY = shown => shown?.replace(COLOR, '*_') ?? '?'

/**
 * What a page of `itemReport` says of `protocols`: `{ <version, heading, row and family of items>: <how many of them> }`.
 * A page of some versions joins its rows otherwise than the page of all, but says the same of each in this.
 */
export function saidOf (page, protocols) {
  const said = new Map()
  let heading, head
  for (const line of page.split('\n')) {
    if (line.startsWith('#')) heading = line
    if (!line.startsWith('| ')) { head = line.startsWith('|--') ? head : null; continue }
    const cells = line.slice(2, -2).split(' | ')
    if (!head) { head = cells; continue }
    const at = Object.fromEntries(head.map((name, i) => [name, cells[i]]))
    const span = at.Versions ?? at.Version
    if (span === undefined) continue
    // Why a stand-in is one is asked for a whole row, and hangs on the engine in nothing. A long list of items is only a number.
    const rest = head.filter(name => !['Version', 'Versions', 'Items', 'Why'].includes(name)).map(name => `${name}: ${at[name]}`).join(', ')
    const named = [...(at.Items ?? '').matchAll(/`([^`]+)`(?: \((\d+)\))?/g)].map(([, name, many]) => many ? [name, Number(many)] : [family(name), 1])
    const items = at.Items === undefined ? [['', 1]] : at.Stack === undefined ? named : [['', Number(at.Items) || named.reduce((sum, [, many]) => sum + many, 0)]]
    for (const protocol of protocolsOf(span).filter(p => protocols.includes(p))) {
      for (const [name, many] of items) {
        const key = `${versions([protocol])}, ${heading.replace(/^#+ /, '')}, ${name && `\`${name}\`, `}${rest}`
        said.set(key, (said.get(key) ?? 0) + many)
      }
    }
  }
  return said
}
