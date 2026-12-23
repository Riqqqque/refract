#!/usr/bin/env node
// Writes docs/SOUNDS.md: what every older client hears for every sound of the newest version.
//
//   sounds.js path/to/xlate            writes the page
//   sounds.js path/to/xlate --check    fails if the page is out of date
//
// Each sound goes there twice: as to a client that took the pack with the newer sounds, and as to one that didn't.
// Either way it fails if a client hears another sound, or none, for one whose recordings it has, if it is given one it
// doesn't know, or if it hears the click of a button for anything else. The events of the world a game doesn't know go there too, and it must
// hear the same for one as for its sound (lib/world-events.js). So does an explosion, with its cloud (lib/explosions.js). And it must hear what
// today's server leaves to the game, if its own game leaves it to the server (lib/unheard.js).
import fs from 'node:fs'
import { explosionFaults } from '../lib/explosions.js'
import { counts, page, PAGE } from '../lib/sound-page.js'
import { faults, soundTable } from '../lib/sound-table.js'
import { unheardFaults } from '../lib/unheard.js'
import { eventFaults } from '../lib/world-events.js'

const args = process.argv.slice(2)
const [xlate] = args
if (!xlate || xlate.startsWith('--')) throw new Error('usage: sounds.js path/to/xlate [--check]')
const table = await soundTable(xlate)
const errors = [...[...table].flatMap(([protocol, rows]) => faults(protocol, rows)), ...(await Promise.all([eventFaults(xlate), explosionFaults(xlate), unheardFaults(xlate)])).flat()]
const text = page(table)
if (!args.includes('--check')) fs.writeFileSync(PAGE, text)
else if (fs.readFileSync(PAGE, 'utf8').replaceAll('\r\n', '\n') !== text) errors.push('docs/SOUNDS.md is out of date: run tests/harness/bin/sounds.js without --check')
for (const [protocol, rows] of table) {
  const c = counts(rows)
  console.log(`${protocol}: ${c.same} the same, ${c.brings} from the pack, ${c.other} stand-ins, ${c.none} not played`)
}
for (const e of errors.slice(0, 40)) console.error(e)
if (errors.length) { console.error(`${errors.length} errors`); process.exitCode = 1 }
