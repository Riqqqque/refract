// Every picture in assets/brand. Each one sits on a single pixel grid.
import fs from 'node:fs'
import { Canvas, document, mix, place, text } from './pixel.js'
import { BANDS, GLASS, INK, PANEL, SMALL, SMALL_COLORS, WHITE, mark, prism, wordmark } from './prism.js'

export const SERVER = '26.4.1'
export const CLIENTS = ['1.8', '1.12.2', '1.16.5', '1.21.4']
const TAGLINE = 'Many versions. One server.'
const ON_BAND = [INK, INK, INK, WHITE]
const SOFT = BANDS[1]

// Protocols, newest first, from the generated compatibility table. `passed` is about the bots, which the protocols picture speaks of.
const PROTOCOLS = fs.readFileSync(new URL('../../docs/COMPATIBILITY.md', import.meta.url), 'utf8')
  .split('\n').map(line => line.match(/^\| ([\d.]+)(?: to ([\d.]+))? \| (\d+) \| ([^|]+) \|/)).filter(Boolean)
  .map(([, first, last, id, bots]) => ({ first, last: last ?? first, id: Number(id), passed: bots === '✅' }))
const release = v => v.split('.').map(Number)
const between = (v, lo, hi) => {
  const order = (a, b) => [0, 1, 2].map(i => (a[i] ?? 0) - (b[i] ?? 0)).find(Boolean) ?? 0
  return order(release(v), release(lo)) >= 0 && order(release(v), release(hi)) <= 0
}
/** How many version steps lie between a client and the server. */
export const steps = version => {
  const at = PROTOCOLS.findIndex(p => between(version, p.first, p.last))
  if (at < 0) throw new Error(`No protocol for ${version}`)
  return at - PROTOCOLS.findIndex(p => p.first === SERVER)
}

// Four players on an 8 x 8 grid, one per client version.
const FACES = [
  [['hhhhhhhh', 'hhhhhhhh', 'hbbhbbbh', 'bffffffb', 'fwkffkwf', 'ffffffff', 'ffsmmsff', 'sffffffs'], { h: '#7A3B22', b: '#5C2A17', f: '#FFCFA3', s: '#E8AC7E', m: '#B4694A' }],
  [['bbbbbbbb', 'bhbbbbhb', 'bbffffbb', 'bffffffb', 'fwkffkwf', 'ffffffff', 'fbbmmbbf', 'sbbbbbbs'], { h: '#5B3A2E', b: '#24140F', f: '#B87750', s: '#96593A', m: '#6E3A28' }],
  [['hhhhhhhh', 'hhhhhhhh', 'hhhhhbbh', 'hbbffffh', 'hwkffkwh', 'hffffffh', 'bffmmffb', 'bsffffsb'], { h: '#C9A46A', b: '#A37F48', f: '#F2B78A', s: '#D8966A', m: '#A85F42' }],
  [['hhhhhhhh', 'hbbbbbbh', 'bbbbbbbb', 'bffbbffb', 'fwkffkwf', 'ffffffff', 'fffmmfff', 'ssffffss'], { h: '#3B3632', b: '#221E1B', f: '#8D5A3B', s: '#744529', m: '#5A2E1C' }]
]
export function player (canvas, i, x, y) {
  canvas.sprite(FACES[i][0], { ...FACES[i][1], k: '#1A1614', w: WHITE }, x, y)
}

function banner () {
  const c = new Canvas(128, 32, INK)
  prism(c, { cx: 80, top: 2, rows: 28, beam: { y: 19, size: 4 }, exit: { x: 105, y: 16, size: 7 } })
  wordmark(c, 6, 4)
  return document(1280, 320, `Refract. ${TAGLINE}`, c.svg(10) + text(TAGLINE, 60, 280, 2, WHITE) +
    CLIENTS.map((v, i) => text(v, 1165, 77 + 70 * i, 3, ON_BAND[i], 'middle')).join(''))
}

