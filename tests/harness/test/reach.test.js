import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { SWEEPS, graph, reach, readSources, releases } from '../lib/reach.js'
import { repoRoot } from '../lib/paths.js'

const table = "  [47, ['1.8.8', '1.8.9']],\n  [340, ['1.12.2']],\n  [755, ['1.17']],\n  [765, ['1.20.4']],\n  [779, ['26.4.1']]\n"
const program = "import { translate } from '../lib/sweep.js'\n"
const sources = {
  'engine/calx.toml': null,
  'plugin/calx.toml': null,
  'plugin/capabilities.toml': null,
  'tools/xlate/calx.toml': null,
  'tools/datagen/calx.toml': null,
  'engine/pipeline.calx': 'import steps.all.{step_between}\nimport steps.s755_756.words.{one}\n',
  'engine/wire.calx': '@test\nfn t() {}\n',
  'engine/gen/looks.bin': null,
  'engine/gen/looks.calx': 'pub const LOOKS: [u8; 3] = embed("looks.bin")\n',
  'engine/steps/all.calx': 'import steps.s047_107.entry as s047_107\nimport steps.s755_756.entry as s755_756\n',
  'engine/steps/chain_test.calx': 'import pipeline.{run}\n\n@test\nfn t() {}\n',
  'engine/steps/s047_107/entry.calx': 'import steps.s340_393.items\nimport wire.{Reader}\n',
  'engine/steps/s340_393/items.calx': 'import wire.{\n    Reader,\n}\n',
  'engine/steps/s755_756/entry.calx': 'import std.json.{Json}\n',
  'engine/steps/s755_756/words.calx': '',
  'engine/steps/s765_766/entry.calx': 'import steps.s340_393.items.{egg}\n',
  'engine/steps/s765_766/entry_test.calx': 'import steps.s755_756.entry\n@test\nfn t() {}\n',
  'plugin/translate.calx': 'import refract.pipeline.{run}\nimport profile.{Profile}\n',
  'plugin/profile.calx': '',
  'plugin/refract_plugin.calx': 'import calcite.abi\nimport translate\n',
  'tools/xlate/xlate.calx': 'import refract.pipeline.{run}\n',
  'tools/datagen/emit.calx': 'const HEAD: str = #"\nmodule gen.packets\n\nimport nowhere.{State}\n"#\n',
  'tools/datagen/refract_datagen.calx': 'import emit.{HEAD}\n',
  'tests/harness/lib/versions.js': table,
  'tests/harness/lib/sweep.js': "import { all } from './versions.js'\n",
  'tests/harness/lib/facts.json': null,
  'tests/harness/lib/facts.js': "const all = JSON.parse(fs.readFileSync(new URL('./facts.json', import.meta.url)))\n",
  'tests/harness/test/facts.test.js': "import { all } from '../lib/facts.js'\n",
  'tests/harness/test/page.test.js': "// docs/quiet.md says why\nconst page = read('docs/PAGE.md')\nconst steps = read(path.join(repoRoot(), 'engine', 'wire.calx'))\n",
  'tests/harness/bin/item-table.js': program,
  ...Object.fromEntries(SWEEPS.map(name => [`tests/harness/bin/${name}.js`, program])),
  '.github/actions/calx/action.yml': 'run: bash "$GITHUB_ACTION_PATH/../../scripts/install-calx.sh"\n',
  '.github/actions/screen/action.yml': '',
  '.github/scripts/install-calx.sh': '',
  '.github/scripts/nobody.sh': '',
  '.github/scripts/plan.mjs': '// Like night.yml.\n',
  '.github/scripts/plan.test.mjs': "import { plan } from './plan.mjs'\n",
  '.github/scripts/visit.sh': '',
  '.github/workflows/ci.yml': '# night.yml calls this\nuses: ./.github/actions/calx\nrun: node .github/scripts/plan.mjs\n',
  '.github/workflows/night.yml': 'uses: ./.github/workflows/ci.yml\nuses: ./.github/actions/screen\nrun: bash .github/scripts/visit.sh\n',
  'data/registries/item.txt': null,
  'data/new/list.txt': null,
  'docs/PAGE.md': null,
  'docs/quiet.md': null
}
const of = (...changed) => reach(changed, sources)

