// Whether the night has still to be played, for nightly.yml. GitHub delays the runs of a clock and now and then drops one, as on 23 December
// 2026, so the clock has more than one time for it, and the later ones play only what the first didn't.

import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** A night that began this short a time ago is this one, also if `main` has gone on since. */
export const SAME_NIGHT_HOURS = 8

/**
 * The run that already plays this night, or null. `runs` are those of nightly.yml on `main`, as GitHub's API gives them. Of two that
 * begin together the first plays, so only older ones count.
 */
export function playedBy (runs, { id, sha, now }) {
  return runs.find(run => run.id < id && run.conclusion !== 'cancelled' &&
    (run.head_sha === sha || now - Date.parse(run.created_at) < SAME_NIGHT_HOURS * 3600e3)) ?? null
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { GITHUB_EVENT_NAME: event, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: id, GITHUB_SHA: sha, GITHUB_OUTPUT: out } = process.env
  let run = null
  // By hand it always plays, and when GitHub doesn't answer too.
  if (event === 'schedule') {
    try {
      const { workflow_runs: runs } = JSON.parse(execFileSync('gh', ['api', `repos/${repo}/actions/workflows/nightly.yml/runs?branch=main&per_page=30`], { encoding: 'utf8' }))
      run = playedBy(runs, { id: Number(id), sha, now: Date.now() })
    } catch (e) {
      console.log(`::warning::Nobody could say whether this night is played already, so it is: ${String(e.message).split('\n')[0]}`)
    }
  }
  console.log(run ? `Already played by ${run.html_url}` : 'To be played')
  if (out) appendFileSync(out, `due=${!run}\n`)
}