const everyone = `Refract. Minecraft ${CLIENTS.slice(0, -1).join(', ')} and ${CLIENTS.at(-1)} on one ${SERVER} server.`
function social () {
  const c = new Canvas(128, 64, INK)
  prism(c, { cx: 71, top: 17, rows: 42, beam: { y: 41, size: 5 }, exit: { x: 100, y: 33, size: 14 }, edge: 3 })
  wordmark(c, 7, 7)
  CLIENTS.forEach((_, i) => player(c, i, 116, 8 + 14 * i))
  return document(1280, 640, everyone, c.svg(10) + text(`${SERVER} server`, 70, 524, 3, WHITE) +
    CLIENTS.map((v, i) => text(v, 1140, 150 + 140 * i, 4, ON_BAND[i], 'end')).join(''))
}

export const SCENE = { cx: 71, top: 21, rows: 46, beam: { y: 47, size: 5 }, exit: { x: 100, y: 36, size: 14 }, edge: 3 }
/** The first gallery image, and every frame of the animation, which moves its parts. */
export function versions (frame = {}) {
  const { light, reach, shown, letters, tagline = true, server = true, clients = CLIENTS.map(() => 0), extra } = frame
  const c = new Canvas(128, 72, INK)
  if (shown !== 0) prism(c, { ...SCENE, light, reach, shown })
  else c.box(0, 47, light ?? 0, 5, WHITE)
  wordmark(c, 7, 8, WHITE, letters)
  clients.forEach((lift, i) => lift !== null && player(c, i, 116, 11 + 14 * i - lift))
  const over = extra?.(c) ?? ''
  return document(1920, 1080, everyone, c.svg(15) + (tagline ? text(TAGLINE, 105, 390, 3, WHITE) : '') + (server ? text(`${SERVER} server`, 105, 860, 3, WHITE) : '') +
    CLIENTS.map((v, i) => clients[i] === null ? '' : text(v, 1695, 262 + 210 * i, 5, ON_BAND[i], 'end')).join('') + over)
}

function install () {
  const c = new Canvas(128, 72, INK)
  // the folder's back, the file, then the folder's front
  c.box(72, 27, 18, 5, BANDS[3])
  c.box(72, 31, 48, 35, BANDS[3])
  c.box(74, 33, 44, 2, mix(BANDS[3], INK, 0.35))
  c.box(84, 8, 19, 40, WHITE)
  c.box(103, 13, 5, 35, WHITE)
  for (let i = 0; i < 5; i++) c.box(103, 8 + i, i + 1, 1, BANDS[1])
  c.box(86, 16, 20, 20, INK)
  c.sprite(SMALL, SMALL_COLORS, 88, 18)
  c.box(69, 43, 54, 23, BANDS[2])
  c.box(69, 43, 54, 1, BANDS[1])
  c.box(69, 65, 54, 1, mix(BANDS[2], INK, 0.3))
  const list = ['Stop Calcite.', 'Add refract.calcite.', 'Restart.']
  list.forEach((_, i) => c.box(7, 32 + 8 * i, 6, 6, BANDS[3]))
  return document(1920, 1080, 'Install Refract: stop Calcite, put refract.calcite in plugins/ and restart.', c.svg(15) +
    text('One file', 105, 240, 8, WHITE) + text('in plugins/', 105, 396, 8, WHITE) +
    list.map((v, i) => text(`${i + 1}`, 150, 548 + 120 * i, 3, WHITE, 'middle') + text(v, 225, 555 + 120 * i, 4, WHITE)).join('') +
    text('No extra port. No client mod.', 105, 960, 3, SOFT) +
    text('plugins/', 1440, 860, 7, INK, 'middle'))
}

