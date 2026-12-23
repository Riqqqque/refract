// What a merge can settle by itself where git can't. docs/dev/TESTING.md, "Merging main".
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const CODE = /\.(calx|js|mjs|cjs|java|sh|ya?ml|toml)$/
const HUNK = /^<<<<<<< ours\n([^]*?)^\|\|\|\|\|\|\| base\n([^]*?)^=======\n([^]*?)^>>>>>>> theirs\n/gm

/** Git's own merge of three texts, a place both changed with all three of its texts. `tight` leaves out what both begin and end it with. */
function merged (base, ours, theirs, tight) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-merge-'))
  try {
    const files = Object.entries({ ours, base, theirs }).map(([name, text]) => { const file = path.join(dir, name); fs.writeFileSync(file, text); return file })
    const { status, stdout, stderr } = spawnSync('git', ['merge-file', '-p', tight ? '--zdiff3' : '--diff3', '-L', 'ours', '-L', 'base', '-L', 'theirs', ...files], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    if (status === null || status < 0 || status > 127) throw new Error(stderr || 'git merge-file failed')
    return stdout
  } finally {
    fs.rmSync(dir, { recursive: true })
  }
}

/** `parts` in `list` without a gap: where it begins, or -1. */
const within = (parts, list) => list.findIndex((_, i) => i + parts.length <= list.length && parts.every((p, n) => list[i + n] === p))
const words = (text) => text.match(/\s*\S+|\s+$/g) ?? []
const names = (text) => new Set(text.match(/[\p{L}\d_-]{4,}/gu) ?? [])

/** What `now` has more than `before`, or null when it doesn't have all of that any more. */
function added (before, now) {
  const more = []
  let at = 0
  for (const one of now) if (one === before[at]) at++; else more.push(one)
  return at === before.length ? more.join('') : null
}

/** The words that are all over a text, and say nothing of one line in it. */
function usual (text) {
  const often = new Map()
  for (const line of text.split('\n')) for (const name of names(line)) often.set(name, (often.get(name) ?? 0) + 1)
  return new Set([...often].filter(([, n]) => n > 5).map(([name]) => name))
}

/** Whether two additions may be the same thing twice, as when a branch has an earlier state of what is in main by now. */
function alike (one, other, most, skip = new Set()) {
  const [a, b] = [one, other].map(text => [...names(text)].filter(name => !skip.has(name))).sort((x, y) => x.length - y.length)
  // Of one that has only such words nobody can say.
  return !a.length ? one.trim() === other.trim() : a.filter(name => b.includes(name)).length > a.length * most
}

/** One place both sides changed, when both only added to it, or one of them only wrote around what the other changed. Otherwise null. */
function placed (base, ours, theirs, code, skip) {
  // Where two pieces of code go, and whether one still fits what the other changed, is for somebody who knows what they do.
  if (!code) {
    if (!base.trim()) {
      const [o, t] = [ours, theirs].map(text => text.split('\n').filter(l => l.trim()))
      return o.some(one => t.some(other => alike(one, other, 0.5, skip))) ? null : theirs + ours
    }
    const [b, o, t] = [base, ours, theirs].map(text => text.split(/(?<=\n)/).filter(Boolean))
    for (const [around, other] of [[t, o], [o, t]]) {
      const at = within(b, around)
      if (at < 0) continue
      const [before, after] = [around.slice(0, at), around.slice(at + b.length)]
      if ([...before, ...after].some(one => one.trim() && other.some(l => alike(one, l, 0.5, skip)))) return null
      return [...before, ...other, ...after].join('')
    }
  }
  // Both wrote something into the same line, as another name in a long list.
  if (base.trim().split('\n').length !== 1 || !base.trim()) return null
  const [wb, wo, wt] = [base, ours, theirs].map(words)
  const [mine, main] = [wo, wt].map(list => added(wb, list))
  if (mine === null || main === null || alike(mine, main, code ? 0 : 0.5, code ? undefined : skip)) return null
  const lines = (list) => list.map(w => JSON.stringify(w) + '\n').join('')
  const text = merged(lines(wb), lines(wo), lines(wt), false).replace(HUNK, (all, o, b, t) => b ? all : t + o)
  return /^<<<<<<< ours$/m.test(text) ? null : text.split('\n').filter(Boolean).map(w => JSON.parse(w)).join('')
}

/**
 * The text of a file both sides changed: `{ text, settled, left }`. `settled` has the first line of each place that git left open and this didn't,
 * `left` how many are still open, with git's marks around them.
 */
export function settle (file, base, ours, theirs) {
  const unix = (text) => text.replaceAll('\r\n', '\n')
  // The last entry of a list has no comma, so two added at its end would both change that one.
  const list = file.endsWith('.json') && [base, ours, theirs].every(text => /[^,\s]\s*\n\]\s*$/.test(unix(text)))
  const given = [base, ours, theirs].map(unix).map(text => list ? text.replace(/(\S)\s*\n\]\s*$/, '$1,\n]\n') : text)
  const code = CODE.test(file)
  const skip = code ? null : usual(given[0])
  const settled = []
  let left = 0
  let text = merged(...given, true).replace(HUNK, (all, o, b, t) => {
    const now = placed(b, o, t, code, skip)
    if (now === null) { left++; return all }
    settled.push((now.split('\n').find(l => l.trim()) ?? '').trim().slice(0, 100))
    return now
  })
  if (list) text = text.replace(/,\n\]\s*$/, '\n]\n')
  if (file.endsWith('.json') && !left) {
    try { JSON.parse(text) } catch { return { text: merged(...[base, ours, theirs].map(unix), true), settled: [], left: 1 } }
  }
  return { text, settled, left }
}
