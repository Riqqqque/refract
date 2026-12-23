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
    names.set(file, { pick, all: parts.map((_, j) => `${pick}${module.replaceAll('.', '_')}_${j}`), tests: tests.map(t => t.name), long })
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
