// Asks GitHub about a run through `gh`, which knows who is asking, and says only what somebody waiting for it has to know.
import { execFile } from 'node:child_process'
import { repoRoot } from './paths.js'

const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/** What `gh` prints. `{owner}/{repo}` in an address is the repository of this checkout. */
export function gh (...args) {
  return new Promise((resolve, reject) => {
    execFile('gh', args, { cwd: repoRoot(), encoding: 'utf8', maxBuffer: 2 ** 28, windowsHide: true }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(new Error((stderr || error.message).trim()), { stdout, code: error.code })); else resolve(stdout)
    })
  })
}

const seen = new Map()
/** One answer of GitHub's API. Asking again for one that hasn't changed doesn't count against the hour's limit, which all threads share. */
export async function api (address) {
  const before = seen.get(address)
  let said
  try {
    said = await gh('api', '-i', `repos/{owner}/{repo}/${address}`, ...before ? ['-H', `If-None-Match: ${before.etag}`] : [])
  } catch (e) {
    if (before && /^HTTP\/\S+ 304/.test(e.stdout ?? '')) return before.body
    throw e
  }
  const [, head, body] = /^([\s\S]*?)\r?\n\r?\n([\s\S]*)$/.exec(said)
  const answer = JSON.parse(body)
  const etag = /^etag: (\S+)/im.exec(head)?.[1]
  if (etag) seen.set(address, { etag, body: answer })
  return answer
}

export const isRed = (job) => job.status === 'completed' && !['success', 'skipped', 'neutral'].includes(job.conclusion)

/**
 * Follows a run to its end, or until `enough(jobs)`. `onJob` gets each job once, when it is over. One answer that doesn't come is no
 * reason to give up: only the fifth in a row is.
 */
export async function follow (run, { onJob = () => {}, enough = () => false, every = 8000 } = {}) {
  const told = new Set()
  for (let lost = 0; ; await pause(every)) {
    let state, jobs
    try {
      // The run first: when it is over, the jobs asked for after it are too.
      state = await api(`actions/runs/${run}`)
      jobs = []
      for (let page = 1, more = true; more; page++) {
        const some = (await api(`actions/runs/${run}/jobs?per_page=100&page=${page}`)).jobs
        jobs.push(...some)
        more = some.length === 100
      }
      lost = 0
    } catch (e) {
      if (++lost === 5) throw e
      continue
    }
    for (const job of jobs) if (job.status === 'completed' && !told.has(job.id)) { told.add(job.id); await onJob(job) }
    if (state.status === 'completed' || enough(jobs)) return { state, jobs, over: state.status === 'completed' }
  }
}

/**
 * What of a job's log says why it failed: the end of the step that did, without what passed. A log is every step's output with a time
 * before each line, a step begins with `##[group]Run`, and the one that failed has `##[error]Process completed` at its end.
 */
export function why (log, most = 40) {
  const lines = log.replace(/^\uFEFF/, '').split(/\r?\n/).map(l => l.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '').replace(/\u001B\[[\d;]*m/g, ''))
  const end = lines.findIndex(l => /^##\[error\]Process completed with exit code/.test(l))
  const until = end === -1 ? lines.findLastIndex(l => l.startsWith('##[error]')) + 1 || lines.length : end
  const from = lines.slice(0, until).findLastIndex(l => /^##\[group\]Run /.test(l))
  const step = lines.slice(from + 1, until)
  // The step's own text and settings come first and end with the group.
  const body = step.slice(step.indexOf('##[endgroup]') + 1)
  const telling = body.filter(l => l.trim() && !/^\s*(ok\b|✔|ℹ|# Subtest)|^\s*(PASS|passed)\b|: PASS\b|: pass \(/.test(l) && !/^##\[(group|endgroup)\]/.test(l))
  const errors = telling.filter(l => l.startsWith('##[error]')).map(l => l.replace('##[error]', ''))
  const shown = errors.slice(0, 10)
  if (errors.length > shown.length) shown.push(`and ${errors.length - shown.length} more errors`)
  const last = telling.filter(l => !l.startsWith('##[error]')).slice(-(most - shown.length))
  return [...shown, ...last].map(l => l.slice(0, 400)).join('\n')
}

/** `why` for a job, and which step it was. */
export async function fault (job) {
  const step = job.steps?.find(s => s.conclusion === 'failure')?.name
  let text
  // The log comes a moment after the end of the job.
  for (let i = 0; ; i++) {
    try { text = why(await gh('api', `repos/{owner}/{repo}/actions/jobs/${job.id}/logs`)); break } catch (e) { if (i === 4) { text = `its log can't be read: ${e.message}`; break } await pause(3000) }
  }
  return `RED ${job.name}${step ? `, step "${step}"` : ''} (${job.conclusion})\n${job.html_url}\n${text}`
}

export const minutes = (ms) => ms < 90000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 6000) / 10} min`
