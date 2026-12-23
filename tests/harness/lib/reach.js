// What a change can reach: which checks could answer differently after it. Everything that wants to run less than the
// whole asks here: `ci`, `bin/check.js` and `versions=reached` of real-client.yml. docs/dev/TESTING.md, "What a change reaches".
//
// It follows who uses whom: the imports and embeds of Calx, the imports of Node, and the files a program names in its text.
// READS has the folders that are read by a pattern, where no program names the file. What it can't judge reaches everything.
// `bin/reach.js --verify` holds it to the files the Node tests and sweeps really open.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const XLATE = 'tools/xlate/xlate.calx'
const DATAGEN = 'tools/datagen/refract_datagen.calx'
const PLUGIN = 'plugin/refract_plugin.calx'
const COMPATIBILITY = 'tests/harness/bin/compatibility.js'
const ITEMS = 'tests/harness/bin/item-table.js'
// What makes the resource packs, and what of the engine it runs for that.
const PACKS = ['tools/textures/build.js', 'tools/textures/pack.calx']
// What runs the engine's tests as one program: all of them, when it isn't the same any more.
const ENGINE_TESTS = 'tests/harness/bin/engine-tests.js'
const VERSIONS = 'tests/harness/lib/versions.js'
// They name every step to look one up by its number, and use none.
const LISTS_THEM = 'engine/steps/all.calx'

/** The programs of `ci`'s job "Every packet on every version" that send packets through xlate. */
export const SWEEPS = ['block-states', 'items', 'texts', 'tags', 'statistics', 'commands', 'entities', 'sounds', 'slowest']
const sweepFile = (name) => `tests/harness/bin/${name}.js`

// Plugins that a scene asks for beside Refract. real-client.yml and reads.yml build them, and `ci` never does.
const ONLY_VISITS = /^tests\/harness\/plugins\//

