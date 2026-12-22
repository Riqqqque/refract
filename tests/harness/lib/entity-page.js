// docs/ENTITIES.md, written from the table of lib/entity-table.js.

import fs from 'node:fs'
import path from 'node:path'
import { repoRoot } from './paths.js'
import { PROTOCOLS, RELEASES } from './versions.js'
import { FITS, fits, NEWEST } from './entity-table.js'
import { SEEN } from './entity-looks.js'
import { enumNames } from './semantics.js'

export const PAGE = path.join(repoRoot(), 'docs', 'ENTITIES.md')
const newest = RELEASES.get(NEWEST).at(-1)

// The English names, from the engine's own table.
const english = new Map([...fs.readFileSync(path.join(repoRoot(), 'engine', 'mappings', 'mobs.calx'), 'utf8').matchAll(/^ {4}\("(\w+)", "(.*)", \d+\),$/gm)].map(m => [m[1], m[2]]))
const WORDS = { potion: 'Splash Potion', boat: 'Oak Boat', chest_boat: 'Oak Boat with Chest', zombie_pigman: 'Zombie Pigman', breeze_wind_charge: 'Wind Charge of a breeze' }
const called = type => WORDS[type] ?? english.get(type) ?? type.replaceAll('_', ' ')

/** `[47, 107, 340]` as `1.8 to 1.9, 1.12.2`: runs of clients that follow each other. */
export function clients (protocols) {
  const runs = []
  for (const p of [...protocols].sort((a, b) => a - b)) {
    const at = PROTOCOLS.indexOf(p)
    if (runs.length && runs.at(-1)[1] === at - 1) runs.at(-1)[1] = at
    else runs.push([at, at])
  }
  return runs.map(([a, b]) => {
    const [first, last] = [RELEASES.get(PROTOCOLS[a])[0], RELEASES.get(PROTOCOLS[b]).at(-1)]
    return first === last ? first : `${first} to ${last}`
  }).join(', ')
}

const size = b => b.map(n => Math.round(n * 100) / 100).join(' × ')
const lines = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`)].join('\n')
/** Gathers `[key, protocol]` pairs into a Map from key to its protocols. */
const gather = pairs => { const out = new Map(); for (const [k, p] of pairs) (out.get(k) ?? out.set(k, []).get(k)).push(p); return out }

/** How many entities a client has itself, has stand-ins for, and does not see. */
export function counts (rows) {
  const other = rows.filter(r => r.spawned && !r.itself)
  const fit = other.filter(r => fits(r.box, r.real)).length
  return { itself: rows.filter(r => r.itself).length, fit, other: other.length - fit, none: rows.filter(r => !r.spawned).length }
}

const gear = (type, slot) => ({ hand: 'what it holds', armor: 'armour', saddle: 'saddle' })[slot] ?? (/llama/.test(type) ? 'carpet' : type === 'happy_ghast' ? 'harness' : 'armour')

// What is lost, one row an entity: `[name, 'baby (1.8 to 1.21.1); colour (...)']`.
function losses (table, which) {
  const all = new Map()
  for (const [protocol, rows] of table) {
    for (const row of rows.filter(which)) {
      const words = new Set(Object.entries(row.lost).flatMap(([kind, list]) => list.map(l => kind === 'wears' ? gear(row.type, l) : SEEN[kind][l.field])))
      if (row.made?.lost) words.add(row.made.lost)
      for (const w of words) (all.get(row.type) ?? all.set(row.type, []).get(row.type)).push([w, protocol])
    }
  }
  return [...all].sort(([a], [b]) => called(a).localeCompare(called(b), 'en')).map(([type, pairs]) => {
    // What goes on the same clients goes together.
    const by = gather([...gather(pairs)].map(([word, ps]) => [clients(ps), word]))
    return [called(type), [...by].map(([where, words]) => `${words.join(', ')} (${where})`).join('; ')]
  })
}

// What a player rides and steers, the kinds of one sort once. Their own game moves it when it knows how, and
// it does with any of these. 1.8 never moves a mount (engine/mounts.calx).
const RIDDEN = ['horse', 'camel', 'pig', 'strider', 'oak_boat', 'bamboo_raft', 'happy_ghast', 'nautilus']
const STEERS = new Set([...RIDDEN, 'donkey', 'mule', 'boat'])

/** `[mount, whose game moves it, for which the server does]`, from what each client has it as. */
export function movers (table) {
  return RIDDEN.map(type => {
    const as = p => table.get(p).find(r => r.type === type)?.as
    const own = [...table.keys()].filter(p => p >= 107 && STEERS.has(as(p)))
    return [called(type), clients(own), clients([...table.keys()].filter(p => !own.includes(p)))]
  })
}

export function page (table) {
  const groups = []
  for (const [protocol, rows] of table) {
    const c = counts(rows)
    if (groups.length && JSON.stringify(groups.at(-1).c) === JSON.stringify(c)) groups.at(-1).ps.push(protocol)
    else groups.push({ c, ps: [protocol] })
  }
  const types = table.get(PROTOCOLS[0]).map(r => r.type)
  const row = (type, protocol) => table.get(protocol).find(r => r.type === type)
  const always = types.filter(t => [...table.keys()].every(p => row(t, p).itself))
  const shown = types.filter(t => !always.includes(t)).sort((a, b) => called(a).localeCompare(called(b), 'en')).map(type => {
    const older = [...table.keys()].filter(p => !row(type, p).itself)
    const own = [...table.keys()].filter(p => row(type, p).itself)
    const by = gather(older.map(p => {
      const r = row(type, p)
      return [r.spawned ? `${r.made?.called ?? called(r.as)}${fits(r.box, r.real) ? '' : `, **${size(r.box)}**`}` : '**not shown**', p]
    }))
    const names = older.filter(p => row(type, p).named)
    return [called(type), size(row(type, PROTOCOLS[0]).real), RELEASES.get(own[0] ?? NEWEST)[0], [...by].map(([as, ps]) => `${as} (${clients(ps)})`).join('; '), names.length ? names.length === older.length ? 'yes' : clients(names) : '']
  })
  const poses = [...enumNames('pose', NEWEST).values()].map(name => {
    const first = PROTOCOLS.find(p => p >= 477 && [...enumNames('pose', p)?.values() ?? []].includes(name))
    return [name.toLowerCase().replaceAll('_', ' '), RELEASES.get(first)[0]]
  })

  return `<!-- GENERATED by tests/harness/bin/entities.js. Do not edit by hand. -->

