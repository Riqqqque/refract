#!/usr/bin/env node
// Deletes the caches nothing reads any more, so that GitHub's 10 GB hold the ones that save time. When they are full
// it throws out whatever was not used last, and that has been Calcite's build. docs/dev/CI.md says what is kept.
//
//   GITHUB_REPOSITORY=owner/name GH_TOKEN=... node tidy-caches.mjs [--dry-run]     (needs `actions: write`)
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const MAIN = 'refs/heads/main'
const BUILDS = /^calx-build-/
// Calx's builds have one line for each system and kind, see .github/actions/calx.
const LINE = /^calx-build-([^-]+-(?:tests_\d+_\d+|plugin|xlate))-/
// A run takes the newest, and one that has just begun may still be fetching the one before.
const KEPT = 2
// A finished refract.calcite or translator, see built-key.sh. They are small, and a branch has its own.
const FINISHED = /^built-([a-z]+)-/

/** Those of `caches`, as GitHub lists them, that no run would take any more. */
export function unread (caches) {
  const main = caches.filter(c => c.ref === MAIN)
  const keys = new Set(main.map(c => c.key))
  const kept = new Set()
  for (const line of new Set(main.map(c => LINE.exec(c.key)?.[1]).filter(Boolean))) {
    const builds = main.filter(c => LINE.exec(c.key)?.[1] === line)
    builds.sort((a, b) => b.created_at.localeCompare(a.created_at))
    for (const c of builds.slice(0, KEPT)) kept.add(c.id)
  }
  const newer = new Map()
  for (const c of caches.filter(c => FINISHED.test(c.key)).sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const line = `${c.ref} ${FINISHED.exec(c.key)[1]}`
    newer.set(line, (newer.get(line) ?? 0) + 1)
    if (newer.get(line) <= KEPT) kept.add(c.id)
  }
  // A branch can read what main has under the same key, so its own copy is one too many.
  return caches.filter(c => (BUILDS.test(c.key) || FINISHED.test(c.key)) && !kept.has(c.id) || c.ref !== MAIN && keys.has(c.key))
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dry = process.argv.includes('--dry-run')
  const at = `repos/${process.env.GITHUB_REPOSITORY}/actions/caches`
  const gh = (...args) => execFileSync('gh', ['api', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
  const caches = JSON.parse(gh('--paginate', '--slurp', `${at}?per_page=100`)).flatMap(page => page.actions_caches)
  const old = unread(caches)
  const mb = list => Math.round(list.reduce((sum, c) => sum + c.size_in_bytes, 0) / 1048576)
  for (const c of old) {
    console.log(`${mb([c])} MB  ${c.ref}  ${c.key}`)
    if (dry) continue
    try {
      gh('-X', 'DELETE', `${at}/${c.id}`)
    } catch (e) {
      // Another run may have deleted it a moment ago.
      if (!/HTTP 404/.test(e.stderr)) throw e
    }
  }
  console.log(`${dry ? 'would delete' : 'deleted'} ${old.length} of ${caches.length} caches, ${mb(old)} of ${mb(caches)} MB`)
}
