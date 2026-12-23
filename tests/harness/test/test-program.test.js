import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { cameOf, chosen, faultHeard, opened, rootOf, runAll, testProgram, whatFailed } from '../lib/test-program.js'

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'refract-tests-'))

test('a test becomes a function others may call, on the line it was on', () => {
  const text = 'module a.b\n\n@test\nfn one() {\n    assert(true)\n}\n\n@test\nfn two() ! Error {\n}\n\n@test\r\nfn three() { one() }\n'
  const { open, tests } = opened(text)
  assert.equal(open, 'module a.b\n\n\npub fn one() {\n    assert(true)\n}\n\n\npub fn two() ! Error {\n}\n\n\r\npub fn three() { one() }\n')
  assert.deepEqual(tests, [{ name: 'one', fails: false }, { name: 'two', fails: true }, { name: 'three', fails: false }])
  // One that would be left out unseen is an error.
  assert.throws(() => opened('@test\npub fn one() {\n}\n'), /a way/)
})

test('the copy of the engine has every test, and follows the sources', () => {
  const [root, into] = [folder(), folder()]
  const at = (file) => path.join(root, 'engine', file)
  const write = (file, text) => { fs.mkdirSync(path.dirname(at(file)), { recursive: true }); fs.writeFileSync(at(file), text) }
  try {
    write('wire.calx', 'module wire\n\n@test\nfn reads() ! Error {\n}\n\n@test\nfn writes() {\n}\n')
    write('steps/looks_test.calx', 'module steps.looks_test\n\n@test\nfn shows() {\n}\n\n@test\nfn hides() {\n}\n')
    write('plain.calx', 'module plain\n')
    write('gen/looks.bin', 'x')
    const { program, names } = testProgram(root, into)
    const text = fs.readFileSync(program, 'utf8')
    assert.equal(text, `module all_the_tests

import steps.looks_test.{shows as t0_0, hides as t0_1}
import wire.{reads as t1_0, writes as t1_1}

@test
fn f0_of_shows() ! Error {
    t0_0()
}

@test
fn f0_of_hides() ! Error {
    t0_1()
}

@test
fn f1_of_wire() ! Error {
    try t1_0()
    t1_1()
}
`)
    assert.equal(fs.readFileSync(path.join(into, 'engine/gen/looks.bin'), 'utf8'), 'x')
    // What is the same isn't written again, or Calx would look at it again, and what is gone goes.
    const when = fs.statSync(program).mtimeMs
    fs.rmSync(at('plain.calx'))
    testProgram(root, into)
    assert.equal(fs.statSync(program).mtimeMs, when)
    assert.equal(fs.existsSync(path.join(into, 'engine/plain.calx')), false)

    const said = (...lines) => Object.fromEntries(cameOf(lines.join('\n'), names))
    const [looks, wire] = ['engine/steps/looks_test.calx', 'engine/wire.calx']
    assert.deepEqual(said('ok    f0_of_shows', 'ok    f0_of_hides', 'ok    f1_of_wire'), { [looks]: null, [wire]: null })
    // Of a long one it is known which test failed. Of another the whole file is run again.
    assert.deepEqual(said('ok    f0_of_shows', 'FAIL  f0_of_hides: exit code 1', 'FAIL  f1_of_wire: exit code 1'), { [looks]: ['hides'], [wire]: [] })
    assert.deepEqual(said("engine/wire.calx:3: error: something's wrong"), { [looks]: ['shows', 'hides'], [wire]: [] })
  } finally { for (const dir of [root, into]) fs.rmSync(dir, { recursive: true, force: true }) }
})

// `calx test` as a stand-in: what each of its runs says, and whether it ended.
async function played ({ together, alone = {}, files = [], pieces = [], confirm = true }) {
  const { names } = rootOf([
    { file: 'engine/steps/looks_test.calx', module: 'steps.looks_test', tests: [{ name: 'shows' }, { name: 'hides' }] },
    { file: 'engine/wire.calx', module: 'wire', tests: [{ name: 'reads' }, { name: 'writes' }] },
    { file: 'engine/words.calx', module: 'words', tests: [{ name: 'splits' }] }
  ])
  const [said, asked] = [[], []]
  const answer = (text, ended = true) => ({ said: text.replaceAll(';', '\n'), ended })
  const { passed, all, failed } = await runAll(chosen(names, files, pieces), {
    together: async (picks) => { asked.push(picks.join(' ')); return answer(...together.shift()) },
    alone: confirm && (async (file, tests) => { asked.push([file, ...tests].join(' ')); return answer(...alone[file]) }),
    say: (text) => said.push(text)
  })
  return { passed, all, failed, asked, said: said.join('\n') }
}
const [shows, hides, wire, words] = ['f0_of_shows', 'f0_of_hides', 'f1_of_wire', 'f2_of_words']
const both = `ok    ${shows};ok    ${hides}`

