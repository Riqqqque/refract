// What all worktrees on one machine share, so that none does again what another has done: the compiler `ci` uses, what it
// compiled, the plugin it made, and which checks have passed on which contents. docs/dev/TESTING.md, "While you work".
import { execFile, execFileSync, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { drop as dropFolder } from './own-temp.js'
import { repoRoot } from './paths.js'
import { graph, needs, readSources } from './reach.js'

const DAY = 24 * 60 * 60 * 1000

/** The shared folder. It is outside every worktree, holds nothing that can't be made again, and is ours alone. */
export function sharedRoot () {
  if (process.env.REFRACT_SHARED) return process.env.REFRACT_SHARED
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'refract-dev')
  return path.join(process.env.XDG_CACHE_HOME ?? path.join(os.homedir(), '.cache'), 'refract-dev')
}

/** Bash. On Windows that is Git's own, since the name alone may be the one of WSL, which sees other files. */
export function bash () {
  if (process.platform !== 'win32') return 'bash'
  const own = path.join(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '..', '..', '..', 'bin', 'bash.exe')
  return fs.existsSync(own) ? own : 'bash'
}

/** Notes that a file or a folder is in use, so that `tidy` leaves it. */
const used = (file) => { const now = new Date(); try { fs.utimesSync(file, now, now) } catch { /* only the time */ } }

/** The release of Calx that `ci` builds with, such as v0.1.0-nightly.202612201104. */
export const calxRelease = (root = repoRoot()) => /^ {2}CALX_RELEASE: (\S+)$/m.exec(fs.readFileSync(path.join(root, '.github', 'workflows', 'ci.yml'), 'utf8'))[1]

