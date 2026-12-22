// A sweep over every version, split over several machines and put together again.

/** Part `text` of `list`, such as '2/3': every third from the second on, so that each part has old and new versions. */
export function partOf (list, text) {
  const [part, parts] = (/^([1-9]\d*)\/([1-9]\d*)$/.exec(text) ?? []).slice(1).map(Number)
  if (!(part <= parts)) throw new Error(`a part is a number of a number, such as 1/3, and not ${text}`)
  return list.filter((_, i) => i % parts === part - 1)
}

/** The reports of all parts, sorted. Throws unless each of `protocols` is there exactly once, and nothing else. */
export function joined (reports, protocols) {
  const found = reports.map(r => r.protocol).sort((a, b) => a - b)
  const wanted = [...protocols].sort((a, b) => a - b)
  if (JSON.stringify(found) !== JSON.stringify(wanted)) {
    const missing = wanted.filter(p => !found.includes(p))
    const twice = found.filter((p, i) => found.indexOf(p) !== i || !wanted.includes(p))
    throw new Error(`the parts don't make a whole: missing ${missing.join(', ') || 'none'}, twice or unknown ${twice.join(', ') || 'none'}`)
  }
  return [...reports].sort((a, b) => a.protocol - b.protocol)
}
