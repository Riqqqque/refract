// A turn on a machine that several worktrees share. Where there is a queue, `$REFRACT_QUEUE` or `cache/orchestrator/heavy.sh` in the reference
// folder ($REF, or the folder `refract-ref` beside the main checkout), a long job takes its turn there. Elsewhere it just goes on.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { refRoot, repoRoot } from './paths.js'
import { killTrees } from './proc.js'
import { bash } from './shared.js'

/** The queue's script, or null. */
export function queueScript () {
  if (process.env.REFRACT_QUEUE !== undefined) return process.env.REFRACT_QUEUE || null
  const beside = () => path.join(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: repoRoot(), encoding: 'utf8' }).trim(), '..', '..', 'refract-ref')
  const at = path.join(refRoot() ?? beside(), 'cache', 'orchestrator', 'heavy.sh')
  return fs.existsSync(at) ? at : null
}

/**
 * Waits for a turn. The answer's `giveBack` ends it, and so does the end of this program, however it comes. With `server`, a number no
 * other of ours has at the same time, it is one for a server with its bot: there are fewer of those, and they aren't slowed down.
 * `job` is what it is for, as two of the same kind in one worktree wait for each other. `log` hears of it when it takes a while. `signal`
 * leaves the line again.
 */
export async function takeTurn (who = process.env.REFRACT_THREAD ?? path.basename(repoRoot()), { server, job = 'check', log = () => {}, signal } = {}) {
  const script = queueScript()
  // A job the queue started has its turn already.
  if (!script || process.env.REFRACT_TURN) return { giveBack () {} }
  // The job that waits in line is one that says when its turn has come, and lasts until nobody listens to it any more.
  const hold = 'process.stdout.write("turn\\n"); process.stdin.on("data", () => {}).on("end", () => process.exit(0))'
  // The queue lets no two jobs run from one folder, and bots of the same worktree may be at it.
  const cwd = path.join(repoRoot(), 'build', server === undefined ? job : `turns/${server}`)
  fs.mkdirSync(cwd, { recursive: true })
  const child = spawn(bash(), [script.replaceAll('\\', '/'), who, process.execPath, '-e', hold], { cwd, env: { ...process.env, ...server === undefined ? { PRIO: 'low' } : { PRIO: 'normal', WAIT: process.env.WAIT ?? '7200' } }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  let said = ''
  const slow = setTimeout(() => log('waiting for a turn on this machine'), 5000)
  child.stderr.on('data', d => { said += d })
  await new Promise((resolve, reject) => {
    child.stdout.on('data', d => { if (String(d).includes('turn')) resolve() })
    child.on('error', reject)
    // What the queue's script has started may hold on to its output for longer, and nobody listens to that any more.
    signal?.addEventListener('abort', () => {
      killTrees([child])
      for (const stream of child.stdio) stream.destroy()
      child.unref()
      reject(new Error('left the line'))
    })
    child.on('close', code => reject(Object.assign(new Error(`no turn on this machine: ${said.trim() || `the queue ended with ${code}`}`), { code })))
  }).finally(() => clearTimeout(slow))
  return { giveBack () { child.stdin.end() } }
}
