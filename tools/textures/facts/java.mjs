// How the programs in Java here are run, which ask the games what their blocks are.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { SHARED, half, put } from '../places.js'

const PROGRAMS = ['BlockFacts.java', 'OldLooks.java', '../../blocks/OldBlockFacts.java'].map(f => fileURLToPath(new URL(f, import.meta.url)))

/**
 * What Java is told for a program of a few seconds: to make do with quick code, since it is over before better code would
 * pay, and with one processor, since several games are asked at once. With more, 1.14.4 and 1.15.2 work on what nobody asks for in the
 * meantime, how to read the worlds of every older version, and take twice as long.
 */
export const BRIEF = ['-XX:TieredStopAtLevel=1', '-XX:+UseSerialGC', '-XX:ActiveProcessorCount=1']

/**
 * The folder for `-cp` with the programs, compiled where all worktrees find them. Told to run a file of source, Java compiles
 * it at each start, which takes about as long as starting a game does.
 */
export function classes () {
  const texts = PROGRAMS.map(f => fs.readFileSync(f, 'utf8').replaceAll('\r\n', '\n'))
  const folder = path.join(SHARED, 'classes', createHash('sha256').update(texts.join('\0')).digest('hex').slice(0, 12))
  if (!fs.existsSync(folder)) {
    const made = half(folder)
    execFileSync('javac', ['--release', '25', '-d', made, ...PROGRAMS], { stdio: ['ignore', 'pipe', 'pipe'] })
    put(made, folder)
  }
  return folder
}
