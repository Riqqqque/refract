// Writes down which files of the repository a check opens, so that `bin/reach.js --verify` can compare them with what
// lib/reach.js believes. It changes nothing for the program it is loaded into:
//
//   NODE_OPTIONS="--import=<this file as a file: address>" REFRACT_READS=<folder> node --test ...
import fs from 'node:fs'
import { registerHooks, syncBuiltinESMExports } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { threadId } from 'node:worker_threads'

const folder = process.env.REFRACT_READS
const root = process.env.REFRACT_READS_ROOT ?? path.join(import.meta.dirname, '..', '..', '..')
const inRepository = (file) => {
  const at = path.relative(root, path.resolve(file)).replaceAll('\\', '/')
  return at.startsWith('..') || path.isAbsolute(at) || /(^|\/)(node_modules|\.cache|\.git)\//.test(at) ? null : at
}

// `node --test` starts each test file as a process of its own and reads nothing for itself.
const runsOthers = process.execArgv.includes('--test') && !process.env.NODE_TEST_CONTEXT
// A program that a check starts reads for that check.
const check = process.env.REFRACT_READS_FOR || (process.argv[1] && !runsOthers && inRepository(process.argv[1]))

if (folder && check) {
  process.env.REFRACT_READS_FOR = check
  const seen = new Set()
  const note = (file) => {
    if (file instanceof URL || /^file:/.test(String(file))) file = fileURLToPath(file)
    const at = typeof file === 'string' && inRepository(file)
    // That one belongs to how a file of tests is run, as this one does, and no test hangs on it.
    if (at && at !== 'tests/harness/lib/ends.js') seen.add(at)
  }
  registerHooks({ load (url, context, next) { if (url.startsWith('file:')) note(url); return next(url, context) } })
  for (const [owner, names] of [[fs, ['readFileSync', 'readFile', 'createReadStream', 'openSync', 'open', 'copyFileSync']], [fs.promises, ['readFile', 'open', 'copyFile']]]) {
    for (const name of names) {
      const own = owner[name]
      owner[name] = function (file, ...rest) { note(file); return own.call(this, file, ...rest) }
    }
  }
  syncBuiltinESMExports()
  process.on('exit', () => {
    if (!seen.size) return
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(path.join(folder, `${process.pid}-${threadId}-${Date.now()}.txt`), [check, ...seen, ''].join('\n'))
  })
}
