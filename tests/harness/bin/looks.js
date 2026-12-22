#!/usr/bin/env node
// Records what newer blocks and items look like in the visits of Mojang's own client, once somebody has looked at the
// pictures: node bin/looks.js out/client-*/*/refract/report.json. docs/dev/REAL_CLIENTS.md, "What the pictures are compared with".
import fs from 'node:fs'
import { compareLooks, recordedLooks, recordLooks } from '../lib/real-client/looks.js'

const files = process.argv.slice(2)
if (!files.length) {
  process.stderr.write('usage: node bin/looks.js <report.json>...\n')
  process.exit(2)
}
const all = recordedLooks()
for (const file of files) {
  const { version, looks, checks } = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!looks) throw new Error(`${file} has no looks: it isn't the report of a tour`)
  // A part that went wrong shows something else than it should, or nothing.
  const failed = checks.filter(c => !c.ok && c.name !== 'newer blocks and items look as they should')
  if (failed.length) {
    process.stdout.write(`${version}: left as it is, because of "${failed[0].name}"\n`)
    continue
  }
  const { wrong } = compareLooks(looks, all[version] ?? {})
  all[version] = looks
  process.stdout.write(`${version}: ${wrong.length ? `${wrong.length} recorded again or for the first time` : 'as before'}\n`)
}
recordLooks(all)
