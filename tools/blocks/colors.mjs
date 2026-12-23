#!/usr/bin/env node
// How far the color of each stand-in is from the block's own, for whoever chooses one in `tools/datagen/mappings/fallbacks.txt`.
// The packs give stairs, slabs, walls and doors no look of their own, so everybody sees that color.
//
//   node tools/blocks/colors.mjs                          # every block that is 25 off or more somewhere, the worst first
//   node tools/blocks/colors.mjs '_wool_stairs$'          # these, on each version, and the five best others for them
//   node tools/blocks/colors.mjs --clients 47,754 --least 15
//
// The color is the mean of the textures of the block's first model, from the client of 26.4.1, which is fetched from Mojang once
// (tools/textures/jar.js). The distance is the one of CIE 1976 between two colors: 2 can just be told apart, 10 is another shade
// and 40 another color. A plant's green comes from the biome, so what the game colors by itself is left out.
import { parseArgs } from 'node:util'
import { readPng } from '../../tests/harness/lib/real-client/picture.js'
import { gameVersionOf, toProtocol } from '../../tests/harness/lib/versions.js'
import { blocks, stateOf } from '../textures/data.js'
import { fetchJar, VERSION } from '../textures/jar.js'
import { above, below } from '../textures/mappings.js'
import { shownOn } from '../textures/shown.js'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    clients: { type: 'string', default: '47,110,340,404,498,578,754,758,763,767,772,776' },
    least: { type: 'string', default: '25' }
  }
})
const clients = values.clients.split(',').map(toProtocol)
const jar = await fetchJar(VERSION)
const short = name => name.replace(/^minecraft:/, '')

/** The mean of the pixels of a texture that can be seen, or null. An animation counts by its first picture. */
const means = new Map()
function mean (texture) {
  const file = `textures/${short(texture)}.png`
  if (!means.has(file)) {
    const sum = [0, 0, 0, 0]
    if (jar.has(file)) {
      const { width, height, at, clear } = readPng(jar.read(file))
      for (let i = 0; i < width * Math.min(width, height); i++) {
        if (clear[i]) continue
        for (let c = 0; c < 3; c++) sum[c] += at[i * 3 + c]
        sum[3]++
      }
    }
    means.set(file, sum[3] ? sum.slice(0, 3).map(s => s / sum[3]) : null)
  }
  return means.get(file)
}

/** The color of a block in CIE L*a*b*, or null if it has no model or the game colors it. */
const colors = new Map()
function color (name) {
  if (colors.has(name)) return colors.get(name)
  colors.set(name, null)
  const file = `blockstates/${name}.json`
  if (!jar.has(file)) return null
  const { variants, multipart } = jar.json(file)
  const first = [variants ? Object.values(variants)[0] : multipart[0].apply].flat()[0]
  const textures = {}
  let tinted = false
  for (let model = first.model; model;) {
    const at = `models/${short(model)}.json`
    if (!jar.has(at)) break
    const json = jar.json(at)
    for (const [key, value] of Object.entries(json.textures ?? {})) textures[key] ??= value.sprite ?? value.texture ?? value
    tinted ||= (json.elements ?? []).some(e => Object.values(e.faces).some(f => f.tintindex !== undefined))
    model = json.parent
  }
  const all = Object.entries(textures).filter(([key, value]) => key !== 'particle' && !value.startsWith('#')).map(([, value]) => mean(value)).filter(Boolean)
  if (all.length && !tinted) colors.set(name, lab([0, 1, 2].map(c => all.reduce((n, m) => n + m[c], 0) / all.length)))
  return colors.get(name)
}

function lab (rgb) {
  const [r, g, b] = rgb.map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  const f = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116
  const [x, y, z] = [(0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, 0.2126 * r + 0.7152 * g + 0.0722 * b, (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883].map(f)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

const apart = (a, b) => { const [x, y] = [color(a), color(b)]; return x && y ? Math.hypot(...x.map((v, i) => v - y[i])) : null }

/** What `name` is on each client, as the name it has in 26.4, and whether the pack shows it as itself there. */
const seen = new Map(clients.map(protocol => {
  const [down, up, own] = [below(protocol), above(protocol), new Set(shownOn(protocol).looks.map(l => l[0]))]
  return [protocol, name => {
    const state = blocks.get(name).defaultState
    const there = up[down[state]]
    return { as: there >= 0 ? stateOf(there)[0] : null, own: own.has(state) }
  }]
}))
const KINDS = ['stairs', 'slab', 'wall', 'fence_gate', 'fence', 'trapdoor', 'door', 'button', 'pressure_plate', 'carpet', 'log', 'wood']
const kind = name => KINDS.find(k => name.endsWith(`_${k}`)) ?? (blocks.get(name).boundingBox === 'block' ? 'block' : 'other')

const lines = []
for (const name of blocks.keys()) {
  if (positionals.length ? !positionals.some(p => new RegExp(p).test(name)) : name.startsWith('waxed_')) continue
  if (!color(name)) continue
  const there = clients.map(p => ({ p, ...seen.get(p)(name) })).filter(t => t.as && t.as !== name && !t.own)
  const off = there.map(t => apart(name, t.as) ?? 0)
  if (!there.length || Math.max(...off) < (positionals.length ? 0 : Number(values.least))) continue
  lines.push({ name, worst: Math.max(...off), there, off })
}
lines.sort((a, b) => b.worst - a.worst)
for (const { name, there, off } of lines) {
  // Versions next to each other that see the same are one entry.
  const runs = []
  there.forEach((t, i) => {
    const last = runs.at(-1)
    if (last?.as === t.as) last.to = t.p
    else runs.push({ as: t.as, off: off[i], from: t.p, to: t.p })
  })
  console.log(`${name}: ${runs.map(r => `${r.as} ${Math.round(r.off)} (${gameVersionOf(r.from)}${r.to === r.from ? '' : ` to ${gameVersionOf(r.to)}`})`).join(', ')}`)
  if (!positionals.length) continue
  // One stand-in goes for every version below the one that lacks the block, so it is judged on all of them.
  const newest = there.at(-1).p
  const others = [...blocks.keys()].filter(o => kind(o) === kind(name) && !o.startsWith('waxed_') && color(o) && seen.get(newest)(o).as === o)
    .map(o => { const each = there.map(t => apart(name, seen.get(t.p)(o).as ?? '')); return { o, each, all: each.reduce((n, e) => n + (e ?? 99), 0) / each.length } })
    .sort((a, b) => a.all - b.all).slice(0, 5)
  for (const { o, each, all } of others) console.log(`  ${Math.round(all)} ${o}: ${each.map(e => e === null ? '-' : Math.round(e)).join(' ')}`)
}
if (!positionals.length) console.log(`${lines.length} blocks are ${values.least} off or more on some version`)
