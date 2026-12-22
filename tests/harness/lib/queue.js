// A turn on a machine that several worktrees share. Where there is a queue, `$REFRACT_QUEUE` or `cache/orchestrator/heavy.sh` in the reference
// folder ($REF, or the folder `refract-ref` beside the main checkout), a long job takes its turn there. Elsewhere it just goes on.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { refRoot, repoRoot } from './paths.js'
import { bash } from './shared.js'

/** The queue's script, or null. */
export function queueScript () {
  if (process.env.REFRACT_QUEUE !== undefined) return process.env.REFRACT_QUEUE || null
  const beside = () => path.join(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: repoRoot(), encoding: 'utf8' }).trim(), '..', '..', 'refract-ref')
  const at = path.join(refRoot() ?? beside(), 'cache', 'orchestrator', 'heavy.sh')
  return fs.existsSync(at) ? at : null
}

/** Waits for a turn. The answer's `giveBack` ends it, and so does the end of this program, however it comes. */
export async function takeTurn (who = process.env.REFRACT_THREAD ?? path.basename(repoRoot())) {
  const script = queueScript()
  // A job the queue started has its turn already.
  if (!script || process.env.REFRACT_TURN) return { giveBack () {} }
  // The job that waits in line is one that says when its turn has come, and lasts until nobody listens to it any more.
  const hold = 'process.stdout.write("turn\\n"); process.stdin.on("data", () => {}).on("end", () => process.exit(0))'
  // The queue lets no two jobs run from one folder, and bots of the same worktree may be at it.
  const cwd = path.join(repoRoot(), 'build', 'check')
  fs.mkdirSync(cwd, { recursive: true })
  const child = spawn(bash(), [script.replaceAll('\\', '/'), who, process.execPath, '-e', hold], { cwd, env: { ...process.env, PRIO: 'low' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  let said = ''
  child.stderr.on('data', d => { said += d })
  await new Promise((resolve, reject) => {
    child.stdout.on('data', d => { if (String(d).includes('turn')) resolve() })
    child.on('error', reject)
    child.on('close', code => reject(Object.assign(new Error(`no turn on this machine: ${said.trim() || `the queue ended with ${code}`}`), { code })))
  })
  return { giveBack () { child.stdin.end() } }
}
