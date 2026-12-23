import fs from 'node:fs'
import { parseArgs } from 'node:util'
import { ownTemp } from './own-temp.js'

/**
 * Parses argv with node:util's parseArgs, prints `usage` and exits 2 on `--help` or a bad
 * option. Returns `values` and `positionals`.
 */
export function cli (usage, options, { allowPositionals = false } = {}) {
  let parsed
  try {
    parsed = parseArgs({ options: { help: { type: 'boolean', short: 'h' }, ...options }, allowPositionals, strict: true })
  } catch (e) {
    process.stderr.write(`${e.message}\n\n${usage}\n`)
    process.exit(2)
  }
  if (parsed.values.help) {
    process.stdout.write(`${usage}\n`)
    process.exit(0)
  }
  return parsed
}

export function need (values, names, usage) {
  for (const n of names) {
    if (values[n] === undefined) {
      process.stderr.write(`missing --${n}\n\n${usage}\n`)
      process.exit(2)
    }
  }
}

/** Which share of how many `--part` asks for: `1/3` is [1, 3]. */
export function partOf (text) {
  const [part, parts] = /^[1-9]\d*\/[1-9]\d*$/.test(text) ? text.split('/').map(Number) : [0, 0]
  if (!parts || part > parts) throw new Error(`--part is a number of a number, such as 1/3, and not ${text}`)
  return [part, parts]
}

/** The share of `list` that `--part` asks for: every n-th, so that neighbours, which take about as long, are spread. */
export function shareOf (list, text) {
  const [part, parts] = partOf(text)
  return list.filter((_, i) => i % parts === part - 1)
}

/** Reads a file, or standard input for "-" or no path. */
export async function readInput (file) {
  if (file && file !== '-') return fs.readFileSync(file)
  const chunks = []
  for await (const c of process.stdin) chunks.push(c)
  return Buffer.concat(chunks)
}

/** Writes JSON to a file, or standard output for "-" or no path. */
export function writeJson (file, value) {
  const text = JSON.stringify(value, jsonReplacer, 2) + '\n'
  if (file && file !== '-') fs.writeFileSync(file, text)
  else process.stdout.write(text)
}

export function jsonReplacer (_k, v) {
  if (typeof v === 'bigint') return v.toString()
  if (v && v.type === 'Buffer' && Array.isArray(v.data)) return { buffer: Buffer.from(v.data).toString('hex') }
  return v
}

/**
 * Runs an async main and exits with its status once output is flushed, so open sockets or
 * handles left by a library can't keep the process alive. An unexpected error exits 2. What it puts in
 * the temporary folder is gone then.
 */
export function run (main) {
  ownTemp()
  const exit = (code) => process.stdout.write('', () => process.stderr.write('', () => process.exit(code)))
  main().then(code => exit(code ?? 0), e => {
    process.stderr.write(`${e && e.stack ? e.stack : e}\n`)
    exit(2)
  })
}