test('a step reaches its own version and all older ones, and the tests of the whole chain', () => {
  assert.deepEqual(of('engine/steps/s047_107/entry.calx').versions, ['1.8.9'])
  const { all, versions, sweepVersions, tests, sweeps, itemTable, plugin, harness } = of('engine/steps/s755_756/entry.calx', 'docs/quiet.md')
  assert.deepEqual([all, versions, sweepVersions], [false, ['1.8.9', '1.12.2', '1.17'], ['1.8.9', '1.12.2', '1.17']])
  assert.deepEqual(tests, ['engine/steps/chain_test.calx', 'engine/steps/s765_766/entry_test.calx'])
  assert.deepEqual([sweeps, itemTable, plugin, harness], [SWEEPS, true, true, false])
})

test('a step whose code a newer one uses reaches that one too', () => {
  assert.deepEqual(of('engine/steps/s340_393/items.calx').versions, ['1.8.9', '1.12.2', '1.17', '1.20.4'])
})

test('what the plugin itself uses reaches every version', () => {
  for (const file of ['engine/wire.calx', 'engine/steps/s755_756/words.calx', 'engine/pipeline.calx', 'plugin/profile.calx', 'engine/gen/looks.bin', 'engine/steps/all.calx']) {
    assert.equal(of(file).versions.length, 5, file)
  }
  assert.deepEqual([of('plugin/profile.calx').sweeps, of('plugin/profile.calx').tests, of('plugin/profile.calx').plugin], [[], [], true])
})

test('what it cannot judge reaches everything, and says why', () => {
  for (const file of ['engine/gone.calx', 'plugin/get-sdk.sh', 'tests/harness/package.json', '.github/workflows/ci.yml', '.github/actions/calx/action.yml', '.github/scripts/install-calx.sh', '.github/scripts/plan.mjs', '.github/scripts/nobody.sh', '.github/scripts/gone.sh', '.github/', 'tests/harness/lib/reach.js', 'engine/calx.toml', 'data/new/list.txt', 'something/new.toml']) {
    const r = of('docs/quiet.md', file)
    assert.equal(r.all, true, file)
    assert.match(r.why.join(), new RegExp(`^${RegExp.escape(file)}: `))
    assert.deepEqual([r.tests.length, r.sweeps.length, r.versions.length, r.node.length, r.plugin, r.docs], [3, SWEEPS.length + 1, 5, 3, true, true])
  }
})

test('a workflow that is not ci, and what only that uses, reaches no check of ci', () => {
  const other = of('.github/workflows/night.yml', '.github/actions/screen/action.yml', '.github/scripts/visit.sh')
  assert.deepEqual([other.all, other.node, other.sweeps, other.tests, other.versions], [false, [], [], [], []])
  assert.deepEqual(of('.github/scripts/plan.test.mjs').node, ['.github/scripts/plan.test.mjs'])
})

test('a test reaches itself, and a doc nobody reads reaches nothing', () => {
  const only = of('engine/steps/s765_766/entry_test.calx')
  assert.deepEqual([only.tests, only.sweeps, only.versions, only.plugin], [['engine/steps/s765_766/entry_test.calx'], [], [], false])
  const none = of('docs/quiet.md', 'plugin/README.md', 'engine/steps/gone_test.calx')
  assert.deepEqual([none.all, none.fmt, none.calx, none.tests, none.sweeps, none.node, none.versions, none.plugin, none.docs], [false, [], [], [], [], [], [], false, false])
})

test('another program that runs the engine\'s tests runs all of them, and an engine file it names doesn\'t', () => {
  const runner = { 'tests/harness/lib/test-program.js': "const LONG = ['engine/wire.calx']\n", 'tests/harness/bin/engine-tests.js': "import { LONG } from '../lib/test-program.js'\n" }
  const tests = (file) => reach([file], { ...sources, ...runner }).tests
  assert.deepEqual(tests('tests/harness/lib/test-program.js'), ['engine/wire.calx', 'engine/steps/chain_test.calx', 'engine/steps/s765_766/entry_test.calx'])
  for (const file of ['engine/wire.calx', 'engine/steps/chain_test.calx']) assert.deepEqual(tests(file), of(file).tests)
})

