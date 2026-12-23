// The engine's tests as one program. `calx test` takes one file and builds the whole engine around it, so a change that reaches 270 of
// them started the compiler 270 times. Here a copy of the engine is written in which a test is a function other modules may call, with
// one more module that calls them all, and that is compiled once.
import fs from 'node:fs'
import path from 'node:path'

/** They take many times as long as the others, so each test in them has a process of its own, and they begin first. */
const LONG = ['engine/steps/looks_test.calx', 'engine/textures/making.calx', 'engine/steps/stand_in_test.calx', 'engine/steps/dig_speed_test.calx', 'engine/dig_speed.calx']
const ROOT = 'all_the_tests'

/** A source whose tests other modules may call, with every line where it was, and their names. */
export function opened (text) {
  const tests = []
  const open = text.replace(/^@test(\r?\n)fn (\w+)\(\)( ! \w+)?/gm, (_, end, name, error = '') => {
    tests.push({ name, fails: error !== '' })
    return `${end}pub fn ${name}()${error}`
  })
  // One in a form this doesn't know would be left out, and nobody would see it.
  if (/^\s*@test\b/m.test(open)) throw new Error('a test is written in a way lib/test-program.js doesn\'t know')
  return { open, tests }
}

/** The module that calls the tests of `modules`, `{ file, module, tests }`, and for each file the names of what it runs there. */
export function rootOf (modules) {
  const rank = ({ file }) => { const i = LONG.indexOf(file); return i < 0 ? LONG.length : i }
  const names = new Map()
  const [imports, calls] = [[], []]
  for (const [i, { file, module, tests }] of [...modules].sort((a, b) => rank(a) - rank(b)).entries()) {
    imports.push(`import ${module}.{${tests.map((t, j) => `${t.name} as t${i}_${j}`).join(', ')}}`)
    const call = (t, j) => `    ${t.fails ? 'try ' : ''}t${i}_${j}()`
    const long = rank({ file }) < LONG.length
    const parts = long ? tests.map((t, j) => [call(t, j)]) : [tests.map(call)]
    // `calx test` picks by a piece of the name, so each file's begins with what no other name has in it.
    const pick = `f${i}_of_`
    names.set(file, { pick, all: long ? tests.map(t => pick + t.name) : [pick + module.replaceAll('.', '_')], tests: tests.map(t => t.name), long })
    parts.forEach((lines, j) => calls.push('', '@test', `fn ${names.get(file).all[j]}() ! Error {`, ...lines, '}'))
  }
  return { text: [`module ${ROOT}`, '', ...imports, ...calls, ''].join('\n'), names }
}

/**
 * Writes that copy of the engine into `into`, or what has changed in it, and returns the program's file and the names of each file's
 * tests in it.
 */
