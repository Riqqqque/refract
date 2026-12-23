// Which jobs `ci` starts, from what a change reaches (tests/harness/bin/reach.js). Reads its answer from the file it is
// given, and writes one `name=value` a line for $GITHUB_OUTPUT. Without a file, as at night, everything runs. So it does when
// the answer can't be read or has something in it this doesn't know: docs/dev/CI.md, "Only what a change reaches".
//
//   node .github/scripts/ci-plan.mjs [reach.json] >> "$GITHUB_OUTPUT"
//   node .github/scripts/ci-plan.mjs reach.json --since <commit> >> "$GITHUB_OUTPUT"
//
// `--since` is for main: the answer is about what has changed since that commit, where every check was green. A check it doesn't
// reach would read the same files byte for byte. The sweeps that do run look at every version then.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const BOTH = ['ubuntu-latest', 'windows-latest']
const XLATE = '"$RUNNER_TEMP/xlate"'
/**
 * What the job "Every packet on every version" runs, each with how many seconds it takes beside three others. What they look
 * for is in docs/dev/TESTING.md:
 *   block-states to commands: "Block state and inventory sweeps"
 *   entities: fails when docs/ENTITIES.md no longer says what the engine does, and when a client would get data its
 *     own entity has no place for. "Every entity"
 *   sounds: fails when docs/SOUNDS.md no longer says what the engine does, and when a client would hear another sound
 *     for one it has, or one it doesn't know. "Every sound"
 *   slowest: fails when one packet of a large server takes so much work that a player would lose the connection. It
 *     counts loop turns, which xlate has when it is built with --fuel and which are the same on a busy machine. "The slowest call"
 *   refract_datagen: fails when a table or report of tools/datagen is out of date, and when the data they are made from
 *     is not what the game itself has (data/registries). "Data that isn't a version's own" in docs/dev/MAPPINGS.md
 */
export const SWEEPS = {
  statistics: [44, `node tests/harness/bin/statistics.js ${XLATE}`],
  texts: [43, `node tests/harness/bin/texts.js ${XLATE}`],
  entities: [42, `node tests/harness/bin/entities.js ${XLATE} --check`],
  refract_datagen: [26, 'calx run tools/datagen/refract_datagen.calx -- --minecraft-data tests/harness/node_modules/minecraft-data/minecraft-data --check'],
  'block-states': [25, `node tests/harness/bin/block-states.js ${XLATE}`],
  sounds: [24, `node tests/harness/bin/sounds.js ${XLATE} --check`],
  slowest: [19, `node tests/harness/bin/slowest.js ${XLATE}`],
  items: [19, `node tests/harness/bin/items.js ${XLATE}`],
  commands: [8, `node tests/harness/bin/commands.js ${XLATE}`],
  tags: [7, `node tests/harness/bin/tags.js ${XLATE}`]
}
// These hold a whole page or table to what they find, so they look at every version always.
const WHOLE = ['entities', 'refract_datagen', 'sounds']
// A machine has four processors, and each program uses one.
const AT_ONCE = 4

// How many machines share the tests of Calx, each file by itself. Windows compiles slower, so it gets more. A few files need only one, and
// so do more of the engine's in a pull request, which are one program there (tests/harness/bin/engine-tests.js).
const PARTS = { 'ubuntu-latest': 2, 'windows-latest': 3 }
const FEW = 8

/** The Node tests, which `node --test` finds by these patterns. */
export const NODE_TESTS = ['tests/harness/test/*.test.js', '.github/scripts/*.test.mjs', 'tools/textures/*.test.js', 'tools/registries/*.test.js', 'upstream/*.test.mjs']

// `all` in a list is what calx-ci.sh takes for every file there is.
const ALL = ['all']
const EVERYTHING = { all: true, why: [], calx: ALL, fmt: ALL, tests: ALL, sweeps: Object.keys(SWEEPS), versions: [], sweepSome: [], sweepWhole: [], itemTable: true, plugin: true, harness: true, node: NODE_TESTS, docs: true, packs: true }