function protocols () {
  const families = new Map()
  for (const { first, passed } of [...PROTOCOLS].reverse()) {
    const name = first.startsWith('1.') ? first.split('.').slice(0, 2).join('.') : first
    families.set(name, [...families.get(name) ?? [], passed])
  }
  if (!PROTOCOLS.every(p => p.passed)) throw new Error('A protocol has not passed every check. Reword the protocols picture.')
  const c = new Canvas(128, 72, INK)
  const newest = [['1.12', 0], ['1.16', 1], ['1.20', 2], ['26.4', 3]]
  const labels = [...families].map(([name, list], i) => {
    const x = 7 + 6 * i + (name === SERVER ? 2 : 0)
    const color = name === SERVER ? WHITE : BANDS[newest.find(([last]) => between(name, '1.8', last))[1]]
    list.forEach((_, n) => c.box(x, 55 - 4 * n, 5, 3, color))
    return text(name, 15 * x + 37, 915, 2, name === SERVER ? WHITE : SOFT, 'middle')
  })
  return document(1920, 1080, `Refract covers ${PROTOCOLS.length} Java protocols from 1.8 to ${SERVER}.`, c.svg(15) +
    text(`1.8 to ${SERVER}`, 105, 240, 8, WHITE) + text(`${PROTOCOLS.length} protocols. One ${SERVER} server.`, 105, 345, 4, SOFT) + labels.join('') +
    text('Every block is one protocol. Each has passed 18 offline gameplay tests', 105, 990, 2, WHITE) +
    text(`and a local online login test on Calcite ${SERVER}.`, 105, 1035, 2, WHITE))
}

// Original 12 x 12 block faces: a base colour, a lighter top edge and hand-placed marks.
const BLOCKS = {
  Deepslate: [['aaaabbbbaaaa', 'bbbbbccbbbbb', 'aaccaaaabbaa', 'bbbbbbaaaaab', 'aabbaaaaccaa', 'bbaaabbbbbba', 'aaaaccaaabbb', 'bccbbbbaaaaa', 'aabbaaaabbcc', 'bbbaaccbbbaa', 'aaaabbbaaabb', 'ccbbbbaaccbb'], { a: '#3B4146', b: '#4A5157', c: '#2B3034' }],
  Stone: [['aaaaaabbaaaa', 'abbaaaaaaaca', 'aaaaaccaaaaa', 'aaaaaaaaabba', 'accaabbaaaaa', 'aaaaaaaaaaaa', 'aabbaaaaccaa', 'aaaaaaaaaaab', 'baaaccaaabba', 'aaaaaaaaaaaa', 'accaaabbaaca', 'aaaaaaaaaaaa'], { a: '#8E9599', b: '#A3AAAE', c: '#7A8185' }],
  'Copper block': [['bbbbbbbbbbbb', 'baaaaaaaaaac', 'baaabbaaaaac', 'baaaaaaaaaac', 'baaaaaaabbac', 'baaaaaaaaaac', 'babbaaaaaaac', 'baaaaaaaaaac', 'baaaaabbaaac', 'baaaaaaaaaac', 'baaaaaaaaaac', 'cccccccccccc'], { a: '#C06F4C', b: '#DB9270', c: '#97502F' }],
  'Iron block': [['bbbbbbbbbbbb', 'aaaaaaaaaaaa', 'aaaaaaaaaaaa', 'cccccccccccc', 'bbbbbbbbbbbb', 'aaaaaaaaaaaa', 'aaaaaaaaaaaa', 'cccccccccccc', 'bbbbbbbbbbbb', 'aaaaaaaaaaaa', 'aaaaaaaaaaaa', 'cccccccccccc'], { a: '#DCE1E3', b: '#F3F6F7', c: '#B9C1C5' }]
}

/** A slice of the overworld, one row per 32/3 blocks, from Y -64 up. `rows` cuts the sky. */
function slice (c, x, bottom, rows) {
  const ridge = [13, 14, 16, 19, 23, 27, 30, 32, 31, 28, 25, 23, 20, 18, 17, 15, 14, 13]
  ridge.forEach((height, i) => {
    for (let r = 0; r < rows; r++) {
      const color = r >= height ? GLASS.mid : r < 6 ? '#3B4146' : height > 24 && r > height - 5 ? WHITE : r === height - 1 ? BANDS[1] : '#8E9599'
      c.put(x + i, bottom - r, color)
    }
  })
}

