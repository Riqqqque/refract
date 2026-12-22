// Where things lie that aren't in the repository: Minecraft's clients, what they say of their blocks, and
// minecraft-data. All worktrees of one machine share them, because the clients alone are 800 MB.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = fileURLToPath(new URL('../../', import.meta.url))

// The checkout the worktrees hang on: the `.git` of a worktree is a file that names it.
function checkout () {
  const git = path.join(ROOT, '.git')
  if (!fs.statSync(git, { throwIfNoEntry: false })?.isFile()) return ROOT
  return /^gitdir: (.*)[\\/]\.git[\\/]worktrees[\\/]/.exec(fs.readFileSync(git, 'utf8'))?.[1] ?? ROOT
}

/** The reference folder beside the checkout, if there is one. */
const REF = process.env.REF || process.env.REFRACT_REF || path.join(checkout(), '../refract-ref')

/** What is fetched and worked out once. */
export const SHARED = process.env.REFRACT_TEXTURES || path.join(fs.existsSync(REF) ? path.join(REF, 'cache') : path.join(ROOT, 'build'), 'textures')

/** What the packs of this worktree are made in. */
export const OUT = path.join(ROOT, 'build/textures')

/** minecraft-data's repository, or the copy of it the test harness has. */
export const MINECRAFT_DATA = [path.join(REF, 'minecraft-data'), path.join(ROOT, 'tests/harness/node_modules/minecraft-data/minecraft-data')].find(f => fs.existsSync(f)) ?? path.join(REF, 'minecraft-data')

/**
 * What Java is told for a program of a few seconds: to make do with quick code, since it is over before better code
 * would pay, and not to clear up on several threads, since several games are asked at once.
 */
export const BRIEF = ['-XX:TieredStopAtLevel=1', '-XX:+UseSerialGC']

/** A name beside `file` to write it under before `put`: others may be reading it, and see all of it or none. */
export function half (file) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  return `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`
}

/** Gives what `half` named its real name. */
export function put (from, file) {
  try {
    fs.renameSync(from, file)
  } catch (e) {
    // Windows doesn't put a file in the place of one that is open. Whoever has it open wrote the same.
    fs.rmSync(from, { force: true })
    if (!fs.existsSync(file)) throw e
  }
}

/** Writes `file` so that nobody sees a part of it. */
export function writeWhole (file, bytes) {
  const from = half(file)
  fs.writeFileSync(from, bytes)
  put(from, file)
}
