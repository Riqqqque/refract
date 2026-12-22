#!/usr/bin/env node
// Says what a change can reach, as one JSON object on one line. docs/dev/TESTING.md, "What a change reaches".
//
//   node tests/harness/bin/reach.js                                   # this branch and what isn't committed yet
//   node tests/harness/bin/reach.js --base <commit> [--head <commit>]
//   node tests/harness/bin/reach.js --files engine/wire.calx,docs/x.md   or --files - for a list on standard input
//   node tests/harness/bin/reach.js --print versions                  # one field: a list with commas, `all` or `none`
//   node tests/harness/bin/reach.js --verify <folder>                 # against what lib/reads.js wrote down there
//
// It uses Node alone, so it runs before `npm ci`.
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { ASKS_ALL, changedFiles, mergeBase, reach, readSources } from '../lib/reach.js'

const { values } = parseArgs({
  options: {
    base: { type: 'string' },
    head: { type: 'string' },
    files: { type: 'string' },
    // The checkout to look at, when it isn't the one this program is in.
    root: { type: 'string', default: path.join(import.meta.dirname, '..', '..', '..') },
    print: { type: 'string' },
    verify: { type: 'string' }
  }
})
const { root } = values
const sources = readSources(root)

if (values.verify) {
  // Each file has the check that ran on its first line, and then what it opened.
  const missed = new Set()
  let ties = 0
  const known = new Map()
  const written = fs.existsSync(values.verify) ? fs.readdirSync(values.verify) : []
  for (const name of written) {
    const [check, ...opened] = fs.readFileSync(path.join(values.verify, name), 'utf8').split('\n').filter(Boolean)
    if (ASKS_ALL.has(check)) continue
    for (const file of opened.filter(f => f in sources && f !== check)) {
      if (!known.has(file)) {
        const { node, sweeps, itemTable, docs, packs } = reach([file], sources)
        known.set(file, new Set([...node, packs && 'tools/textures/build.js', ...[...sweeps, itemTable && 'item-table', docs && 'compatibility'].map(program => `tests/harness/bin/${program}.js`)]))
      }
      ties++
      if (!known.get(file).has(check)) missed.add(`${check} opens ${file}`)
    }
  }
  for (const line of missed) console.error(`::error::${line}, and reach.js doesn't know. Name the file in the program, or its folder in READS of lib/reach.js`)
  console.log(`${ties} files opened by checks, ${missed.size} that reach.js would have missed`)
  // A check always opens itself at least. One test alone may open nothing more, and then there is nothing to compare.
  if (!written.length) { console.error('::error::nothing was written down, so nothing was compared'); process.exit(1) }
  process.exit(missed.size ? 1 : 0)
}

const changed = values.files === '-'
  ? fs.readFileSync(0, 'utf8').split(/\r?\n/).filter(Boolean)
  : values.files !== undefined ? values.files.split(',').filter(Boolean) : changedFiles(root, values.base ?? mergeBase(root), values.head)
const answer = reach(changed, sources)
if (values.print) {
  const said = answer[values.print]
  if (said === undefined) { console.error(`there is no ${values.print}: ${Object.keys(answer).join(', ')}`); process.exit(2) }
  const whole = Array.isArray(said) && said.length === reach(['.github/x'], sources)[values.print].length
  console.log(!Array.isArray(said) ? String(said) : !said.length ? 'none' : whole ? 'all' : said.join(','))
} else console.log(JSON.stringify(answer))