test('what fails in the one program counts when it fails by itself too', async () => {
  const good = await played({ together: [[`${both};ok    ${wire};ok    ${words};4 passed, 0 failed`]] })
  assert.deepEqual([good.passed, good.all, good.failed, good.asked], [5, 5, [], ['f0_of_ f1_of_ f2_of_']])

  const together = [`ok    ${shows};FAIL  ${hides}: exit code 1;FAIL  ${wire}: exit code 1;ok    ${words}`]
  const alone = { 'engine/steps/looks_test.calx': ['ok    hides;1 passed, 0 failed'], 'engine/wire.calx': ['ok    reads;FAIL  writes: 1 is not 2;1 passed, 1 failed'] }
  const bad = await played({ together: [together], alone })
  // Of a long file only the test that failed is run again.
  assert.deepEqual([bad.passed, bad.failed, bad.asked.slice(1)], [4, ['engine/wire.calx'], ['engine/steps/looks_test.calx hides', 'engine/wire.calx']])
  assert.match(bad.said, /::warning file=engine\/steps\/looks_test\.calx::.* passes by itself: hides/)
  assert.match(bad.said, /FAIL {2}writes: 1 is not 2[^]*::error file=engine\/wire\.calx::.*: writes$/m)
})

test('a test that never ran is red, whatever calx says of the others', async () => {
  // Both times the program was gone before the last test, and the tally tells only of those that ran.
  const { passed, all, failed, said } = await played({ together: [[`${both};ok    ${wire};3 passed, 0 failed`]], alone: { 'engine/words.calx': ['0 passed, 0 failed'] } })
  assert.deepEqual([passed, all, failed], [4, 5, ['engine/words.calx']])
  assert.match(said, /Never ran in engine\/words\.calx: splits/)
  // Nor does one that doesn't compile pass for one without tests.
  const broken = ['engine/wire.calx:3: error: no such name']
  const files = ['engine/steps/looks_test.calx', 'engine/wire.calx', 'engine/words.calx']
  const none = await played({ together: [broken], alone: Object.fromEntries(files.map(f => [f, broken])) })
  assert.deepEqual([none.passed, none.failed], [0, files])
  assert.match(none.said, /^Nothing has passed\. It said:\nengine\/wire\.calx:3: error/)
})

test('one that never ends is named, and the others run without it', async () => {
  const { passed, failed, asked, said } = await played({ together: [[both, false], [`ok    ${words}`]], alone: { 'engine/wire.calx': ['ok    reads', false] } })
  assert.deepEqual([passed, failed, asked], [4, ['engine/wire.calx'], ['f0_of_ f1_of_ f2_of_', 'f2_of_', 'engine/wire.calx']])
  assert.match(said, /engine\/wire\.calx doesn't end\. The others go on/)
  assert.match(said, /writes in engine\/wire\.calx never ended/)
})

test('by hand a test is found by a piece of its name, and what failed is said once', async () => {
  const one = await played({ together: [[`ok    ${hides}`]], pieces: ['hid', 'nothing'], confirm: false })
  assert.deepEqual([one.passed, one.all, one.failed, one.asked], [1, 1, [], [hides]])
  // A file that is one process runs whole, so all its tests are asked for.
  const two = await played({ together: [[`FAIL  ${wire}: exit status 101;    panic at engine/wire.calx:5:3: 1 is not 2;0 passed, 1 failed`]], files: ['engine/wire.calx'], pieces: ['writes'], confirm: false })
  assert.deepEqual([two.passed, two.all, two.failed, two.asked], [0, 2, ['engine/wire.calx'], ['f1_of_']])
  assert.equal(two.said, `FAIL  ${wire}: exit status 101\n    panic at engine/wire.calx:5:3: 1 is not 2`)
  assert.equal(chosen(new Map([['engine/wire.calx', { tests: ['reads'], all: [wire] }]]), [], ['nothing']).size, 0)
})

test('the first file with a fault ends the run, once all of its tests have been heard', () => {
  const said = [`ok    ${shows}`, `FAIL  ${hides}: exit status 101`, '    panic at engine/steps/looks_test.calx:5:3: 1 is not 2', 'ok    f0_of_glows', `ok    ${wire}`]
  const enough = faultHeard()
  assert.deepEqual(said.map(line => enough(line)), [false, false, false, false, true])
  assert.equal(whatFailed(said.join('\n')), said.slice(1, 3).join('\n'))
  assert.equal(whatFailed(said.join('\n'), [wire]), '')
  // One that couldn't start says nothing about the test.
  const never = `FAIL  ${words}: it couldn't start`
  assert.deepEqual([faultHeard()(never), whatFailed(never), whatFailed(never, [words])], [false, never, ''])
})
