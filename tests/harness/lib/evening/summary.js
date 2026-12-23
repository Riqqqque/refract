// The few numbers an evening comes down to.

const UNIT = { 'µs': 0.001, ms: 1, s: 1000, KB: 1 / 1024, MB: 1, GB: 1024, B: 1 / 1048576 }
const middle = list => list.length ? [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] : null
const at = (list, q) => { const sorted = [...list].sort((a, b) => a - b); return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] }
const round = (n, to = 1) => n == null ? null : Number(n.toFixed(to))

/** What `/profile plugins` says of Refract: times in milliseconds, the heap in MiB. Null when Refract isn't there. */
export function readProfile (lines) {
  const at = lines.findIndex(l => /^\s*refract\s/.test(l))
  if (at < 0) return null
  const line = lines[at]
  const sized = pattern => { const m = new RegExp(pattern).exec(line); return m ? Number(m[1]) * UNIT[m[2]] : null }
  const handlers = {}
  for (const [, name, ms, unit] of (lines[at + 1] ?? '').matchAll(/([\w-]+) ([\d.]+) (µs|ms|s) \(/g)) handlers[name] = Number(ms) * UNIT[unit]
  return {
    perTick: sized('([\\d.]+) (µs|ms|s)/t'),
    calls: Number(/(\d+) calls/.exec(line)?.[1] ?? 0),
    perCall: sized('([\\d.]+) (µs|ms|s) a call'),
    longest: sized('max ([\\d.]+) (µs|ms|s)'),
    overBudget: Number(/(\d+) over budget/.exec(line)?.[1] ?? 0),
    faults: Number(/(\d+) faults/.exec(line)?.[1] ?? 0),
    heap: sized('heap ([\\d.]+) (B|KB|MB|GB)'),
    handlers
  }
}

/** The tick times `/mspt` tells, over the last minute. */
export function readMspt (lines) {
  const m = lines.map(l => /1m avg ([\d.]+)\s+p50 ([\d.]+)\s+p95 ([\d.]+)\s+p99 ([\d.]+)\s+max ([\d.]+)/.exec(l)).find(Boolean)
  return m ? { avg: Number(m[1]), p50: Number(m[2]), p95: Number(m[3]), p99: Number(m[4]), max: Number(m[5]) } : null
}

/** What the ticks between `/profile start` and `stop` took in milliseconds, whole and Refract's part of them. */
export function readTicks (profiled) {
  if (!profiled?.ticks.length) return null
  const of = k => {
    const ms = profiled.ticks.map(t => t[k] / 1e6)
    return { mean: round(ms.reduce((a, b) => a + b, 0) / ms.length, 2), middle: round(at(ms, 0.5), 2), p95: round(at(ms, 0.95)), p99: round(at(ms, 0.99)), most: round(Math.max(...ms)) }
  }
  return { ticks: profiled.ticks.length, late: profiled.ticks.filter(t => t[0] > 50e6).length, whole: of(0), refract: of(1) }
}

/**
 * What the server's threads had between two samples, for each tick there was meanwhile: `[name, ran, waited]` in milliseconds, those
 * that ran most first. Null where the samples don't tell.
 */
export function readThreads (samples, ticks) {
  const [from, to] = [samples[0]?.threads, samples.at(-1)?.threads]
  if (!from || !to || !ticks) return null
  return Object.entries(to).map(([name, had]) => [name, ...had.map((ms, i) => round((ms - (from[name]?.[i] ?? 0)) / ticks, 2))])
    .filter(t => t[1] > 0).sort((a, b) => b[1] - a[1])
}

export function summarize (report) {
  const { marks, samples, players } = report
  const during = (from, to) => samples.filter(s => s.at >= from && s.at < to)
  const memory = list => round(middle(list.map(s => s.private)), 0)
  const playing = during(marks.playing, marks.leaving)
  const quarter = (marks.leaving - marks.playing) / 4
  const empty = memory(during(marks.empty, marks.coming))
  const quarters = [0, 1, 2, 3].map(q => memory(during(marks.playing + q * quarter, marks.playing + (q + 1) * quarter)))
  const cpu = playing.length > 1 ? (playing.at(-1).cpu - playing[0].cpu) / ((playing.at(-1).at - playing[0].at) / 1000) : null
  const profiles = report.profiles.filter(p => p.at <= marks.leaving + 1000)
  const refract = profiles.map(p => readProfile(p.text)).filter(Boolean)
  const mspt = profiles.map(p => readMspt(p.mspt)).filter(Boolean)
  const done = {}
  const failed = {}
  for (const p of report.people) {
    for (const [what, n] of Object.entries(p.did)) done[what] = (done[what] ?? 0) + n
    for (const [what, why] of Object.entries(p.failed)) (failed[what] ??= []).push(...why.map(w => `${p.protocol}: ${w}`))
  }
  return {
    players,
    memory: { empty, quarters, most: round(Math.max(...playing.map(s => s.private)), 0), left: memory(during(marks.left + (marks.end - marks.left) / 2, marks.end)), perPlayer: round((quarters[3] - empty) / players), grew: round((quarters[3] - quarters[1]) / players) },
    cores: round(cpu, 2),
    machine: round(100 * middle(playing.map(s => s.load)), 0),
    refract: refract.length ? { calls: refract.at(-1).calls, perCall: round(refract.at(-1).perCall, 4), longest: round(refract.at(-1).longest), overBudget: refract.at(-1).overBudget, faults: refract.at(-1).faults } : null,
    tick: mspt.length ? { avg: round(middle(mspt.map(m => m.avg)), 2), p95: round(middle(mspt.map(m => m.p95))), max: round(Math.max(...mspt.map(m => m.max))) } : null,
    ticks: readTicks(report.ticks),
    threads: readThreads(playing, report.ticks?.ticks.length),
    joins: report.people.reduce((n, p) => n + p.joins, 0),
    joinMs: middle(report.people.flatMap(p => p.joinMs)),
    longestJoin: Math.max(0, ...report.people.flatMap(p => p.joinMs)),
    walked: round(report.people.reduce((n, p) => n + p.far, 0), 0),
    done,
    failed,
    lost: report.people.flatMap(p => p.lost.map(l => `${p.protocol}: ${l.why}`)),
    errors: report.people.flatMap(p => [...p.parseErrors, ...p.handlerErrors].map(e => `${p.protocol}: ${typeof e === 'string' ? e : JSON.stringify(e)}`)),
    late: round(Math.max(0, ...report.late.map(l => l.ms)), 0),
    stray: report.stray
  }
}

/**
 * What to say when the server took more than `limit` MiB more for each player from the second quarter to the last, or null. In the first
 * quarter the players still come to what is new for them, and after it a server has what it needs: what grows on then has no end.
 */
export function growing (s, limit) {
  const { grew, quarters } = s.memory
  if (quarters.includes(null)) return `the server's memory isn't known for every quarter: ${quarters.join(', ')} MiB`
  if (grew <= limit) return null
  return `KEEPS GROWING: ${quarters.join(', ')} MiB over the four quarters, ${grew} MiB more for each player from the second to the last, and the limit is ${limit}`
}

const tally = list => Object.entries(list.reduce((all, x) => ({ ...all, [x]: (all[x] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1])

/** The summary in lines for people. */
export function told (s) {
  const m = s.memory
  const lines = [
    `${s.players} players: ${m.empty} MiB with nobody, ${m.quarters.join(', ')} MiB over the four quarters, ${m.most} at most, ${m.left} after they left; ${m.perPlayer} MiB a player`,
    `the server took ${s.cores} cores, the machine was ${s.machine} % busy; ticks ${s.tick?.avg} ms on average, ${s.tick?.p95} at the 95th, ${s.tick?.max} at most`,
    s.refract ? `Refract: ${s.refract.calls} calls of ${s.refract.perCall} ms, the longest ${s.refract.longest} ms, ${s.refract.overBudget} over budget, ${s.refract.faults} faults` : 'Refract: not there',
    `${s.joins} joins of ${s.joinMs} ms, the longest ${s.longestJoin}, ${s.walked} blocks over new land; ${Object.entries(s.done).map(([what, n]) => `${what} ${n}`).join(', ')}`
  ]
  if (s.ticks) {
    const line = t => `${t.mean} ms on average, ${t.middle} in the middle, ${t.p95} at the 95th of 100, ${t.p99} at the 99th, ${t.most} at most`
    lines.splice(2, 0, `${s.ticks.ticks} ticks as they played, ${s.ticks.late} over 50 ms: ${line(s.ticks.whole)}`, `Refract in them: ${line(s.ticks.refract)}; ${round(s.ticks.refract.mean / s.players, 3)} a player`)
  }
  if (s.threads) lines.push(`for each tick, the server's threads ran and waited for a processor: ${s.threads.slice(0, 12).map(([name, ran, waited]) => `${name} ${ran} and ${waited} ms`).join(', ')}`)
  for (const [what, why] of Object.entries(s.failed)) for (const [w, n] of tally(why).slice(0, 6)) lines.push(`  ${what} failed ${n}x: ${w}`)
  for (const [w, n] of tally(s.lost).slice(0, 10)) lines.push(`  lost ${n}x: ${w}`)
  for (const [w, n] of tally(s.errors).slice(0, 10)) lines.push(`  error ${n}x: ${w.slice(0, 200)}`)
  for (const w of s.stray.slice(0, 5)) lines.push(`  stray: ${String(w).slice(0, 200)}`)
  if (s.late > 1000) lines.push(`  the players' own processes were up to ${s.late} ms late`)
  return lines
}
