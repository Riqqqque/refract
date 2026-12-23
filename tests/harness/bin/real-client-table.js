#!/usr/bin/env node
// One line a version from the reports of a real-client run: node bin/real-client-table.js <dir>
// where <dir> holds the downloaded client-<version> artifacts, and `together` of those that played on one server. Needs no packages.
import fs from 'node:fs'
import path from 'node:path'
import { outcome, table } from '../lib/real-client/table.js'

const [dir] = process.argv.slice(2)
if (!dir) {
  process.stderr.write('usage: node bin/real-client-table.js <dir>\n')
  process.exit(2)
}
const read = (file) => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
const rows = []
for (const name of fs.readdirSync(dir).filter(n => n.startsWith('client-') || n === 'together')) {
  const version = name.replace('client-', '')
  const beside = name === 'together' ? ', on one server with others' : ''
  const played = (d) => fs.existsSync(path.join(d, 'summary.md')) || fs.existsSync(path.join(d, 'refract'))
  const row = (version, at) => rows.push({ version: `${version}${beside}`, ...outcome(read(path.join(at, 'refract', 'report.json')), read(path.join(at, 'control', 'report.json'))) })
  // Zipped from one folder up, or from the version's own, by what the artifact held.
  const own = fs.readdirSync(path.join(dir, name), { withFileTypes: true }).filter(d => d.isDirectory() && played(path.join(dir, name, d.name))).map(d => d.name)
  if (own.length) for (const v of own) row(v, path.join(dir, name, v))
  else row(version, path.join(dir, name))
}
process.stdout.write(table(rows))
