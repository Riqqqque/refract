// Where the time of a visit goes, so that nobody has to guess what to make shorter.

/** Notes in `stages`, as `{ name, ms }`, how long each stage takes. Call it with the name of the one that begins, or null at the end. */
export function stopwatch (stages, now = Date.now) {
  let [name, began] = [null, 0]
  return (next) => {
    if (name) stages.push({ name, ms: now() - began })
    ;[name, began] = [next, now()]
  }
}

const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`

/** The stages of a visit, the checks that took longest, and how much of the checks was waiting for nothing in particular. */
export function timesInWords ({ stages, checks }) {
  const timed = checks.filter(c => c.ms !== undefined)
  const longest = timed.toSorted((a, b) => b.ms - a.ms).slice(0, 5)
  const waited = timed.reduce((sum, c) => sum + c.waitedMs, 0)
  return [
    stages.map(s => `${s.name} ${seconds(s.ms)}`).join(', '),
    ...longest.length ? [`the longest checks: ${longest.map(c => `${c.name} ${seconds(c.ms)} (${seconds(c.waitedMs)} of it fixed waits)`).join(', ')}`, `fixed waits in all checks: ${seconds(waited)}`] : []
  ].join('. ') + '.'
}