/** The answer as it is, or why it can't be used. */
export function understood (answer) {
  const files = ['calx', 'fmt', 'tests', 'node']
  const versions = ['versions', 'sweepSome']
  for (const field of files.concat(versions, 'sweeps', 'sweepWhole', 'why')) {
    if (!Array.isArray(answer[field]) || answer[field].some(f => typeof f !== 'string' || !f || /[\r\n]/.test(f))) throw new Error(`${field} is not a list of names`)
  }
  for (const field of ['all', 'itemTable', 'plugin', 'harness', 'docs', 'packs']) if (typeof answer[field] !== 'boolean') throw new Error(`${field} is not true or false`)
  for (const field of files) {
    const wrong = answer[field].find(f => !/^[\w./-]+$/.test(f) || f.startsWith('-') || f.split('/').includes('..'))
    if (wrong) throw new Error(`${field} has ${wrong}, which is no path of ours`)
  }
  const strange = versions.flatMap(field => answer[field]).find(v => !/^\d+(\.\d+)+$/.test(v)) ?? answer.sweepSome.find(v => !answer.versions.includes(v))
  if (strange) throw new Error(`${strange} is no version a sweep is reached with`)
  const unknown = answer.sweeps.find(name => !Object.hasOwn(SWEEPS, name)) ?? answer.sweepWhole.find(name => name !== 'item-table' && !Object.hasOwn(SWEEPS, name))
  if (unknown) throw new Error(`nobody knows the sweep ${unknown}`)
  // `calx` has the files nobody else imports, as `calx check` of one checks all it imports.
  if (answer.fmt.length && !answer.calx.length) throw new Error('fmt has files, and calx has none')
  if (answer.harness !== answer.node.length > 0) throw new Error('harness and node don\'t agree')
  return answer.all ? { ...EVERYTHING, why: answer.why } : answer
}

// About how many versions there are, for how long some of them take.
const VERSIONS = 50

/** How long programs of so many seconds take when `processors` do them, the longest first, each as soon as one is free. */
function lasts (seconds, processors) {
  const busy = Array(processors).fill(0)
  for (const s of seconds) { busy.sort((a, b) => a - b); busy[0] += s }
  return Math.max(...busy)
}

/**
 * The sweeps dealt out to as few machines as take hardly longer than the longest of them, which goes first. With `some` versions
 * each program looks at those alone, but for the ones in `whole`.
 */
export function dealt (names, some = [], whole = []) {
  const sweeps = names.map(name => {
    const [seconds, command] = SWEEPS[name]
    const every = !some.length || WHOLE.includes(name) || whole.includes(name)
    return { name, seconds: every ? seconds : seconds * some.length / VERSIONS, command: every ? command : `${command} ${some.join(' ')}` }
  }).sort((a, b) => b.seconds - a.seconds)
  if (!sweeps.length) return []
  let count = 1
  while (lasts(sweeps.map(s => s.seconds), count * AT_ONCE) > sweeps[0].seconds + 5) count++
  const machines = Array.from({ length: count }, () => [])
  const load = of => of.reduce((sum, s) => sum + s.seconds, 0)
  for (const sweep of sweeps) [...machines].sort((a, b) => load(a) - load(b))[0].push(sweep)
  return machines.map((of, i) => ({
    number: i + 1,
    names: of.map(s => s.name).join(', '),
    commands: of.map(s => s.command).join('\n'),
    // The others only need the translator, which is mostly built already.
    calx: of.some(s => s.command.startsWith('calx '))
  }))
}

/** The machines that send every item: three for every version, and one for some. */
function items (some, whole) {
  if (!some.length || whole.includes('item-table')) return [1, 2, 3].map(n => ({ number: n, part: `${n}/3`, last: n === 3, versions: '' }))
  return [{ number: 1, part: `${some.length} version${some.length === 1 ? '' : 's'}`, last: true, versions: some.join(' ') }]
}

/** The outputs of the job, by name: the machines of each job, where an empty list means it doesn't run, and the files they take. */
export function plan (reached) {
  const ofEngine = reached.tests.filter(f => f.startsWith('engine/'))
  const together = reached.all || reached.since || ofEngine.length <= FEW ? [] : ofEngine
  const tests = reached.tests.filter(f => !together.includes(f))
  // What Calx built for part 1 of main is the nearest there is to a few files from all parts.
  const parts = os => !together.length && (reached.all || tests.length > FEW)
    ? Array.from({ length: PARTS[os] }, (_, i) => `${i + 1}/${PARTS[os]}`).map(part => ({ os, part, builds: part }))
    : [{ os, part: '1/1', builds: `1/${PARTS[os]}` }]
  return {
    check: reached.calx.length ? BOTH : [],
    calx: reached.calx,
    fmt: reached.fmt,
    test: reached.tests.length ? BOTH.flatMap(parts) : [],
    together,
    tests,
    plugin: reached.plugin ? BOTH : [],
    sweeps: dealt(reached.sweeps, reached.sweepSome, reached.sweepWhole),
    items: reached.itemTable ? items(reached.sweepSome, reached.sweepWhole) : [],
    harness: reached.harness || reached.docs ? BOTH : [],
    node: reached.node,
    docs: reached.docs,
    packs: reached.packs
  }
}

