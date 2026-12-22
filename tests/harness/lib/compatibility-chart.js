// The picture on the README: how much of the server's version each family of versions gets, from the same rows as the short table.
import fs from 'node:fs'
import path from 'node:path'
import { repoRoot } from './paths.js'
import { COLOURS, colourOf, percent } from './how-much.js'
import { mix, place, rect, text, textWidth } from '../../../tools/brand/pixel.js'

// The background and lettering of assets/brand.
const ink = '#10171A'
const white = '#FFFFFF'
const ice = '#A6CFDB'
const line = '#2F505C'
// Any two of these stay apart for people who don't see red or green, and all of them on `ink`.
const FILLS = { green: '#5BC08A', yellow: '#F0C541', orange: '#E8823A', red: '#C23B4E' }

const COLUMNS = [['blocks', 'Blocks'], ['items', 'Items'], ['mobs', 'Mobs'], ['sounds', 'Sounds'], ['use', 'Use']]
const WIDTH = 880
const EDGE = 28
const LEFT = 234 // of the first column
const CELL = { width: 116, height: 42, gap: 4, bar: 9 }
const TOP = 196 // of the first row
/** Where a column starts. The last one says something else than the four before it, so it stands a little apart. */
const column = i => LEFT + i * (CELL.width + CELL.gap) + (i === COLUMNS.length - 1 ? 14 : 0)
const middle = (from, to = from) => (column(from) + column(to) + CELL.width) / 2

/** A number on a dark shade of its colour, over a bar that is as long as the number says. So it reads without colour too. */
function field (x, y, value) {
  if (!value) return rect(x, y, CELL.width, CELL.height, '#1A262B') + text('?', x + CELL.width / 2, y + 32, 1.5, ice, 'middle')
  const fill = FILLS[colourOf(value)[0]]
  const base = y + CELL.height - CELL.bar
  return rect(x, y, CELL.width, CELL.height, mix(ink, fill, 0.32)) +
    rect(x, base, Math.round(CELL.width * value.count / value.of), CELL.bar, fill) +
    text(`${percent(value)} %`, x + CELL.width / 2, y + 27.5, 1.5, white, 'middle')
}

/** What the picture says, for who can't see it. */
const told = rows => rows.map(r => `${r.name}: ${COLUMNS.map(([key, name]) => `${name.toLowerCase()} ${r[key] ? percent(r[key]) + ' %' : 'not counted'}`).join(', ')}.`).join(' ')

/** `rows` are those of `familyRows`, `passed` how many of `all` protocols join and play. */
export function chart (rows, passed, all) {
  const mark = fs.readFileSync(path.join(repoRoot(), 'assets/brand/mark-dark.svg'), 'utf8').match(/<g>[^]*<\/g>/)[0]
  const bottom = TOP + rows.length * (CELL.height + CELL.gap)
  const height = bottom + 128
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="title description">`,
    '<title id="title">How much of Minecraft 26.4.1 each version gets with Refract</title>',
    `<desc id="description">${told(rows)} A low number means that much looks, sounds or works differently, not that it doesn't work.</desc>`,
    rect(0, 0, WIDTH, height, ink),
    place(mark, EDGE, 14, 3),
    text('How much of 26.4.1 you get', 142, 60, 2.5, white),
    text(passed === all ? 'Every version from 1.8 to 26.4.1 joins and plays' : `${passed} of ${all} protocols join and play`, 142, 97, 1.5, ice),
    text('Looks or sounds like itself', middle(0, 3), 140, 1.25, ice, 'middle'),
    rect(column(0), 149, column(3) + CELL.width - column(0), 2, line),
    text('Works alike', middle(4), 140, 1.25, ice, 'middle'),
    rect(column(4), 149, CELL.width, 2, line),
    text('Your version', EDGE, 183, 1.5, white)
  ]
  COLUMNS.forEach(([, name], i) => svg.push(text(name, middle(i), 183, 1.5, white, 'middle')))
  rows.forEach((row, i) => {
    const y = TOP + i * (CELL.height + CELL.gap)
    svg.push(text(row.name, EDGE, y + 27.5, 1.5, white))
    COLUMNS.forEach(([key], j) => svg.push(field(column(j), y, row[key])))
  })
  let x = EDGE
  COLOURS.forEach(([name, from], i) => {
    const label = i === 0 ? `${from} % or more` : i === COLOURS.length - 1 ? `under ${COLOURS[i - 1][1]} %` : `${from} to ${COLOURS[i - 1][1] - 1} %`
    svg.push(rect(x, bottom + 17, 22, 22, FILLS[name]), text(label, x + 30, bottom + 39, 1.5, white))
    x += 30 + textWidth(label, 1.5) + 18
  })
  svg.push(text('Red means it looks or sounds different, not broken.', EDGE, bottom + 76, 1.5, white))
  svg.push(text('With the texture pack on. ? means not counted.', EDGE, bottom + 108, 1.25, ice))
  return svg.join('\n') + '\n</svg>\n'
}