function limits () {
  const c = new Canvas(128, 72, INK)
  slice(c, 14, 62, 36)
  slice(c, 40, 62, 24)
  for (let i = 0; i < 18; i += 3) for (const y of [27, 32]) c.box(40 + i, y, 2, 1, GLASS.mid)
  for (const y of [28, 30]) { c.put(40, y, GLASS.mid); c.put(57, y, GLASS.mid) }
  const swaps = [['Deepslate', 'Stone'], ['Copper block', 'Iron block']]
  swaps.forEach((pair, i) => pair.forEach((name, j) => {
    c.sprite(BLOCKS[name][0], BLOCKS[name][1], 77 + 26 * j, 26 + 20 * i)
    if (!j) c.sprite(['...a...', '...aa..', 'aaaaaa.', 'aaaaaaa', 'aaaaaa.', '...aa..', '...a...'], { a: BANDS[2] }, 93, 29 + 20 * i)
  }))
  return document(1920, 1080, 'Older clients see less: blocks above Y 191 are missing through 1.16.5, and newer blocks get stand-ins.', c.svg(15) +
    text('What older clients see', 105, 225, 7, WHITE) +
    text('World height', 210, 345, 3, SOFT) + text('Blocks on 1.8', 1155, 345, 3, SOFT) +
    text('Y 319', 195, 435, 2, SOFT, 'end') + text('Y 191', 195, 615, 2, SOFT, 'end') + text('Y -64', 195, 945, 2, SOFT, 'end') +
    text('not shown', 735, 473, 2, SOFT, 'middle') +
    text('1.17 and newer', 345, 1000, 2, WHITE, 'middle') + text('1.16.5 and older', 735, 1000, 2, WHITE, 'middle') +
    swaps.map((pair, i) => pair.map((name, j) => text(name, 1245 + 390 * j, 612 + 300 * i, 2, WHITE, 'middle')).join('')).join('') +
    text('From 1.14 on many look as they are.', 1155, 1000, 2, SOFT))
}

function debug () {
  const c = new Canvas(128, 72, INK)
  c.box(7, 23, 114, 15, PANEL)
  c.box(7, 23, 1, 15, BANDS[2])
  c.box(7, 41, 114, 24, PANEL)
  c.box(7, 41, 1, 24, BANDS[2])
  const log = [
    ['trace RefractBot C>S play block_dig 0x07 10B => block_dig 0x29 11B', WHITE],
    ['trace RefractBot S>C play block_change 0x09 9B => block_change 0x23 9B', WHITE],
    ['debug summary for RefractBot, 1.8.9 (protocol 47): 8 packets forwarded,', WHITE],
    ['399 translated, 5969 handler runs, 0 lost to faults, 41 dropped by steps', WHITE]
  ]
  return document(1920, 1080, 'Debug mode: two settings in config.toml, and the packets of one player in the server log.', c.svg(15) +
    text('Debug mode', 105, 225, 8, WHITE) + text("See what happened to a player's packets.", 105, 310, 3, SOFT) +
    text('plugins/refract/config.toml', 150, 405, 2, SOFT) + text('debug = true', 150, 475, 3, WHITE) + text('trace = true', 150, 545, 3, WHITE) +
    text('logs/latest.log', 150, 675, 2, SOFT) + log.map(([line, color], i) => text(line, 150, 740 + 65 * i, 2, color)).join(''))
}

