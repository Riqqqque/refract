// Every item of the newest version on every client, there and back: docs/dev/TESTING.md, "Every item".
import os from 'node:os'
import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
import { PROTOCOLS, toProtocol } from '../lib/versions.js'
import { itemReport, saidOf } from '../lib/item-report.js'
import { reasonFor } from '../lib/item-reasons.js'
import { stacks, sweep } from '../lib/item-sweep.js'
import { joined, partOf } from '../lib/parts.js'

const DOCUMENT = new URL('../../../docs/ITEMS.md', import.meta.url)

async function reportOf ({ xlate, protocol, variants }) {
  try {
    const { rows, ...more } = await sweep(xlate, protocol, stacks(variants))
    return { ...more, rows: [...rows] }
  } catch (error) {
    return { protocol, error: error.stack }
  }
}

if (process.send) {
  process.on('message', async asked => process.send(await reportOf(asked)))
} else {
  const args = process.argv.slice(2)
  const option = name => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1] }
  const [variants, jobs, out] = [option('--variants')?.split(','), Number(option('--jobs') ?? (process.env.CI ? Math.min(4, os.availableParallelism()) : 2)), option('--out')]
  const flag = name => { const i = args.indexOf(name); return i >= 0 && Boolean(args.splice(i, 1)) }
  const [write, check] = [flag('--write'), flag('--check')]
  // One machine's share of the versions, and a folder with what all of them reported by --out.
  const [part, from] = [option('--part'), option('--from')]
  const [xlate, ...clients] = args
  if (!xlate === !from) throw new Error('usage: item-table.js path/to/xlate [clients ...] [--variants plain,worn] [--jobs 2] [--part 1/3] [--out report.json] [--write | --check]\n       with clients, --check holds only what the document says of them to it\n       item-table.js --from <folder of reports> --write | --check')
  if ((write && clients.length) || ((write || check) && (variants || part))) throw new Error('the document has every client and every kind of stack')
  if (part && clients.length) throw new Error('--part is of all clients')
  const every = PROTOCOLS.filter(p => p !== 779)
  const waiting = from ? [] : part ? partOf(every, part) : clients.length ? clients.map(toProtocol) : every
  const reports = []
  if (from) {
    const files = fs.readdirSync(from, { recursive: true }).filter(f => f.endsWith('.json'))
    reports.push(...joined(files.flatMap(f => JSON.parse(fs.readFileSync(path.join(from, f), 'utf8'))), every))
  }
  // A single one needs no process beside this one. What comes from another has been JSON on the way.
  if (waiting.length === 1) reports.push(JSON.parse(JSON.stringify(await reportOf({ xlate, protocol: waiting.shift(), variants }))))
  await Promise.all(Array.from({ length: Math.min(jobs, waiting.length) }, () => new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(import.meta.url))
    const next = () => waiting.length ? child.send({ xlate, protocol: waiting.shift(), variants }) : (child.disconnect(), resolve())
    child.on('message', report => { reports.push(report); next() })
    child.on('exit', code => { if (code) reject(new Error('a worker stopped: ' + code)) })
    next()
  })))
  reports.sort((a, b) => a.protocol - b.protocol)
  if (out) fs.writeFileSync(out, JSON.stringify(reports))
  for (const { protocol, error, sent, rows, faults } of reports) {
    if (error) {
      console.error(protocol, error)
      process.exitCode = 1
      continue
    }
    const counts = {}
    for (const f of faults) counts[f.class] = (counts[f.class] ?? 0) + 1
    console.log(protocol, `${sent} stacks, ${rows.filter(([, r]) => !r.native).length} stand-ins`, JSON.stringify(counts))
  }
  if ((write || check) && !process.exitCode) {
    const now = itemReport(reports, stacks(), reasonFor)
    if (write) fs.writeFileSync(DOCUMENT, now)
    else if (clients.length) {
      const protocols = reports.map(r => r.protocol)
      const [then, today] = [fs.readFileSync(DOCUMENT, 'utf8').replaceAll('\r\n', '\n'), now].map(page => saidOf(page, protocols))
      const differ = [...new Set([...then.keys(), ...today.keys()])].filter(key => then.get(key) !== today.get(key))
      if (!then.size) throw new Error('docs/ITEMS.md says nothing of these versions')
      if (differ.length) {
        console.error(`docs/ITEMS.md is out of date in ${differ.length} places. Look at what changed, and run this for every client with --write if it is right:`)
        for (const key of differ.slice(0, 40)) console.error(`${key}: ${then.get(key) ?? 0} there, ${today.get(key) ?? 0} now`)
        process.exitCode = 1
      } else console.log(`docs/ITEMS.md says the same of these ${protocols.length} versions`)
    } else if (fs.readFileSync(DOCUMENT, 'utf8').replaceAll('\r\n', '\n') !== now) {
      const old = new Set(fs.readFileSync(DOCUMENT, 'utf8').split(/\r?\n/))
      console.error('docs/ITEMS.md is out of date. Look at what changed, and run this with --write if it is right:')
      for (const line of now.split('\n').filter(l => !old.has(l)).slice(0, 40)) console.error('+ ' + line)
      process.exitCode = 1
    }
  }
}
