#!/usr/bin/env node
// Lays the gallery of an older client beside the same one on the newest game, and lists the blocks that
// look least alike. docs/dev/REAL_CLIENTS.md, "gallery".
import fs from 'node:fs'
import path from 'node:path'
import { cli, need, run } from '../lib/cli.js'
import { COLUMNS, FROM, LOOK, pictures, spot } from '../lib/real-client/gallery.js'
import { coarse, onScreen, readPng, writePng } from '../lib/real-client/picture.js'

const USAGE = `usage: node bin/compare-gallery.js --version <game version> --runs <dir> --out <dir> [options]

Compares what a run of the real-client workflow with a "gallery" scene brought back. The checkout must be
the one the run was made from: it says which block is where.

  --version <version>  the older client whose pack is looked at
  --newest <version>   the game to compare with, default 26.4.1
  --runs <dir>         where \`gh run download\` put the run: a folder for each version
  --out <dir>          gets worst.png, the least alike in pairs, the older game's on the left, and
                       scores.tsv, a line for every block. Those in water come last: on most states
                       of an older game there is none
  --pages <kind>       only the pages of a scene with these "pages", such as coats
  --most <n>           how many pairs worst.png has, default 60`

const TILE = 96

// Whether the block stands in water, which few carriers can. Those come last.
const wet = c => c.state.includes('waterlogged=true')

// Copies a stretch of a picture to a tile of the sheet, as large as it fits.
function paste (sheet, picture, { x, y, w, h }, left, top) {
  for (let j = 0; j < TILE; j++) {
    for (let i = 0; i < TILE; i++) {
      const from = ((y + Math.floor(j * h / TILE)) * picture.width + x + Math.floor(i * w / TILE)) * 3
      picture.at.copy(sheet.at, ((top + j) * sheet.width + left + i) * 3, from, from + 3)
    }
  }
}

run(async () => {
  const { values } = cli(USAGE, {
    version: { type: 'string' },
    newest: { type: 'string', default: '26.4.1' },
    runs: { type: 'string' },
    out: { type: 'string' },
    pages: { type: 'string', default: '' },
    most: { type: 'string', default: '60' }
  })
  need(values, ['version', 'runs', 'out'], USAGE)
  const { version, newest, runs, out } = values
  // The pictures of one version, by what they show: the number in front of the name counts all of a run.
  const shotsOf = v => {
    const [dir] = fs.readdirSync(runs, { recursive: true }).map(String).filter(d => /refract[\\/]shots$/.test(d) && d.split(/[\\/]/).some(part => part === v || part.endsWith(`-${v}`)))
    if (!dir) throw new Error(`no pictures of ${v} in ${runs}`)
    return new Map(fs.readdirSync(path.join(runs, dir)).map(f => [f.replace(/^\d+-|\.png$/g, ''), path.join(runs, dir, f)]))
  }
  const [older, wanted] = [shotsOf(version), shotsOf(newest)]
  const all = pictures(version).filter(p => p.name.startsWith(values.pages)).flatMap(({ name, states }) => {
    const file = `${version} ${name}`.replace(/[^a-z0-9]+/gi, '-').toLowerCase()
    const [a, b] = [older, wanted].map(shots => {
      if (!shots.has(file)) throw new Error(`no picture ${file}`)
      return readPng(fs.readFileSync(shots.get(file)))
    })
    return states.map((state, i) => {
      const at = onScreen(spot(i), FROM, LOOK, a)
      const [x, y] = [coarse(a, at), coarse(b, at)]
      return { state, picture: name, column: i % COLUMNS + 1, row: Math.floor(i / COLUMNS) + 1, at, a, b, score: x.reduce((n, v, j) => n + Math.abs(v - y[j]), 0) / x.length }
    })
  }).sort((p, q) => wet(p) - wet(q) || q.score - p.score)
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(path.join(out, 'scores.tsv'), all.map(c => [c.score.toFixed(1), c.picture, `column ${c.column}, row ${c.row} from below`, c.state].join('\t')).join('\n') + '\n')
  const worst = all.slice(0, Number(values.most))
  const wide = 6
  const sheet = { width: wide * (TILE * 2 + 8), height: Math.ceil(worst.length / wide) * (TILE + 8) }
  sheet.at = Buffer.alloc(sheet.width * sheet.height * 3, 255)
  for (const [i, c] of worst.entries()) {
    const [left, top] = [i % wide * (TILE * 2 + 8), Math.floor(i / wide) * (TILE + 8)]
    paste(sheet, c.a, c.at, left, top)
    paste(sheet, c.b, c.at, left + TILE, top)
  }
  fs.writeFileSync(path.join(out, 'worst.png'), writePng(sheet))
  const middle = all[Math.floor(all.length / 2)].score
  process.stdout.write(`${version}: ${all.length} blocks, half of them within ${middle.toFixed(1)} of 255\n`)
  for (const [i, c] of worst.entries()) process.stdout.write(`${String(i + 1).padStart(3)} ${c.score.toFixed(1).padStart(5)} ${c.state}\n`)
  return 0
})
