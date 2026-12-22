// Fetches what BlockFacts.java needs to start a client's registries, from Mojang, and runs it:
//   node tools/textures/facts/fetch.mjs <folder outside the repository> [version...]
// The folder gets each client's answers, <version>.json. `all.mjs` runs this for the packs.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { CLIENTS } from '../clients.js'
import { BRIEF, half, put } from '../places.js'
import { clientOf } from './mojang.mjs'

const HERE = fileURLToPath(new URL('./', import.meta.url))
const [to, ...asked] = process.argv.slice(2)
const folder = path.resolve(to)
fs.mkdirSync(folder, { recursive: true })

const all = [...CLIENTS.map(c => c.version), '26.4.1'].filter(v => !/^1\.([89]|1[0-3])(\.|$)/.test(v))
for (const version of asked.length ? asked : all) {
  const { jars, names } = await clientOf(version)
  const out = path.join(folder, `${version}.json`)
  const written = half(out)
  try {
    execFileSync('java', [...BRIEF, '-Xmx1500m', '-cp', jars.join(path.delimiter), path.join(HERE, 'BlockFacts.java'), written, ...names ? [names] : []], { cwd: folder, stdio: ['ignore', 'pipe', 'pipe'] })
    put(written, out)
    console.log(version, Object.keys(JSON.parse(fs.readFileSync(out, 'utf8')).blocks).length, 'blocks')
  } catch (e) {
    console.log(version, 'failed:', String(e.stderr).split('\n').filter(l => !l.startsWith('WARNING')).slice(0, 12).join('\n'))
    process.exitCode = 1
  }
}
