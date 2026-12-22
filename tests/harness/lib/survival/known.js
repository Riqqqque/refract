// Faults that are understood, reported and not fixed yet. A stage whose every problem is matched by
// an entry is `known` and does not fail the run. An entry that matches nothing is reported as
// stale, so it is noticed when the fix lands: `remove` says what to take out then.
// `race: true` is for a fault that only shows sometimes. Its absence proves nothing, so it is never
// stale and a clean run is `unseen`, not `pass`.

export const KNOWN = []

/**
 * `{ status, known, stale }` of a stage. `status` is `pass`, `known`, `unseen`, `fixed` or `fail`;
 * `known` has the entries that applied and `stale` the ones that should have and did not.
 */
export function judge (stage, protocol, problems, known = KNOWN) {
  const entries = known.filter(k => k.stage === stage && protocol >= k.from && protocol <= k.to)
  const used = new Set()
  let covered = true
  for (const p of problems) {
    const hits = entries.filter(k => k.matches.test(p.problem))
    if (!hits.length) covered = false
    for (const k of hits) used.add(k)
  }
  const missing = entries.filter(k => !used.has(k))
  const stale = missing.filter(k => !k.race).map(({ reason, remove }) => ({ reason, remove }))
  const status = !covered ? 'fail' : problems.length ? 'known' : stale.length ? 'fixed' : missing.length ? 'unseen' : 'pass'
  return { status, known: [...used].map(({ reason, remove }) => ({ reason, remove })), stale }
}
