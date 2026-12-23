// A program's own temporary folder, which goes when it ends, and those of programs that were cut off, which the next one removes.
// docs/dev/TESTING.md, "What stays on the disk".
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { atTheEnd } from './proc.js'

const NAME = /^refract-run-(\d+)-[A-Za-z0-9]{6}(\.gone)?$/
const HOUR = 60 * 60 * 1000
const AT_ONCE = { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }

/** Whether a process with this number is there. One of somebody else's is there too. */
function there (pid) {
  try { process.kill(pid, 0); return true } catch (e) { return e.code !== 'ESRCH' }
}

/** Removes a folder unless it is in use, and says whether it did: on Windows a folder in which something has a file open can't get another name. */
export function drop (folder) {
  try {
    const gone = folder.endsWith('.gone') ? folder : `${folder}.gone`
    if (gone !== folder) fs.renameSync(folder, gone)
    fs.rmSync(gone, AT_ONCE)
    return true
  } catch { return false }
}

/**
 * Removes the folders in `temp` whose program is gone, and returns their names. What such a program had started may still run, so it takes
 * none in which something was new within the hour.
 */
export function leftovers (temp, now = Date.now()) {
  const names = fs.readdirSync(temp).filter(name => { const [, pid] = NAME.exec(name) ?? []; return pid && !there(Number(pid)) })
  return names.filter(name => {
    const folder = path.join(temp, name)
    try {
      const times = [folder, ...fs.readdirSync(folder).map(f => path.join(folder, f))].map(f => fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0)
      return now - Math.max(...times) > HOUR && drop(folder)
    } catch { return false /* another program was first */ }
  })
}

/**
 * From here on the temporary folder of this program, and of all it starts, is one of its own, so nothing of it stays on the disk: neither
 * a server's world nor what a compiler or a game puts there. Returns the folder. A program that another of ours has started uses that one's.
 */
export function ownTemp () {
  if (process.env.REFRACT_TEMP) return process.env.REFRACT_TEMP
  const temp = os.tmpdir()
  leftovers(temp)
  const mine = fs.mkdtempSync(path.join(temp, `refract-run-${process.pid}-`))
  for (const name of ['TMPDIR', 'TEMP', 'TMP', 'REFRACT_TEMP']) process.env[name] = mine
  // What can't go yet is left to the next one.
  atTheEnd(() => { try { fs.rmSync(mine, AT_ONCE) } catch {} })
  return mine
}