/** Writes a file so that nobody ever reads half of it: under a name of its own first, and then moved. */
export function writeWhole (file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const mine = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}`
  fs.writeFileSync(mine, content)
  try { fs.renameSync(mine, file) } catch (e) {
    // On Windows a file somebody has open can't be replaced. The name is a sum of the contents, so theirs is as good.
    fs.rmSync(mine, { force: true })
    if (!fs.existsSync(file)) throw e
  }
}

/**
 * The compiler `ci` uses and the environment to run it in. A machine whose own Calx is another release gets that one in the
 * shared folder, from Calx's releases and checked by its sum, as on GitHub. The machine's own is left alone.
 */
export function calx (root = repoRoot()) {
  const release = calxRelease(root)
  const env = {
    ...process.env,
    NO_COLOR: '1',
    CALX_NO_UPDATE_CHECK: '1',
    // By itself Calx keeps 64 programs, and all worktrees here share what it compiled. The engine's tests are mostly one program now
    // (forAllTests), so this holds the nearest ones, those of tools/ and the translators. A folder of our own, because any other `calx` on
    // the machine would cut the usual one down to that again.
    CALX_CACHE: path.join(sharedRoot(), 'calx-cache'),
    CALX_CACHE_MB: process.env.CALX_CACHE_MB ?? '4096'
  }
  const says = (exe) => { const r = spawnSync(exe, ['--version'], { encoding: 'utf8', env }); return r.status === 0 && r.stdout.includes(` ${release.slice(1)} `) }
  if (says('calx')) return { exe: 'calx', env, release }
  const home = path.join(sharedRoot(), `calx-${release}`)
  const exe = path.join(home, 'bin', process.platform === 'win32' ? 'calx.exe' : 'calx')
  if (!says(exe)) {
    console.error(`fetching Calx ${release}, which ci uses, into ${home}`)
    const dest = process.platform === 'win32' ? home.replaceAll('\\', '/') : home
    execFileSync(bash(), [path.join(root, '.github', 'scripts', 'install-calx.sh')], { env: { ...env, CALX_RELEASE: release, CALX_DEST: dest }, stdio: ['ignore', 'ignore', 'inherit'] })
  }
  used(home)
  return { exe, env, release }
}

/**
 * The environment for tests that are to pass. On Windows a link makes 10 MB of line numbers beside each program, which is a third of
 * its time and half of the cache, and takes as many threads as there are processors: sixteen links at once took eight times what
 * each takes alone. Without those numbers a panic names no lines, so a test that fails runs again in the usual environment.
 *
 * Calx asks clang once how to link and keeps the answer, by its options and by variables such as `UCRTVersion`, which clang for
 * mingw-w64 doesn't read. A value of our own there keeps ours apart from everybody else's.
 */
export const linkingLess = (env) => process.platform === 'win32' ? { ...env, _LINK_: '/threads:1', CCC_OVERRIDE_OPTIONS: '# x-Wl,--pdb=', UCRTVersion: 'no-line-numbers' } : env

/**
 * The environment for the one program with all tests (lib/test-program.js). It is compiled with some optimization, which takes the long
 * tests a third of the time and leaves what Calx checks of a program's memory in. Calx doesn't know of that option, so what it compiles
 * with it goes in a folder of its own.
 */
export const forAllTests = (env) => ({ ...linkingLess(env), CALX_CACHE: path.join(sharedRoot(), 'calx-tests'), CALX_CACHE_MB: '2048', CCC_OVERRIDE_OPTIONS: process.platform === 'win32' ? '# O1 x-Wl,--pdb=' : '# O1' })

/**
 * The Calcite that `main` asks for, in plugin/get-sdk.sh: `$REFRACT_CALCITE` when that is set, or else built once from its source into
 * the shared folder, as on GitHub, which takes three minutes. `turn` is asked for before that.
 */
export async function calcite ({ log = () => {}, turn = async () => null } = {}) {
  if (process.env.REFRACT_CALCITE) return process.env.REFRACT_CALCITE
  const root = repoRoot()
  const commit = /^COMMIT=([0-9a-f]{40})$/m.exec(fs.readFileSync(path.join(root, 'plugin', 'get-sdk.sh'), 'utf8'))[1]
  const home = path.join(sharedRoot(), `calcite-${commit}`)
  const exe = path.join(home, process.platform === 'win32' ? 'calcite.exe' : 'calcite')
  if (fs.existsSync(exe)) { used(home); return exe }
  const has = await turn()
  const mine = `${home}.${process.pid}`
  try {
    log(`building Calcite ${commit.slice(0, 8)}, which main asks for, into ${home}`)
    fs.mkdirSync(mine, { recursive: true })
    await promisify(execFile)(bash(), ['.github/scripts/get-calcite.sh', 'get', mine.replaceAll('\\', '/')], { cwd: root, env: { ...process.env, COMMIT: commit, RELEASE: '' }, maxBuffer: 2 ** 26 })
      .catch(e => { throw new Error(`Calcite ${commit.slice(0, 8)} doesn't build here; set REFRACT_CALCITE to one you have:\n${`${e.stdout}\n${e.stderr}`.trim().split('\n').slice(-30).join('\n')}`) })
    fs.rmSync(path.join(mine, 'calcite.pdb'), { force: true })
    try { fs.renameSync(mine, home) } catch (e) { if (!fs.existsSync(exe)) throw e }
    return exe
  } finally {
    has?.giveBack()
    fs.rmSync(mine, { recursive: true, force: true })
  }
}