# Every entity on every version

For each of the ${types.length} entity types of ${newest} the spawn, every value of its data and
what it can wear go through the same steps a player's connection does, and what comes out is read as that client would.
This is **schema-checked**. [TESTING.md](dev/TESTING.md#every-entity) says how to run it.
Sizes are the hit boxes of each version, from its own jar up to 1.13.2 and from minecraft-data after that.

What this can't show: how something looks on the screen, moves or sounds, and whether a value that arrives also means the
same to the client. [The roadmap](dev/ROADMAP.md) has the faults known there, and
[the real-client checks](dev/TESTING.md#real-client-checks) say what was seen in Mojang's own game.

## How many

**Itself** is the entity as the client's own game has it, also where an old game had it as a kind of another one: a donkey was a
horse up to 1.10.2, and a birch boat a boat up to 1.21.1. A **stand-in** is another entity in its place. It is of the entity's size
if neither its width nor its height is more than ${Math.round((FITS - 1) * 100)} % off, so that aiming and hitting feel the same.

${lines(['Client', 'Itself', 'Stand-in of its size', 'Stand-in of another size', 'Not shown'], groups.map(({ c, ps }) => [clients(ps), c.itself, c.fit, c.other, c.none]))}

## What each one is shown as

${always.length} are themselves on every client: ${always.map(called).sort((a, b) => a.localeCompare(b, 'en')).join(', ')}.

The rest have a stand-in on the clients older than the version in the third column. A stand-in of another size has its own in
bold. **Name** says whether the player reads the real name when they aim at it, as a name tag. Only mobs and boats get one.

${lines(['Entity', 'Size', 'Itself from', 'Before that', 'Name'], shown)}

## What an entity's own game can't show

These are themselves, but their game is older than the look or the behaviour, so there is no place to send it.

${lines(['Entity', 'Lost'], losses(table, r => r.itself))}

## What a stand-in doesn't show

${lines(['Entity', 'Lost'], losses(table, r => r.spawned && !r.itself))}

## Riding

Since 1.9 a player's own game moves what they steer and tells the server where it is. Where that game can't, the server moves
the mount by the same rules, from the keys held and the way the player looks.

${lines(['Mount', 'The player\'s game moves it', 'The server moves it'], movers(table))}

What the server moves goes as far, as fast and as high as in the newest game, but it answers a key one round trip later. A
minecart is moved by the server for everyone. Measured on 1.8.9 from the key to the first move the player sees: 0.06 to 0.16
seconds without delay, and mostly 0.15 to 0.27 with a round trip of 100 ms. A horse always answered that late on a 1.8 server.
A boat didn't, because 1.8 moved its own.

On 1.8:

- A boat turns with the left and right keys, as in the newest game, and not with the player's look as it did in 1.8.
- A camel walks and dashes, but doesn't run: 1.8 doesn't tell the server of the sprint key in a saddle.

From 1.9 to 1.19.2 a camel is a horse to the player's own game, so the jump key makes it hop as a horse does, and not dash.

## Poses

A pose the client doesn't have is sent as standing. Clients before 1.14 have no poses, but flags for sneaking, swimming (1.13 on)
and gliding.

${lines(['Pose', 'From'], poses)}

## Fighting

The server decides every fight by the newest game's rules, for players on every version alike. Refract only translates. So the
same blow does the same damage from 1.8 as from 26.4, and these differ from what an old game taught its players:

- **A weapon charges between blows on 1.8 too**, and a quick second blow does little. 1.8 has no meter for it. A sword takes
  about 0.6 seconds, an axe a second or more.
- **Guarding with a sword doesn't help.** A shield does: 1.8 shows one as a sword, and holding the right button raises it. With
  a shield in the off hand, the right button raises that one, whatever sword is in the main hand.
- **A spear only hits from 2 to 3 blocks away** up to 1.21.10. It hits from 2 to 4.5, but the older game picks what
  is within 3. Its charge is on [the page of items](ITEMS.md).
- Critical hits, sweeps, the mace's fall, knockback, arrows, crossbows, tridents, wind charges, potions and the fishing rod do what they do in
  the newest game, and other players see them.
`
}