function howItWorks () {
  const c = new Canvas(160, 68, INK)
  const right = 130
  const lanes = CLIENTS.map((v, i) => {
    const n = steps(v)
    const x = right - 2 * n
    const y = 4 + 14 * i
    player(c, i, x - 10, y + 2)
    for (let s = 0; s < n; s++) {
      c.box(x + 2 * s, y + 5, 1, 6, BANDS[i])
      c.box(x + 2 * s + 1, y + 5, 1, 6, mix(BANDS[i], INK, i === 3 ? 0.3 : 0.18))
    }
    return text(v, 8 * x - 96, 8 * y + 62, 2, WHITE, 'end') + text(`${n} steps`, 8 * right - 8, 8 * y + 28, 2, SOFT, 'end')
  })
  c.box(right, 5, 26, 52, WHITE)
  for (let i = 0; i < 3; i++) {
    c.box(right + 3, 9 + 6 * i, 20, 4, INK)
    c.box(right + 5, 10 + 6 * i, 2, 2, BANDS[2])
    c.box(right + 14, 10 + 6 * i, 7, 1, GLASS.mid)
  }
  return document(1280, 544, `How Refract translates. ${CLIENTS.map(v => `A ${v} client passes ${steps(v)} steps`).join('. ')}.`, c.svg(8) + lanes.join('') +
    text('Calcite', 8 * right + 104, 330, 2, INK, 'middle') + text(SERVER, 8 * right + 104, 385, 3, INK, 'middle') +
    text('Each stripe is one step to the next protocol.', 8 * right - 8, 516, 2, SOFT, 'end'))
}

function icon () {
  const c = new Canvas(32, 32, INK)
  mark(c)
  return document(512, 512, 'Refract', c.paths(), '0 0 32 32')
}
function smallIcon () {
  const c = new Canvas(16, 16, INK)
  c.sprite(SMALL, SMALL_COLORS)
  return document(16, 16, 'Refract', c.paths())
}
function avatar () { // everything that matters stays inside the circle Discord and GitHub cut
  const c = new Canvas(48, 48, INK)
  prism(c, { cx: 23, top: 9, rows: 28, beam: { y: 25, size: 4 }, exit: { x: 42, y: 22, size: 5 } })
  return document(960, 960, 'Refract', c.paths(), '0 0 48 48')
}
function transparentMark (on) {
  const c = new Canvas(32, 32)
  mark(c, on)
  return document(512, 512, 'Refract', `<g>${c.paths()}</g>`, '0 0 32 32')
}
function lockup (on) {
  const m = new Canvas(32, 32)
  const w = new Canvas(55, 12)
  mark(m, on)
  wordmark(w, 0, 0, on === 'light' ? INK : WHITE)
  return document(844, 256, 'Refract', place(m.paths(), 32, 32, 6) + place(w.paths(), 262, 68, 10))
}

export function releaseCard (version) {
  const c = new Canvas(128, 64, INK)
  prism(c, { cx: 80, top: 9, rows: 46, beam: { y: 32, size: 5 }, exit: { x: 109, y: 28, size: 12 }, edge: 3 })
  wordmark(c, 7, 9)
  return document(1280, 640, `Refract ${version} for Calcite ${SERVER}`, c.svg(10) + text(version, 70, 525, 7, WHITE) + text(`for Calcite ${SERVER}`, 70, 585, 2, SOFT))
}

/** File name, drawing and the widths to export as PNG. A width other than the first gets a suffix. */
export const PICTURES = {
  banner: [banner, 2560],
  'social-preview': [social, 1280],
  'gallery-1-versions': [versions, 1920],
  'gallery-2-install': [install, 1920],
  'gallery-3-protocols': [protocols, 1920],
  'gallery-4-older-clients': [limits, 1920],
  'gallery-5-debug': [debug, 1920],
  'how-it-works': [howItWorks],
  icon: [icon, 512, 128, 64, 32],
  'icon-16': [smallIcon, 16],
  avatar: [avatar, 960],
  'mark-dark': [() => transparentMark('dark'), 512],
  'mark-light': [() => transparentMark('light'), 512],
  'lockup-dark': [() => lockup('dark'), 844],
  'lockup-light': [() => lockup('light'), 844]
}
