// docs/COMPATIBILITY.md: how much works on each version, one row for each protocol.
import fs from 'node:fs'
import path from 'node:path'
import { repoRoot } from './paths.js'
import { RELEASES, PROTOCOLS } from './versions.js'
import { COLOURS, colourOf, lowest, percent, protocolsOf } from './how-much.js'

const releases = [...RELEASES.values()].flat()
const at = version => {
  const i = releases.indexOf(version)
  if (i < 0) throw new Error(`docs/what-differs.json: no version ${version}`)
  return i
}
/** A sentence about blocks can name one with what it does in docs/BLOCKS.md, and then has to go for just the versions the block does it on. */
export function holds (facts, acts) {
  for (const { what, as, last } of facts) {
    if (!as) continue
    const [kind, name] = as.split(' ')
    const newest = Math.max(0, ...[...acts].filter(([, found]) => found.get(name)?.includes(kind)).map(([id]) => id))
    if (RELEASES.get(newest)?.at(-1) !== last) {
      throw new Error(`docs/what-differs.json says "${what}" up to ${last}, and by the tables ${newest ? `it is up to ${RELEASES.get(newest).at(-1)}` : 'no version does that any more'}. Change or take out that line`)
    }
  }
  return facts
}

const HOW = {
  measured: 'seen in Mojang\'s own game or with a bot, or counted in what is sent',
  'read in code': 'follows from the tables or the game\'s own files, not tried in play',
  'its own game': 'that game never had it, on any server'
}

/** What a player notices beside the numbers, newest first: docs/what-differs.json, with the versions each goes for. */
export function whatDiffers (list = JSON.parse(fs.readFileSync(path.join(repoRoot(), 'docs/what-differs.json'), 'utf8'))) {
  const facts = list.map(f => {
    const { up_to: last, from: first = releases[0], what, how, readme = false, while: as, ...rest } = f
    if (typeof what !== 'string' || !(how in HOW) || typeof readme !== 'boolean' || Object.keys(rest).length) throw new Error(`docs/what-differs.json: ${JSON.stringify(f)}`)
    if (at(first) > at(last)) throw new Error(`docs/what-differs.json: ${first} is newer than ${last}`)
    if (!/^[a-z1-9]/.test(what) || /[.;|]$/.test(what) || what.includes('|')) throw new Error(`docs/what-differs.json: write "${what}" as part of a sentence`)
    return { first, last, what, how, readme, as }
  })
  if (facts.some((f, i) => i && at(facts[i - 1].last) < at(f.last))) throw new Error('docs/what-differs.json: the newest versions go first')
  return facts
}