test('a file that a program names reaches it, but not by its name in a comment', () => {
  assert.deepEqual(of('docs/PAGE.md').node, ['tests/harness/test/page.test.js'])
  assert.deepEqual(of('tests/harness/lib/facts.json').node, ['tests/harness/test/facts.test.js'])
  // Whoever reads a Calx file's text sees a change of that file, and none of what it imports.
  assert.deepEqual(of('engine/wire.calx').node, ['tests/harness/test/page.test.js'])
  assert.deepEqual(of('data/registries/item.txt').sweeps, ['refract_datagen'])
})

test('a sweep that is itself another one now sees every version', () => {
  const r = of('tests/harness/bin/tags.js', 'engine/steps/s047_107/entry.calx')
  assert.deepEqual([r.versions, r.sweepVersions.length], [['1.8.9'], 5])
  assert.deepEqual(of('tests/harness/bin/tags.js').sweeps, ['tags'])
  assert.equal(of('tools/xlate/xlate.calx').sweepVersions.length, 5)
})

test('an import it cannot follow means everything', () => {
  const broken = { ...sources, 'engine/new.calx': 'import steps.s999_1000.entry\n' }
  assert.throws(() => graph(broken), /which is no file/)
  assert.deepEqual([reach(['docs/quiet.md'], broken).all, reach(['docs/quiet.md'], broken).why], [true, ['engine/new.calx imports steps.s999_1000.entry, which is no file']])
})

test('it reads the repository as it is', () => {
  const real = readSources(repoRoot())
  const every = releases(real['tests/harness/lib/versions.js'])
  assert.deepEqual([every[0], every.length >= 52], [[47, '1.8.9'], true])
  assert.doesNotThrow(() => graph(real))
  const run = (file, ...args) => spawnSync(process.execPath, [path.join(import.meta.dirname, '../bin/reach.js'), '--files', '-', ...args], { input: `${file}\n`, encoding: 'utf8' }).stdout.trim()
  assert.equal(run('engine/refract.calx', '--print', 'versions'), 'all')
  assert.equal(run('docs/dev/CI.md', '--print', 'versions'), 'none')
  assert.match(run('engine/steps/s107_108/entry.calx', '--print', 'versions'), /^1\.8\.9,1\.9$/)
  // A plugin that only a scene asks for, though it is of Calx.
  const beside = JSON.parse(run('tests/harness/plugins/shown/shown.calx'))
  assert.deepEqual([beside.all, beside.calx, beside.sweeps, beside.plugin], [false, [], [], false])
  assert.equal(JSON.parse(run('tests/harness/plugins/shown/calx.toml')).all, false)
  const { all, tests, sweeps } = JSON.parse(run('engine/steps/s107_108/entry.calx'))
  assert.deepEqual([all, tests.includes('engine/steps/looks_test.calx'), tests.length < 100, sweeps], [false, true, true, SWEEPS])
})

test('what the checks opened is compared, and a check that opened only itself is no fault', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'reads-'))
  const verify = () => spawnSync(process.execPath, [path.join(import.meta.dirname, '../bin/reach.js'), '--verify', folder], { encoding: 'utf8' })
  const write = (name, ...lines) => fs.writeFileSync(path.join(folder, name), [...lines, ''].join('\n'))
  try {
    assert.match(verify().stderr, /nothing was written down/)
    write('1.txt', 'tests/harness/test/versions.test.js', 'tests/harness/test/versions.test.js')
    assert.equal(verify().status, 0)
    write('2.txt', 'tests/harness/test/versions.test.js', 'docs/dev/CI.md')
    const { status, stderr } = verify()
    assert.deepEqual([status, /versions\.test\.js opens docs\/dev\/CI\.md/.test(stderr)], [1, true])
  } finally { fs.rmSync(folder, { recursive: true, force: true }) }
})

// That it knows every check of `ci` is tested where those are listed: .github/scripts/ci-plan.test.mjs.
