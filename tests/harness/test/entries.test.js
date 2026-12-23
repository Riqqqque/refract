// What engine/types/entries.calx believes about the names each version has, against data/registries, which the games themselves say.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { repoRoot } from '../lib/paths.js'
import { load } from '../../../tools/registries/lists.mjs'

const read = file => fs.readFileSync(path.join(repoRoot(), file), 'utf8')

test('each particle is in the table with the first version that has it', () => {
  const versions = [...load('particle')].filter(([p]) => p >= 735)
  // The entries are gone through for clients older than the server only, so what is new in its own version isn't there.
  const newest = versions.findLast(([p]) => p < 778)[1].list.filter(Boolean)
  const first = Object.fromEntries(newest.map(name => [name, versions.find(([, { list }]) => list.includes(name))[0]]))
  const table = read('engine/types/entries.calx').match(/const PARTICLES[\s\S]*?\n\]/)[0]
  const believed = Object.fromEntries([...table.matchAll(/\((\d+), "([^"]+)"\)/g)].flatMap(([, since, names]) => names.split(' ').map(name => [name, Number(since)])))
  assert.deepEqual(believed, first)
})

test('the translation keys say which items and blocks a version has', () => {
  const keys = new Map(read('engine/words/keys.txt').split('\n').map(line => line.split(' ')).map(([key, ...ranges]) => [key, ranges]))
  const has = (key, p) => (keys.get(key) ?? []).some(range => {
    const [from, to] = range.split('-')
    return !range.includes('=') && (to === undefined ? p === Number(from) : p >= Number(from) && (!to || p <= Number(to)))
  })
  for (const kind of ['item', 'block']) {
    const versions = load(kind)
    const names = p => new Set(versions.get(p).list.filter(Boolean).map(name => name.split(/[:[]/)[0]))
    const newest = names(779)
    for (const p of versions.keys()) {
      // The first that refuses a name it doesn't know.
      if (p < 766) continue
      const there = names(p)
      for (const name of newest) {
        const said = has(`block.minecraft.${name}`, p) || (kind === 'item' && has(`item.minecraft.${name}`, p))
        // A banner on a wall has the words of one that stands.
        if (!name.endsWith('_wall_banner')) assert.equal(said, there.has(name), `${kind} ${name} in protocol ${p}`)
      }
    }
  }
})
