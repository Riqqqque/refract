import { setTimeout as sleep } from 'node:timers/promises'
import fs from 'node:fs'
import path from 'node:path'
import { startCalcite } from '../lib/backend.js'
import { runBot } from '../lib/bot.js'
import { runModernBot } from '../lib/modern-bot.js'
import { consoleLiftFor, translationFaults } from '../lib/e2e.js'
import { ownTemp } from '../lib/own-temp.js'
import { portsFor } from '../lib/ports.js'
import { blocks, biomes, animals, installGallery, auditGallery, blockName, mobName } from '../lib/gallery.js'
import { PROTOCOLS, toProtocol, gameVersionOf } from '../lib/versions.js'

const [plugin, output, task, ...clients] = process.argv.slice(2)
if (!task) throw new Error('usage: gallery.js plugin.calcite output-dir task [clients ...]')
const protocols = clients.length ? clients.map(toProtocol) : [...PROTOCOLS].reverse()
fs.mkdirSync(output, { recursive: true })
ownTemp()
const port = portsFor(task).backend
const server = await startCalcite({
  plugin, port, gamemode: 'creative', copyLogTo: path.join(output, 'backend.log'),
  properties: { 'pause-when-empty-seconds': 0 }
})

function sample ({ bot, world, consoleLift, protocol }) {
  const pos = p => bot.entity.position.clone().set(p.x, p.y + consoleLift, p.z)
  const block = p => {
    if (!bot) return world.block(p)
    const location = pos(p)
    const found = bot.blockAt(location, false)
    if (found) return found.name || blockName(protocol, bot.world.getBlockType(location))
  }
  const biome = p => {
    if (!bot) {
      const column = world.columns.get([p.x >> 4, p.z >> 4].join(','))
      return world.biomes?.[column?.biome(p.x, p.y - world.minY, p.z)]
    }
    if (!bot.world.getColumnAt(pos(p))) return
    const id = bot.world.getBiome(pos(p))
    return bot.registry.biomes[id]?.name || ('#' + id)
  }
  const mobs = bot
    ? Object.values(bot.entities).filter(e => e !== bot.entity).map(e => ({ name: mobName(protocol, e), ...e.position }))
    : [...world.mobs.values()].map(e => ({ name: e.kind?.name, x: e.x, y: e.y, z: e.z }))
  const mob = p => mobs.find(e =>
    Math.abs(e.x - p.x - 0.5) < 3 && Math.abs(e.z - p.z - 0.5) < 3 &&
    Math.abs(e.y - (consoleLift ?? 0) - p.y) < 5)?.name
  return { block, biome, mob }
}

async function inspectWorld (ctx) {
  const until = Date.now() + 12000
  const read = (list, get) => Object.fromEntries(list.map(p => [p.name, get(p) ?? null]))
  do {
    await sleep(100)
    const { block, biome, mob } = sample(ctx)
    const ready = block({ x: 256, y: -42, z: 256 }) === 'sea_lantern'
    if (Date.now() < until && (!ready || !animals.every(mob) || !blocks.every(block))) continue
    return { ready, blocks: read(blocks, block), biomes: read(biomes, biome), animals: read(animals, mob) }
  } while (true)
}

const summary = []
try {
  if (!server.proc.lines.some(l => /Loaded plugin refract /.test(l))) throw new Error('Refract failed to load')
  server.command('gamerule minecraft:random_tick_speed 0')
  server.command('gamerule minecraft:spawn_mobs false')
  await installGallery(server)
  server.command('gamerule minecraft:respawn_radius 0')
  server.command('setworldspawn 256 -41 256')
  for (const version of protocols) {
    const run = version >= 776 ? runModernBot : runBot
    const report = await run({
      version, port, console: server.command, consoleLift: consoleLiftFor('calcite', version),
      stages: ['login', 'spawn', 'chunks', 'gallery', 'leave'],
      inspectWorld: ctx => inspectWorld({ ...ctx, protocol: version })
    })
    const seen = report.stages.find(s => s.name === 'gallery')?.detail
    const audit = auditGallery(version, seen)
    const ok = report.ok && !audit.issues.length
    const entry = { protocol: version, version: gameVersionOf(version), ok, ...audit }
    summary.push(entry)
    fs.writeFileSync(path.join(output, version + '.json'), JSON.stringify({ ...report, ok, audit }, null, 2))
    console.log(version, entry.version, ok ? 'PASS' : 'FAIL', audit.counts, audit.issues[0] ?? report.stages.find(s => !s.ok)?.error ?? '')
  }
} finally {
  await server.stop()
}
const faults = translationFaults(fs.readFileSync(path.join(output, 'backend.log'), 'utf8'))
fs.writeFileSync(path.join(output, 'summary.json'), JSON.stringify({ summary, faults }, null, 2))
if (faults.length) console.error(faults[0])
if (summary.some(r => !r.ok) || faults.length) process.exitCode = 1
