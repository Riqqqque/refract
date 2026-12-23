#!/usr/bin/env node
// Waits for GitHub and says what came of it. docs/dev/TESTING.md, "Waiting for GitHub".
import { execFileSync } from 'node:child_process'
import { cli, run } from '../lib/cli.js'
import { api, fault, follow, gh, isRed, minutes } from '../lib/github.js'
import { repoRoot } from '../lib/paths.js'

const USAGE = `usage: node tests/harness/bin/wait.js [<pull request> | <run>]... [options]

Waits for the checks of this branch's newest commit, or for pull requests and runs, each by its number or address, several side by side.
Each ends at its first red job, with only what failed. When all is well it prints one line for each and exits 0, else 1.

  --now        say at once how they stand, with why for what is red, and wait for nothing. Exits 0 unless something is red
  --all        go on to the end after a red job`

const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms))
const git = (...args) => execFileSync('git', args, { cwd: repoRoot(), encoding: 'utf8' }).trim()

/** The runs a commit of a pull request started, once there are some. */
async function runsOf (sha, number, now) {
  for (const until = Date.now() + (now ? 0 : 120000); ; await pause(5000)) {
    const { workflow_runs: runs } = await api(`actions/runs?head_sha=${sha}&event=pull_request&per_page=50`)
    if (runs.length) return runs.map(r => r.id)
    const pull = number && JSON.parse(await gh('pr', 'view', String(number), '--json', 'mergeable,state'))
    // GitHub starts nothing for one it can't merge, and says so nowhere.
    if (pull?.mergeable === 'CONFLICTING') throw new Error(`#${number} conflicts with main, so GitHub runs no checks. Merge main into it.`)
    if (pull && pull.state !== 'OPEN') throw new Error(`#${number} is ${pull.state.toLowerCase()}`)
    if (now) return []
    if (Date.now() > until) throw new Error(`no checks for ${sha.slice(0, 8)} within two minutes${number ? '' : '. Is it pushed, and is there a pull request?'}`)
  }
}

/** Waits for one of them, or with `now` only asks, and says whether it is well. */
async function one (said, { all, now }) {
  const asRun = /^\d{8,}$/.test(said) ? said : /\/actions\/runs\/(\d+)/.exec(said)?.[1]
  let what, ids, number
  if (asRun) {
    ids = [asRun]
    const { name, head_branch: branch, head_sha: sha } = await api(`actions/runs/${asRun}`)
    what = `${name} on ${branch} (${sha.slice(0, 8)})`
  } else {
    const asked = /^#?(\d{1,7})$/.exec(said)?.[1] ?? /\/pull\/(\d+)/.exec(said)?.[1] ?? (said ? null : git('rev-parse', '--abbrev-ref', 'HEAD'))
    if (!asked) throw new Error(`${said} is no pull request and no run`)
    const pull = JSON.parse(await gh('pr', 'view', asked, '--json', 'number,headRefOid,state'))
    const mine = said ? pull.headRefOid : git('rev-parse', 'HEAD')
    if (mine !== pull.headRefOid) throw new Error(`#${pull.number} is at ${pull.headRefOid.slice(0, 8)} on GitHub, and you are at ${mine.slice(0, 8)}: push first`)
    ids = await runsOf(mine, pull.number, now)
    number = pull.number
    what = `#${number} (${mine.slice(0, 8)}${pull.state === 'OPEN' ? '' : `, ${pull.state.toLowerCase()}`})`
  }
  const began = Date.now()
  const red = []
  const show = async job => { if (isRed(job) && (all || !red.length)) { red.push(job); console.log(await fault(job)) } }
  const runs = await Promise.all(ids.map(id => follow(id, { onJob: show, enough: jobs => now || (!all && (red.length > 0 || jobs.some(isRed))) })))
  const jobs = runs.flatMap(r => r.jobs)
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
  const took = !ids.length ? 0 : Math.max(...runs.map(r => Date.parse(r.state.updated_at))) - Math.min(...runs.map(r => Date.parse(r.state.run_started_at)))
  const left = jobs.filter(j => j.status !== 'completed').length
  const over = runs.length > 0 && runs.every(r => r.over)
  const bad = red.length || runs.some(r => r.over && !['success', 'skipped', 'neutral'].includes(r.state.conclusion))
  if (!bad && !over) console.log(`running: ${what}, ${ids.length ? `${jobs.length - left} of ${count(jobs.length, 'job')} done` : 'nothing has begun'}`)
  else console.log(bad
    ? `RED: ${what}, ${red.map(j => j.name).join(', ') || runs.map(r => r.state.conclusion).join(', ')}${left ? `; ${count(left, 'job')} ${now ? 'still to come' : 'not waited for'}` : ''}`
    : `ok: ${what}, ${count(jobs.filter(j => j.conclusion === 'success').length, 'job')} in ${minutes(took)}, waited ${minutes(Date.now() - began)}`)
  if (bad || !number) return !bad
  // Green is not in main yet, and one that conflicts stays open whatever it was told.
  const { mergeable, state, autoMergeRequest: auto } = JSON.parse(await gh('pr', 'view', String(number), '--json', 'mergeable,state,autoMergeRequest'))
  if (state === 'OPEN' && mergeable === 'CONFLICTING') { console.log(`CONFLICT: #${number} stays open. Merge main into it: node tests/harness/bin/merge-main.js`); return false }
  if (state === 'OPEN' && !auto) console.log(`#${number} isn't told to merge: gh pr merge ${number} --auto --squash`)
  return true
}

run(async () => {
  const { values, positionals } = cli(USAGE, { all: { type: 'boolean' }, now: { type: 'boolean' } }, { allowPositionals: true })
  const well = await Promise.all((positionals.length ? positionals : ['']).map(said => one(said, values).catch(e => {
    if (positionals.length < 2) throw e
    console.log(`${said}: ${e.message}`)
    return false
  })))
  return well.includes(false) ? 1 : 0
})
