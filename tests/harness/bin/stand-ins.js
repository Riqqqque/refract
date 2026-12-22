// What every block and item of the newest version is shown as on every client, and what a change to the
// rules changes: docs/dev/TESTING.md, "Every item".
import fs from 'node:fs'
import { blockIndex } from '../lib/accuracy.js'
import { encodeVarInt, framePacket, readVarInt, splitFrames } from '../lib/framing.js'
import { grouped, versions } from '../lib/item-report.js'
import { stacks, sweep } from '../lib/item-sweep.js'
import { packetTable } from '../lib/protocol.js'
import { targetData } from '../lib/registry-audit.js'
import { translate } from '../lib/sweep.js'
import { loadVersion, PROTOCOLS } from '../lib/versions.js'

const args = process.argv.slice(2)
const option = name => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1] }
const [out, compare] = [option('--out'), option('--compare')]
const [xlate] = args
if (!xlate || !(out || compare)) throw new Error('usage: stand-ins.js path/to/xlate [--out list.json] [--compare older-list.json]')

const server = loadVersion(779)
const blocks = targetData(server).blockRows
const update = packetTable(server, 'play', 'toClient').byName.get('block_change')
const stream = Buffer.concat(blocks.map((block, x) => {
  const position = Buffer.alloc(8)
  position.writeBigUInt64BE((BigInt(x) << 38n) | 20n)
  return framePacket(update, Buffer.concat([position, encodeVarInt(block.defaultState)]))
}))

const now = {}
for (const protocol of PROTOCOLS.filter(p => p !== 779)) {
  const version = loadVersion(protocol)
  const { states } = blockIndex(protocol, targetData(version).blockRows)
  const packet = packetTable(version, 'play', 'toClient').byName.get('block_change')
  const shown = { block: {}, item: {} }
  for (const p of splitFrames(translate(xlate, protocol, stream))) {
    if (p.id !== packet) continue
    const x = Number(p.payload.readBigUInt64BE(p.idSize) >> 38n)
    shown.block[blocks[x].name] = states.get(readVarInt(p.payload, p.idSize + 8).value)?.name ?? '?'
  }
  for (const [item, row] of (await sweep(xlate, protocol, stacks(['plain']))).rows) shown.item[item] = row.shown
  now[protocol] = shown
}
if (out) fs.writeFileSync(out, JSON.stringify(now))
if (compare) {
  const before = JSON.parse(fs.readFileSync(compare))
  const lines = ['| Version | Blocks changed | Items changed |', '|---|---|---|']
  const changed = { block: new Map(), item: new Map() }
  for (const protocol of Object.keys(now)) {
    const counts = { block: 0, item: 0 }
    for (const sort of ['block', 'item']) {
      for (const [name, shown] of Object.entries(now[protocol][sort])) {
        const was = before[protocol][sort][name]
        if (was === shown) continue
        counts[sort]++
        const key = `${name}\n${was}\n${shown}`
        if (!changed[sort].has(key)) changed[sort].set(key, [])
        changed[sort].get(key).push(Number(protocol))
      }
    }
    lines.push(`| ${versions([Number(protocol)])} | ${counts.block} | ${counts.item} |`)
  }
  for (const sort of ['block', 'item']) {
    const rows = new Map()
    for (const [key, protocols] of changed[sort]) {
      const [name, was, shown] = key.split('\n')
      const row = `\`${was}\` | \`${shown}\` | ${versions(protocols)} |`
      if (!rows.has(row)) rows.set(row, [])
      rows.get(row).push(name)
    }
    lines.push('', `**${sort === 'block' ? 'Blocks' : 'Items'}**`, '', '| What | Before | Now | Versions |', '|---|---|---|---|')
    for (const [row, names] of [...rows].sort((a, b) => a[1][0] < b[1][0] ? -1 : 1)) lines.push(`| ${grouped(names)} | ${row}`)
  }
  console.log(lines.join('\n'))
}