/** Who reads the files of a folder without naming them. */
const READS = [
  [/^data\/supplement\//, [VERSIONS, 'tests/harness/lib/entity-table.js', 'tools/textures/data.js', 'engine/steps/s778_779/step_test.calx', DATAGEN]],
  [/^data\/registries\//, ['tools/registries/lists.mjs', DATAGEN]],
  [/^data\/semantics\//, ['tests/harness/lib/semantics.js']],
  [/^tests\/fixtures\//, ['tests/harness/lib/fixtures.js', 'tests/harness/lib/semantic-prelude.js']],
  [/^tests\/harness\/scenes\//, ['tests/harness/bin/real-client.js']],
  [ONLY_VISITS, ['tests/harness/bin/real-client.js']],
  // `refract_datagen --check` compares what it makes with these.
  [/^(docs\/steps\/(diff|mappings)|engine\/gen|engine\/mappings|tools\/datagen\/mappings)\//, [DATAGEN]],
  [/^plugin\/(plugin\.toml|capabilities\.toml|build\.sh|description\.md)$|^(LICENSE|NOTICE)$/, [PLUGIN]]
]
/** They ask about the repository as it is, so they open every file. A change to what they test reaches them by its ties. */
export const ASKS_ALL = new Set(['tests/harness/test/reach.test.js', 'tests/harness/test/check.test.js', '.github/scripts/ci-plan.test.mjs'])
// Whatever decides how the checks themselves run, and this program.
const EVERYTHING = /^\.git(?!hub\/)|(^|\/)(package(-lock)?\.json|calx\.toml|calx\.lock)$|^plugin\/get-sdk\.sh$|^tests\/harness\/(lib\/(reach|reads)|bin\/reach)\.js$/
const ON_GITHUB = /^\.github\//
const CI = '.github/workflows/ci.yml'
// Read by people. A program that does read one names it, and then it counts.
const FOR_PEOPLE = /^(docs|assets)\/|\.md$|\.java$|^upstream\/probe\/|(^|\/)\.gitignore$/

const inCi = (file) => /^(engine|plugin|tools)\/.*\.calx$/.test(file)
const isCode = (file) => /\.(js|mjs|cjs)$/.test(file)
const isCalxTest = (file) => /_test\.calx$/.test(file)
/** The Node tests that `ci` runs. */
export const isNodeTest = (file) => /^(tests\/harness\/test|tools\/(textures|registries)|upstream|\.github\/scripts)\/[^/]+\.test\.(js|mjs)$/.test(file)
const isTest = (file) => isCalxTest(file) || isNodeTest(file)
/** The newest protocol the step a file is in serves, or null. */
const servedBy = (file) => { const step = /^engine\/steps\/s0*(\d+)_\d+\//.exec(file); return step ? Number(step[1]) : null }
const hasTests = (text) => /^[ \t]*@test(\s|$)/m.test(text)

// A comment that names a file doesn't read it.
const withoutComments = (text) => text.replace(/^\s*(\/\/|\/\*|\*).*$/gm, '').replace(/(^|\s)\/\/.*$/gm, '')
// Nor does an import in the text of a file that a Calx program writes.
const withoutTexts = (text) => text.replace(/#"\r?\n[^]*?\n[ \t]*"#/g, '""')
const named = (text) => new Set([...withoutComments(text).matchAll(/[\w@.-]+(?:\/[\w@.-]+)*\.\w+/g)].map(([name]) => name.replace(/^(\.{1,2}\/)+/, '')))

// One client of each kind, by the way they are spoken to, and how many versions are as quick as that.
export const KINDS = [47, 340, 404, 498, 578, 754, 758, 763, 767, 769, 774, 777]
export const QUICK = 16
/** Those of `protocols`, oldest first, that stand for the rest: one of each kind, and the newest, which is nearest to the change. */
export const oneOfEach = (protocols) => protocols.filter((p, i) => KINDS.includes(p) || i === protocols.length - 1)

const known = new WeakMap()
/**
 * `{ <file>: [<files that use it>] }` for the files in `sources`, `{ <file>: <its text, or null when nobody needs it> }`.
 * Throws at an import it can't follow.
 */
export function graph (sources) {
  if (known.has(sources)) return known.get(sources)
  const users = Object.fromEntries(Object.keys(sources).map(f => [f, []]))
  const uses = (file, one) => { if (one in users && one !== file && !users[one].includes(file)) users[one].push(file) }
  const packages = Object.keys(sources).filter(f => f.endsWith('/calx.toml')).map(f => path.posix.dirname(f))
  const byEnd = new Map()
  for (const file of Object.keys(sources)) {
    const parts = file.split('/')
    for (let i = 0; i < parts.length; i++) {
      const end = parts.slice(i).join('/')
      byEnd.set(end, [...byEnd.get(end) ?? [], file])
    }
  }
  const namesOf = (file, text, wanted = () => true) => { for (const name of named(text)) if (wanted(name)) for (const one of byEnd.get(name) ?? []) uses(file, one) }

  for (const [file, text] of Object.entries(sources)) {
    if (text === null || EVERYTHING.test(file) || (ON_GITHUB.test(file) && !isNodeTest(file))) continue
    if (inCi(file)) {
      const root = packages.find(p => file.startsWith(`${p}/`))
      if (!root) throw new Error(`${file} is in no package`)
      for (const [, name] of withoutTexts(text).matchAll(/^\s*(?:pub\s+)?import\s+([\w.]+)/gm)) {
        const parts = name.replace(/\.$/, '').split('.')
        if (parts[0] === 'std' || parts[0] === 'calcite') continue
        const at = parts[0] === 'refract' ? 'engine' : root
        const rest = parts[0] === 'refract' ? parts.slice(1) : parts
        let found = null
        // A name after the module's own may be one thing in it.
        for (let n = rest.length; n && !found; n--) found = [`${at}/${rest.slice(0, n).join('/')}.calx`].find(f => f in sources)
        // `import refract` alone is the engine's own entry.
        if (!found && !rest.length) found = 'engine/refract.calx'
        if (!found) throw new Error(`${file} imports ${name}, which is no file`)
        uses(file, found)
      }
      for (const [, name] of text.matchAll(/\bembed\("([^"]+)"\)/g)) uses(file, path.posix.join(path.posix.dirname(file), name))
      if (/^\s*import\s+std\.fs\b/m.test(text)) namesOf(file, text, name => name.includes('/'))
    } else if (isCode(file)) {
      // An import says which file it is, so its name isn't looked up among all that are called the same.
      namesOf(file, text.replace(/(?:\bfrom|\bimport)\s*\(?\s*['"](\.[^'"]+)['"]/g, (_, name) => {
        uses(file, path.posix.join(path.posix.dirname(file), name))
        return ''
      }))
    }
  }
  for (const file of Object.keys(sources)) for (const [folder, readers] of READS) if (folder.test(file)) for (const reader of readers) uses(reader, file)
  for (const sweep of [...SWEEPS.map(sweepFile), ITEMS]) uses(sweep, XLATE)
  known.set(sources, users)
  return users
}

/** Everything in `from` and all that uses it. `skip(user, used)` leaves a tie out. */
function closure (from, users, skip = () => false) {
  const start = new Set(from)
  const seen = new Set(from)
  // A Node program that names a Calx file reads its text, which doesn't change with what that file imports. Only xlate is run.
  const reads = (user, used) => inCi(used) && !inCi(user) && used !== XLATE && !start.has(used)
  for (const file of seen) for (const user of users[file] ?? []) if (!reads(user, file) && !skip(user, file)) seen.add(user)
  return seen
}

/**
 * Every file the answer of `check` hangs on, itself included: what it uses, and what that uses.
 * With the same contents in all of them it says the same.
 */
export function needs (check, users, { translator = true } = {}) {
  let used = turned.get(users)
  if (!used) {
    used = {}
    for (const [file, by] of Object.entries(users)) for (const user of by) (used[user] ??= []).push(file)
    turned.set(users, used)
  }
  const from = (start, stop) => {
    const seen = new Set([start])
    for (const file of seen) if (!stop(file)) for (const one of used[file] ?? []) seen.add(one)
    return seen
  }
  if (inCi(check)) return from(check, () => false)
  // As in `closure`: of a Calx file that a Node program reads, only the text counts. But xlate is run.
  const seen = from(check, inCi)
  if (translator && seen.has(XLATE)) for (const file of from(XLATE, () => false)) seen.add(file)
  return seen
}
const turned = new WeakMap()

/** Those of `calx` that no other of them imports. The compiler checks all of what a file imports, tests and unused things too. */
const entries = (calx, users) => calx.filter(f => !users[f].some(user => inCi(user) && calx.includes(user)))

const onGithub = new WeakMap()
/** The files `ci.yml` uses, and those the other workflows use, as two sets. */
function githubFiles (sources) {
  if (!onGithub.has(sources)) {
    const ofCi = usedOnGithub([CI], sources)
    onGithub.set(sources, { ofCi, ofOthers: usedOnGithub(Object.keys(sources).filter(f => /^\.github\/workflows\//.test(f) && !ofCi.has(f)), sources) })
  }
  return onGithub.get(sources)
}

/** The files under `.github` that the workflows in `from` use, themselves included: what each names, and what that names. */
export function usedOnGithub (from, sources) {
  const there = Object.keys(sources).filter(f => ON_GITHUB.test(f))
  const seen = new Set(from.filter(f => f in sources))
  for (const file of seen) {
    // A comment that only tells of another file doesn't use it.
    const text = (sources[file] ?? '').split('\n').filter(line => !/^\s*(#|\/\/|\*|\/\*)/.test(line)).join('\n')
    for (const one of there) {
      const name = one.endsWith('/action.yml') ? path.posix.dirname(one) : path.posix.basename(one)
      if (text.includes(name)) seen.add(one)
    }
  }
  return seen
}

/** The newest release of each protocol, oldest first, from the table in versions.js: `[[47, '1.8.9'], ...]`. */
export function releases (table) {
  return [...table.matchAll(/^ {2}\[(\d+), \[.*'([\d.]+)'\]\],?\r?$/gm)].map(([, protocol, version]) => [Number(protocol), version]).sort((a, b) => a[0] - b[0])
}

/**
 * What `changed` files can reach among `sources`, as `bin/reach.js` prints it. Paths are from the repository's root.
 * @param {string[]} changed
 * @param {Record<string, string | null>} sources
 */
export function reach (changed, sources) {
  const files = Object.keys(sources)
  const every = releases(sources[VERSIONS])
  let users
  const all = (why) => ({
    all: true,
    why,
    fmt: files.filter(inCi),
    calx: users ? entries(files.filter(inCi), users) : files.filter(inCi),
    tests: files.filter(f => inCi(f) && hasTests(sources[f])),
    sweeps: [...SWEEPS, 'refract_datagen'],
    sweepVersions: every.map(([, v]) => v),
    sweepSome: [],
    sweepWhole: [],
    itemTable: true,
    plugin: true,
    harness: true,
    node: files.filter(isNodeTest),
    docs: true,
    packs: true,
    versions: every.map(([, v]) => v)
  })

  const why = []
  try { users = graph(sources) } catch (e) { return all([e.message]) }
  const { ofCi, ofOthers } = githubFiles(sources)
  for (const file of changed) {
    const known = file in sources
    if (!ONLY_VISITS.test(file) && (EVERYTHING.test(file) || ofCi.has(file))) why.push(`${file}: decides how the checks run`)
    // The other workflows and what only they use. A Node test that reads one names it.
    else if (known && (ofOthers.has(file) || (ON_GITHUB.test(file) && isNodeTest(file)))) continue
    else if (ON_GITHUB.test(file)) why.push(`${file}: ${known ? 'nothing says who uses it' : 'is gone, and nobody can say who used it'}`)
    else if (!known && !FOR_PEOPLE.test(file) && !isTest(file)) why.push(`${file}: is gone, and nobody can say who used it`)
    else if (known && !inCi(file) && !isCode(file) && !FOR_PEOPLE.test(file) && !users[file].length) why.push(`${file}: nothing says who reads it`)
  }
  if (why.length) return all(why)

  const reached = closure(changed.filter(f => f in sources), users)
  // Which clients a change in the engine can touch: the newest step among those that use it counts.
  const serves = closure(changed.filter(f => /^(engine|plugin)\//.test(f) && f in sources && !f.endsWith('.md') && !isTest(f)), users,
    (user) => !inCi(user) || isCalxTest(user) || user === LISTS_THEM || !/^(engine|plugin)\//.test(user))
  const newest = Math.max(0, ...[...serves].map(file => servedBy(file) ?? Infinity))
  const served = every.filter(([protocol]) => protocol <= newest).map(([protocol]) => protocol)
  const named = (protocols) => every.filter(([protocol]) => protocols.includes(protocol)).map(([, v]) => v)
  const versions = named(served)
  // A sweep that is itself another one now has to see every version again.
  const itself = closure(changed.filter(f => f in sources), users, (user, used) => used === XLATE)
  const swept = [...SWEEPS.map(sweepFile), ITEMS]
  // Nor does another translator say which versions it treats as before.
  const around = closure(changed.filter(f => f in sources && !/^(engine|plugin)\//.test(f)), users)
  const translator = around.has(XLATE)
  const node = files.filter(f => isNodeTest(f) && reached.has(f))
  // Only steps say which clients are far from them. What else a sweep uses can touch all of them.
  const some = newest !== Infinity && !translator && swept.some(f => reached.has(f)) ? named(served.length > QUICK ? oneOfEach(served) : served) : []
  return {
    all: false,
    why: changed.map(file => {
      const by = [...closure([file], users)].length - 1
      return `${file}: ${file in sources ? `used by ${by || 'no'} file${by === 1 ? '' : 's'}` : 'is gone'}`
    }),
    fmt: changed.filter(f => inCi(f) && f in sources),
    calx: entries(files.filter(f => inCi(f) && reached.has(f)), users),
    tests: files.filter(f => inCi(f) && (reached.has(f) || (f.startsWith('engine/') && around.has(ENGINE_TESTS))) && hasTests(sources[f])),
    sweeps: [...SWEEPS.filter(name => reached.has(sweepFile(name))), ...reached.has(DATAGEN) ? ['refract_datagen'] : []],
    sweepVersions: swept.some(f => itself.has(f)) || translator ? every.map(([, v]) => v) : swept.some(f => reached.has(f)) ? versions : [],
    // The versions a pull request's sweeps look at, `[]` for all of them, and the sweeps that see all anyhow, as they are another program now.
    sweepSome: some,
    sweepWhole: some.length ? [...SWEEPS.filter(name => itself.has(sweepFile(name))), ...itself.has(ITEMS) ? ['item-table'] : []] : [],
    itemTable: reached.has(ITEMS),
    plugin: reached.has(PLUGIN),
    harness: node.length > 0,
    node,
    docs: reached.has(COMPATIBILITY),
    packs: PACKS.some(f => reached.has(f)),
    versions
  }
}

const git = (root, ...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean)

/** The files of the repository at `root` as they are on disk, with the text of those that can use another. */
export function readSources (root) {
  const listed = new Set(git(root, '-c', 'core.quotepath=off', 'ls-files', '--cached', '--others', '--exclude-standard'))
  const there = [...listed].filter(f => fs.existsSync(path.join(root, f))).sort()
  return Object.fromEntries(there.map(f => [f, inCi(f) || isCode(f) || (ON_GITHUB.test(f) && /\.(yml|sh)$/.test(f)) ? fs.readFileSync(path.join(root, f), 'utf8') : null]))
}

/** The files that differ between `base` and `head`, or between `base` and what is on disk. A renamed one is there under both names. */
export function changedFiles (root, base, head) {
  const diff = ['-c', 'core.quotepath=off', 'diff', '--name-only', '--no-renames']
  if (head) return git(root, ...diff, base, head)
  return [...new Set([...git(root, ...diff, base), ...git(root, '-c', 'core.quotepath=off', 'ls-files', '--others', '--exclude-standard')])]
}

/** Where this branch left `main`. */
export const mergeBase = (root, main = 'origin/main') => git(root, 'merge-base', main, 'HEAD')[0]