export function testProgram (root, into) {
  const [from, to] = [path.join(root, 'engine'), path.join(into, 'engine')]
  const modules = []
  const here = new Set()
  const put = (file, data) => {
    here.add(path.normalize(file))
    const at = path.join(to, file)
    if (fs.existsSync(at) && fs.readFileSync(at).equals(data)) return
    fs.mkdirSync(path.dirname(at), { recursive: true })
    fs.writeFileSync(at, data)
  }
  for (const entry of fs.readdirSync(from, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const file = path.relative(from, path.join(entry.parentPath, entry.name))
    const data = fs.readFileSync(path.join(from, file))
    if (!file.endsWith('.calx')) { put(file, data); continue }
    const text = data.toString()
    const { open, tests } = opened(text)
    put(file, Buffer.from(open))
    if (tests.length) modules.push({ file: `engine/${file.replaceAll('\\', '/')}`, module: /^module ([\w.]+)/m.exec(text)[1], tests })
  }
  const { text, names } = rootOf(modules)
  put(`${ROOT}.calx`, Buffer.from(text))
  for (const entry of fs.readdirSync(to, { recursive: true, withFileTypes: true })) {
    const at = path.join(entry.parentPath, entry.name)
    if (entry.isFile() && !here.has(path.relative(to, at))) fs.rmSync(at)
  }
  return { program: path.join(to, `${ROOT}.calx`), names }
}

/**
 * What came of each file of `names`, by what `calx test` said: null when all its tests passed, and otherwise the tests to run again by
 * themselves, which are none in particular when they ran in one process.
 */
export function cameOf (said, names) {
  const ok = new Set(said.split('\n').flatMap(line => /^ok {4}(\w+)\s*$/.exec(line)?.[1] ?? []))
  return new Map([...names].map(([file, { all, tests, long }]) => {
    const failed = all.flatMap((name, i) => ok.has(name) ? [] : [tests[i]])
    return [file, failed.length ? long ? failed : [] : null]
  }))
}

// So many files are run by themselves at most, and with so many tests that never end the rest isn't waited for. It is red then anyway.
const [ALONE, STUCK] = [20, 3]
const list = (names) => names.slice(0, 5).join(', ') + (names.length > 5 ? ` and ${names.length - 5} more` : '')

/**
 * The lines of `calx test` that tell of a test that failed, or `''`: its own, and what it wrote, which is indented. With `names` only of
 * those tests, and not of one that couldn't start, which says nothing about the test.
 */
export function whatFailed (said, names) {
  let failing = false
  return said.split('\n').filter(line => {
    if (!line.startsWith('    ')) failing = names ? names.some(name => line.startsWith(`FAIL  ${name}:`)) && !line.endsWith("it couldn't start") : line.startsWith('FAIL  ')
    return failing
  }).join('\n')
}

/** Is given the lines of the one program as they come, and says so when a test has failed and all tests of its file have been heard. */
export function faultHeard () {
  let failing
  return (line) => {
    const [, how, file] = /^(ok|FAIL) +(f\d+_of_)/.exec(line) ?? []
    if (failing) return file !== undefined && file !== failing
    if (how === 'FAIL' && !line.endsWith("it couldn't start")) failing = file
    return false
  }
}

/** What the compiler and the tests say of the copy in `into`, said of the source, which is the same line for line. */
export const ofSource = (said, into) => said.replaceAll(`${into.replaceAll('\\', '/')}/`, '')

/**
 * Those of `names` whose file is one of `files`, or all of them when there are none, with the tests that have one of `pieces` in their
 * name. Where a whole file is one process, all its tests run when one of them is meant.
 */
export function chosen (names, files, pieces) {
  const some = new Map()
  for (const [file, its] of names) {
    const meant = its.tests.map(name => !pieces.length || pieces.some(piece => name.includes(piece)))
    if ((files.length && !files.includes(file)) || !meant.includes(true)) continue
    const all = its.long && meant.includes(false)
    some.set(file, all ? { ...its, picks: its.all.filter((_, i) => meant[i]), all: its.all.filter((_, i) => meant[i]), tests: its.tests.filter((_, i) => meant[i]) } : its)
  }
  return some
}

/**
 * Runs the tests of `names` as one program: `{ passed, all, failed }`, the last with the files. A test has passed only when `calx test`
 * said so by its name, so one that never ran is missing and its file is red. `together(picks)` runs `calx test` and answers
 * `{ said, ended }`, where `ended` is false when it had to be stopped because it said nothing more. With `alone(file, tests)`, which
 * answers the same, what fails runs once more by itself, and that counts. `say` takes the lines for whoever reads the log.
 */
export async function runAll (names, { together, alone, say, jobs = 4 }) {
  const left = new Map([...names].map(([file, { tests }]) => [file, new Set(tests)]))
  const missing = () => [...names.keys()].filter(file => left.get(file).size)
  const count = () => [...left.values()].reduce((sum, tests) => sum + tests.size, 0)
  const all = count()

  // One that never ends holds up what the others have to say. So it is left out, and the rest runs again, compiled as it is.
  const stuck = []
  for (let now = names; now.size;) {
    const { said, ended } = await together([...now.values()].flatMap(({ pick, picks }) => picks ?? [pick]))
    for (const [file, failed] of cameOf(said, now)) if (!failed) left.get(file).clear(); else if (failed.length) left.set(file, new Set(failed))
    // What failed and why, or all of it when it doesn't even compile.
    if (whatFailed(said)) say(whatFailed(said))
    else if (missing().length === names.size) say(`Nothing has passed. It said:\n${said.trim().split('\n').slice(0, 40).join('\n')}`)
    if (ended) break
    const heard = new Set(said.split('\n').flatMap(line => /^(?:ok {4}|FAIL {2})(\w+)/.exec(line)?.[1] ?? []))
    // They are told in this order, so it is the first of which nothing is known.
    const one = [...now].find(([, { all }]) => all.some(name => !heard.has(name)))?.[0]
    if (!one || stuck.push(one) === STUCK) break
    say(`${one} doesn't end. The others go on without it.`)
    now = new Map([...now].filter(([file]) => file !== one && left.get(file).size))
  }
  if (!alone) return { passed: all - count(), all, failed: missing() }
  say(`${all - count()} of ${all} tests passed as one program`)

  const failed = []
  const waiting = [...stuck, ...missing().filter(file => !stuck.includes(file))]
  const more = waiting.splice(ALONE)
  await Promise.all(Array.from({ length: jobs }, async () => {
    for (let file; (file = waiting.shift());) {
      const before = [...left.get(file)]
      const { said, ended } = await alone(file, names.get(file).long ? before : [])
      for (const [, name] of said.matchAll(/^ok {4}(\w+)\s*$/gm)) left.get(file).delete(name)
      const still = [...left.get(file)]
      if (!still.length) { say(`::warning file=${file}::This failed in one program with the other tests, and passes by itself: ${list(before)}`); continue }
      failed.push(file)
      const unheard = still.filter(name => !new RegExp(`^FAIL {2}${name}\\b`, 'm').test(said))
      say([`::group::calx test ${file} failed`, ...said.split('\n').filter(line => !line.startsWith('ok    ')), '::endgroup::',
        ...ended || !unheard.length ? [] : [`${unheard.shift()} in ${file} never ended`],
        ...unheard.length ? [`Never ran in ${file}: ${list(unheard)}`] : [],
        `::error file=${file}::calx test failed for ${file}: ${list(still)}`].join('\n'))
    }
  }))
  if (more.length) say(`::error::${more.length} more files failed or never ran, and weren't run by themselves: ${more.join(' ')}`)
  return { passed: all - count(), all, failed: [...failed, ...more] }
}
