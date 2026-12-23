// The sums of bin/evening-pair.js.

/** Before, after, after, before, and so on: a machine that gets slower or faster by and by then does so for both. */
export const orderOf = rounds => Array.from({ length: rounds }, (_, i) => i % 2 ? ['after', 'before'] : ['before', 'after']).flat()

const mean = (list, to) => Number((list.reduce((a, b) => a + b, 0) / list.length).toFixed(to))

/** What each build took: Refract's milliseconds of a tick, the microseconds of a call, and the rest of the tick, which should be alike. */
export function averages (evenings) {
  const of = name => {
    const mine = evenings.filter(e => e.name === name).map(e => e.summary)
    return {
      refract: mean(mine.map(s => s.ticks.refract.mean), 2),
      each: mine.map(s => s.ticks.refract.mean),
      perCall: mean(mine.map(s => s.refract.perCall * 1000), 1),
      worst: Math.max(...mine.map(s => s.ticks.refract.most)),
      longest: Math.max(...mine.map(s => s.refract.longest)),
      p99: mean(mine.map(s => s.ticks.refract.p99), 1),
      kb: mean(mine.map(s => s.kbPerSecond ?? 0), 1),
      rest: mean(mine.map(s => s.ticks.whole.mean - s.ticks.refract.mean), 1)
    }
  }
  return { before: of('before'), after: of('after') }
}