/** The text of docs/what-differs.json, one fact to a line, with the newest versions first and otherwise as it was. */
export function newestFirst (text) {
  const facts = text.split('\n').filter(l => /^\s*\{/.test(l)).map(l => l.replace(/,\s*$/, ''))
  const place = (line) => at(JSON.parse(line).up_to)
  return `[\n${facts.sort((a, b) => place(b) - place(a)).join(',\n')}\n]\n`
}

const range = names => names.length === 1 || names[0] === names.at(-1) ? names[0] : `${names[0]} to ${names.at(-1)}`
const sentence = text => text && text[0].toUpperCase() + text.slice(1)

/** Facts whose newest version is one of `names`, in words. Those of only some versions say which. */
export function wordsFor (facts, names) {
  return facts.filter(f => names.includes(f.last)).map(f => {
    if (f.first !== releases[0]) return `${f.what} (${range([f.first, f.last])})`
    return f.what + (f.last === names.at(-1) ? '' : ` (up to ${f.last})`)
  }).join('; ')
}

export const share = s => s ? `${colourOf(s)[2]} ${percent(s)} %` : 'not counted'

/** What the bots did: a check mark if all of it, or what is missing. */
export function bots (record = {}) {
  const open = [['join', 'join'], ['play', 'play'], ['online', 'online login']].filter(([k]) => record[k] !== true)
  return open.length ? open.map(([k, name]) => `${name} ${record[k] === false ? 'failed' : 'not tried'}`).join(', ') : '✅'
}
const own = client => client ? `✅ ${client}` : client === false ? 'failed' : 'not played'

const colours = COLOURS.map(([, from, sign], i) => i === COLOURS.length - 1 ? `${sign} less` : `${sign} ${from} % or more`).join(' · ')
const line = cells => `| ${cells.join(' | ')} |`.replaceAll('|  |', '| |')

/** The versions that are near enough to each other to be one row for a player, newest first. */
const FAMILIES = ['26.4 to 26.4.1', '26.1 to 26.3', '1.21.9 to 1.21.11', '1.21.2 to 1.21.8', '1.19.4 to 1.21.1', '1.19 to 1.19.3', '1.17 to 1.18.2', '1.14 to 1.16.5', '1.13 to 1.13.2', '1.9 to 1.12.2', '1.8 to 1.8.9']

/**
 * One row for each family, for the short table and the picture. A number is the lowest of the family's versions, and `plays` only true
 * when the bots and Mojang's own game did all of it on every one.
 */
export function familyRows (results, numbers, facts) {
  const rows = FAMILIES.map(name => {
    const ids = protocolsOf(name)
    const names = ids.flatMap(id => RELEASES.get(id))
    if (range(names) !== name) throw new Error(`${name} cuts a protocol in two`)
    const all = ids.map(id => numbers.get(id))
    const least = pick => lowest(all.map(pick))
    const used = ({ use }) => Object.values(use).reduce((a, b) => ({ count: a.count + b.count, of: a.of + b.of }), { count: 0, of: 0 })
    return {
      name,
      ids,
      plays: ids.every(id => bots(results[id]) === '✅' && typeof results[id].client === 'string'),
      blocks: least(n => n.blocks),
      items: least(n => n.items),
      mobs: least(n => n.mobs),
      sounds: least(n => n.sounds),
      use: least(used),
      words: wordsFor(facts.filter(f => f.readme), names)
    }
  })
  if (rows.flatMap(r => r.ids).sort((a, b) => a - b).join() !== PROTOCOLS.join()) throw new Error('The families don\'t have every version once')
  return rows
}

/** The table for the two READMEs. */
export function shortTable (rows) {
  const told = ({ words }, i) => {
    const before = rows.slice(0, i).some(r => r.words)
    return words ? (before ? `The same, and ${words}` : sentence(words)) : before ? 'The same' : 'Nothing'
  }
  return [
    line(['Version', 'Joins and plays', 'Blocks', 'Items', 'Mobs', 'Sounds', 'Use', 'What works differently']),
    '|---|:---:|---:|---:|---:|---:|---:|---|',
    ...rows.map((r, i) => line([r.name, r.plays ? '✅' : '⚠️ not all of it', ...[r.blocks, r.items, r.mobs, r.sounds, r.use].map(share), told(r, i)])), '',
    `${colours}, rounded down. A row has the number of its lowest version. **Use** is how many of all blocks, items and windows work just like on 26.4.1.`
  ].join('\n')
}

const MARKS = ['<!-- The table of versions is made by tests/harness/bin/compatibility.js. Do not edit it by hand. -->', '<!-- End of the table of versions. -->']
/** `text` with the short table between its two marks. */
export function withTable (text, table) {
  const [start, end] = MARKS.map(m => text.indexOf(m))
  if (start < 0 || end < start) throw new Error('A README no longer has the two marks around the table of versions')
  return `${text.slice(0, start + MARKS[0].length)}\n\n${table}\n\n${text.slice(end)}`
}

/** `text` with the short table that `other` has. */
export function withTableOf (text, other) {
  const [start, end] = MARKS.map(m => other.indexOf(m))
  return start < 0 || end < start ? text : withTable(text, other.slice(start + MARKS[0].length, end).trim())
}

export function page (results, numbers, facts) {
  const of = numbers.get(PROTOCOLS.at(-1))
  const count = n => n.toLocaleString('en')
  const rows = [...PROTOCOLS].reverse().map(id => {
    const n = numbers.get(id)
    const names = RELEASES.get(id)
    const windows = share(n.use.windows) + (n.use.windows.played ? ' ▸' : '')
    return [range(names), id, bots(results[id]), own(results[id]?.client), ...[n.blocks, n.items, n.mobs, n.sounds, n.use.blocks, n.use.items].map(share), windows, sentence(wordsFor(facts, names))]
  })
  return [
    '<!-- GENERATED by tests/harness/bin/compatibility.js. Do not edit by hand. -->', '',
    '# How much works on each version', '',
    'Players on every version from 1.8 to 26.4.1 join the same Calcite 26.4.1 server and play in the same world. An older game doesn\'t know everything',
    'in it. What it lacks is shown as the nearest thing it has, and most of that works like the real one.', '',
    '**A red field means "looks or sounds different", not "doesn\'t work".** The percentage is how much of 26.4.1 a player sees or hears as itself, once they said',
    `yes to [the resource pack](../plugin/README.md#newer-textures) the server offers: ${colours}. It is rounded down.`,
    'In the three columns called "Use" it is how much works just like on 26.4.1.', '',
    'This page is about the newest code, on `main`. The last release, 0.2.0, is a little behind it: the lines that name it say where a player notices.', '',
    line(['Version', 'Protocol', 'Bots', 'Mojang\'s own game', 'Blocks', 'Items', 'Mobs', 'Sounds', 'Use: blocks', 'Use: items', 'Use: windows', 'What works differently, from here down']),
    '|---|---:|:---:|---|---:|---:|---:|---:|---:|---:|---:|---|',
    ...rows.map(line), '',
    'Versions in one row speak the same protocol. The last column adds up: a player on 1.12.2 has what stands in that row and in every row above it, but for what names',
    'other versions. 26.4 and 26.4.1 have all of it.', '',
    '## What the columns say', '',
    '- **Bots** are programs that speak a version\'s protocol, compared with the server at every step. A check mark means that one joined and got its chunks, went through 18 stages of',
    '  ordinary play, such as moving, chat, blocks, chests, mobs, death and the Nether, left cleanly, and also joined with an account at a login service of our own, not Mojang\'s.',
    '- **Mojang\'s own game**: the release named there played a whole visit on a server with nothing set up. It took the pack if its version gets one, dug and placed newer blocks, opened a',
    '  chest, crafted, hit a mob, died, went through a portal, left and joined again, with no error in its log. *Failed* means that a step of it went wrong, not that the version can\'t join.',
    `- **Blocks**: of the ${count(of.blocks.of)} blocks, those the game has or [the pack shows](BLOCK_LOOKS.md). What was looked at in Mojang's own game is in [LEGACY_TEXTURES](dev/LEGACY_TEXTURES.md#how-it-works).`,
    `- **Items**: of the ${count(of.items.of)} items, those that look like themselves in a slot and in the hand. [Every item](ITEMS.md).`,
    `- **Mobs**: of the ${count(of.mobs.of)} kinds of mobs, boats, arrows and everything else that moves, those that are themselves. The pack changes none. [Every one](ENTITIES.md).`,
    `- **Sounds**: of the ${count(of.sounds.of)} sounds, those a player hears with the same recordings, from their game or from the pack, which has them from a player's second visit on. A game plays the steps and the digging of its own player by itself, and there the block it shows decides. On 1.8 nobody can count them, because it calls its sounds something else. [Every sound](SOUNDS.md).`,
    `- **Use: blocks**: of the ${count(of.use.blocks.of)} blocks, those a player bumps into, aims at and breaks just as the server does, to the pixel. [What the others do](BLOCKS.md).`,
    `- **Use: items**: of the ${count(of.use.items.of)} items, those that place, stack, wear out and are used like the real one. [What the others do](ITEMS.md#stand-ins-that-arent-like-the-real-thing).`,
    `- **Use: windows**: of the ${of.use.windows.of} kinds of window, such as a chest or an anvil, those that open as themselves. The others open as another one and work. ▸ means that bots also played`,
    '  [every check of windows](WINDOWS.md#what-has-been-tried) on a release of that row.', '',
    'Blocks, items, mobs and sounds are counted in the tables Refract sends by, and read back as each version reads them. That is **schema-checked**: it says what reaches the game, not that somebody',
    'has seen every one of them there. What was played is in the two columns behind the version, and on more pages than this one: [REAL_CLIENTS](dev/REAL_CLIENTS.md), [TESTING](dev/TESTING.md).', '',
    '## What works differently', '',
    line(['What', 'Versions', 'How sure']), '|---|---|---|',
    ...facts.map(f => line([sentence(f.what), range([f.first, f.last]), f.how])), '',
    ...Object.entries(HOW).map(([word, says]) => `- **${sentence(word)}**: ${says}`), '',
    'What is left to mend, in full and with where to start, is in [the roadmap](dev/ROADMAP.md#remaining-work).', ''
  ].join('\n')
}
