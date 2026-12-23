// How a round of survival is shared out over several servers, here or on GitHub's machines. Every stage starts from a clean
// world and inventory, so the stages of one version can be played on servers of their own at the same time.

/** The versions mineflayer is tested on upstream ("Which versions the bot can drive"), and the four newer ones, which the scripted client plays. */
export const CLIENTS = [47, 110, 210, 316, 340, 404, 498, 578, 754, 756, 758, 759, 760, 761, 762, 763, 764, 765, 766, 767, 768, 769, 770, 771, 772, 773, 774, 775, 776, 777, 778, 779]

/**
 * About how many seconds a stage takes, for those that are not near the ten of the others: the middle of what the 704 reports of
 * 19 to 22 December 2026 say. It only decides who plays what, so a stage that isn't here is played all the same.
 */
const SECONDS = {
  'used-once': 128, stacks: 118, storage: 82, 'long-ride': 73, shelves: 72, stand: 58, dig: 56, mounts: 48, guesses: 42, 'recipe-book': 42, 'fast-clicks': 39,
  hoard: 35, 'block-looks': 34, closing: 34, 'new-blocks': 33, holding: 31, 'steady-clicks': 30, crafting: 29, text: 27, furnaces: 27, protected: 26,
  stonecutter: 24, brewing: 24, wearing: 24, 'own-worlds': 40, 'other-hand': 22, pickup: 22, pockets: 19, 'newer-texts': 17, riding: 17, 'teleport-kinds': 17, workshop: 16, 'rider-clicks': 15
}
/** They need a server with data packs, whose recipes and texts would be in the way of the others. */
const ALONE = new Set(['own-worlds'])
/** To start a server, join it, leave it and stop it. */
const START = 15
/** A server gets stages for about this long. Much less, and it would mostly start. */
const LONG = 120
export const secondsOf = (stage) => SECONDS[stage] ?? 10

/** One server each: `{ client, stages, seconds, name }`, with the stages of a version in their order. `whole` keeps those of a version together, but for those that need a server of their own. */
export function servers (clients, stages, whole = false) {
  return clients.flatMap(client => {
    const groups = stages.filter(s => ALONE.has(s)).map(s => ({ client, stages: [s], seconds: START + secondsOf(s) }))
    let last
    for (const stage of stages) {
      if (ALONE.has(stage)) continue
      if (last && (whole || last.seconds + secondsOf(stage) <= LONG)) { last.stages.push(stage); last.seconds += secondsOf(stage) } else groups.push(last = { client, stages: [stage], seconds: START + secondsOf(stage) })
    }
    return groups.map((g, i) => ({ ...g, name: groups.length === 1 ? String(client) : `${client}-${i + 1}` }))
  })
}

/** `all` dealt out to `parts` machines, the longest first and each to the one with the least to do. Everybody who asks gets the same answer. */
export function dealt (all, parts) {
  const machines = Array.from({ length: parts }, () => ({ seconds: 0, has: [] }))
  for (const one of [...all].sort((a, b) => b.seconds - a.seconds || (a.name < b.name ? -1 : 1))) {
    const least = machines.reduce((a, b) => b.seconds < a.seconds ? b : a)
    least.seconds += one.seconds
    least.has.push(one)
  }
  return machines.map(m => m.has)
}

/** The reports of one version's servers as one, with the stages in the order of `names`. */
export function joined (reports, names) {
  if (reports.length === 1) return reports[0]
  const all = (field) => reports.flatMap(r => r[field] ?? [])
  const packs = all('packs')
  const traced = reports.filter(r => r.traced)
  return {
    ...reports[0],
    announced: (reports.find(r => r.announced) ?? reports[0]).announced,
    ok: reports.every(r => r.ok),
    error: reports.find(r => r.error)?.error ?? null,
    stages: all('stages').sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name)),
    ...Object.fromEntries(['parseErrors', 'handlerErrors', 'faults', 'connections'].map(field => [field, all(field)])),
    leftCleanly: reports.every(r => r.leftCleanly),
    ...packs.length && { packs },
    ...traced.length && { traced: { logDir: traced.map(r => r.traced.logDir).join(', '), error: traced.find(r => r.traced.error)?.traced.error ?? null, stages: traced.flatMap(r => r.traced.stages) } },
    logDir: reports.map(r => r.logDir).filter(Boolean).join(', ')
  }
}