/** The sum of `files` under `root`, by name and content, and of `more`, whatever else the answer hangs on. */
export function sumOf (root, files, more = []) {
  const sum = crypto.createHash('sha256').update(JSON.stringify(more))
  for (const file of [...files].sort()) sum.update(`\n${file} ${sumOfFile(path.join(root, file))}`)
  return sum.digest('hex')
}
const sums = new Map()
const stamp = (file) => { const at = fs.statSync(file, { throwIfNoEntry: false }); return at ? `${at.mtimeMs} ${at.size}` : 'none' }
function sumOfFile (file) {
  if (!sums.has(file)) {
    // The time first: an edit between the two then shows as one after them.
    const at = stamp(file)
    sums.set(file, { at, sum: at === 'none' ? at : crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') })
  }
  return sums.get(file).sum
}
/** Whether `files` are still what their sum was made from. Somebody may edit one while a check runs, and then it says nothing about either. */
export const unchanged = (root, files) => [...files].every(file => { const at = path.join(root, file); return !sums.has(at) || sums.get(at).at === stamp(at) })

const passedFile = (key) => path.join(sharedRoot(), 'passed', key.slice(0, 2), `${key}.json`)
/** What a check that passed on these contents said, or null. Only what passed is kept. */
export function passedBefore (key) {
  try { return JSON.parse(fs.readFileSync(passedFile(key), 'utf8')) } catch { return null }
}
export const hasPassed = (key, said) => writeWhole(passedFile(key), JSON.stringify({ ...said, at: new Date().toISOString() }))

/**
 * The plugin made from this worktree's sources, packed by `calcite`: its path in the shared folder, from where any number of servers
 * can take it. The same sources are built once, whichever worktree has them. `turn` is asked for before a build. It is linked without
 * ThinLTO, as the translator is for the sweeps: a tenth slower than the plugin that is released, and built in seconds after an edit.
 */
export async function builtPlugin (calcite, { log = () => {}, turn = async () => null } = {}) {
  const root = repoRoot()
  if (!calcite || !fs.existsSync(calcite)) throw new Error(`no Calcite at ${calcite ?? '(unset)'} to pack the plugin with: set REFRACT_CALCITE`)
  const { exe, env, release } = calx(root)
  const sources = readSources(root)
  const files = new Set([...needs('plugin/refract_plugin.calx', graph(sources)), ...Object.keys(sources).filter(f => /^plugin\/|^(LICENSE|NOTICE)$|^engine\/calx\.\w+$/.test(f))])
  const key = sumOf(root, files, ['plugin', 'without ThinLTO', release, process.platform, process.arch, stamp(calcite)])
  const kept = path.join(sharedRoot(), 'built', `${key}.calcite`)
  if (fs.existsSync(kept)) { used(kept); return kept }
  const has = await turn()
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-built-'))
  try {
    const began = Date.now()
    const PATH = path.isAbsolute(exe) ? `${path.dirname(exe)}${path.delimiter}${process.env.PATH}` : process.env.PATH
    await promisify(execFile)(bash(), ['plugin/build.sh'], { cwd: root, env: { ...env, CALX_LTO: '0', PATH, CALCITE: calcite.replaceAll('\\', '/'), REFRACT_OUT: out.replaceAll('\\', '/') }, maxBuffer: 2 ** 26 })
      .catch(e => { throw new Error(`the plugin doesn't build:\n${`${e.stdout}\n${e.stderr}`.trim().split('\n').slice(-40).join('\n')}`) })
    if (!unchanged(root, files)) throw new Error('a source was edited while the plugin was built, so it is neither the old one nor the new one: start again')
    writeWhole(kept, fs.readFileSync(path.join(out, 'refract.calcite')))
    log(`built the plugin in ${Math.round((Date.now() - began) / 1000)} s`)
    return kept
  } finally {
    has?.giveBack()
    fs.rmSync(out, { recursive: true, force: true })
  }
}

/**
 * Deletes what nobody has used for two weeks, once a day, and all but the thirty newest plugins. It looks only for what these programs
 * have made themselves: names that are a sum, and the folder of a compiler or a Calcite.
 */
export function tidy (now = Date.now()) {
  const shared = sharedRoot()
  const stamp = path.join(shared, 'passed', 'tidied')
  if (!fs.existsSync(path.dirname(stamp)) || (fs.existsSync(stamp) && now - fs.statSync(stamp).mtimeMs < DAY)) return
  fs.writeFileSync(stamp, '')
  const drop = (file) => { try { fs.rmSync(file) } catch { /* in use, or another worktree was first */ } }
  const list = (...parts) => { try { return fs.readdirSync(path.join(shared, ...parts)).map(name => path.join(shared, ...parts, name)) } catch { return [] } }
  const files = (dir) => fs.readdirSync(dir).filter(n => /^[0-9a-f]{64}(\.|$)/.test(n)).map(n => path.join(dir, n))
  const at = (file) => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? now
  for (const dir of [...list('passed'), ...list('again'), ...list('again', 'inputs')].filter(d => /^[0-9a-f]{2}$/.test(path.basename(d)))) for (const file of files(dir)) if (now - at(file) > 14 * DAY) drop(file)
  for (const folder of list()) if (/^(calcite-[0-9a-f]{40}|calx-v\d[\w.-]*)$/.test(path.basename(folder)) && now - at(folder) > 14 * DAY) dropFolder(folder)
  // One a server has just been told of is among the newest.
  const plugins = fs.existsSync(path.join(shared, 'built')) ? files(path.join(shared, 'built')).sort((a, b) => at(b) - at(a)) : []
  for (const [i, file] of plugins.entries()) if (i >= 30 || now - at(file) > 14 * DAY) drop(file)
}