/** What the run says of it on its page. */
export function inWords (jobs, reached, since) {
  const count = (list, one) => `${list.length} ${one}${list.length === 1 ? '' : 's'}`
  if (reached.all) return ['**Everything runs.**', ...reached.why.slice(0, 20).map(w => `- ${w}`)]
  const rest = since
    ? `What isn't run reads nothing that has changed since ${since}, the last commit of main where every check was green. The nightly runs everything.`
    : '`main` runs all of this on every version when this is merged, and the nightly everything.'
  const lines = [
    [jobs.check.length, `\`calx check\` of ${count(reached.calx, 'file')}, \`calx fmt\` of ${reached.fmt.length}`],
    [jobs.test.length, `\`calx test\` of ${count(reached.tests, 'file')}${jobs.together.length ? `, ${jobs.together.length} of them as one program` : ''}`],
    [jobs.plugin.length, 'the plugin'],
    [jobs.sweeps.length, `the sweeps ${reached.sweeps.join(', ')}`],
    [jobs.items.length, 'every item'],
    [reached.node.length, `${count(reached.node, 'file')} of Node tests`],
    [reached.docs, 'the compatibility chart'],
    [reached.packs, 'every resource pack']
  ]
  const runs = lines.filter(([n]) => n).map(([, what]) => what)
  const left = ['`calx check`', '`calx test`', 'the plugin', 'the sweeps', 'every item', 'the Node tests', 'the compatibility chart', 'the resource packs'].filter((_, i) => !lines[i][0])
  if (reached.sweeps.length) left.push(...Object.keys(SWEEPS).filter(name => !reached.sweeps.includes(name)).map(name => `the sweep ${name}`))
  const [some, reaches] = [reached.sweepSome, reached.versions]
  // These look at every version all the same.
  const whole = [...reached.sweeps, ...reached.itemTable ? ['item-table'] : []].filter(name => WHOLE.includes(name) || reached.sweepWhole.includes(name))
  const versions = some.length && jobs.sweeps.length + jobs.items.length
    ? [`**Versions the sweeps and items look at:** ${some.join(', ')}. ${some.length < reaches.length
      ? `They stand for the ${reaches.length} this change reaches, up to ${reaches.at(-1)}, one of each kind`
      : 'This change reaches no newer one'}. ${whole.length ? `Every version all the same: ${whole.join(', ')}.` : ''}`.trim()]
    : []
  return [`**Runs:** ${runs.join('; ') || 'nothing, as the change reaches no check'}.`,
    `**Not reached, so not run:** ${left.join(', ') || 'nothing'}.`, ...versions,
    rest, ...reached.why.slice(0, 20).map(w => `- ${w}`)]
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [file, option, since] = process.argv.slice(2)
  if (option && (option !== '--since' || !/^[0-9a-f]{40}$/.test(since))) throw new Error('usage: ci-plan.mjs [reach.json [--since <commit>]]')
  let reached = { ...EVERYTHING, why: ['There is nothing to compare with, so everything was asked for.'] }
  if (file) {
    try {
      reached = understood(JSON.parse(fs.readFileSync(file, 'utf8')))
      if (since) reached = { ...reached, sweepSome: [], sweepWhole: [], since: true }
    } catch (e) {
      reached = { ...EVERYTHING, why: [`What the change reaches is not known: ${e.message}`] }
      console.error(`::warning::${reached.why[0].replace(/\s+/g, ' ')}`)
    }
  }
  const jobs = plan(reached)
  for (const [name, value] of Object.entries(jobs)) console.log(`${name}=${JSON.stringify(value)}`)
  const words = inWords(jobs, reached, since).join('\n') + '\n'
  process.stderr.write(words)
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, words)
}
