// node tools/texts/ask.mjs <jars> <libraries> [<protocol> <file of hex lines>] : see README.md
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ownTemp } from '../../tests/harness/lib/own-temp.js'
import { CASES, bytes, oldForm } from '../../tests/harness/lib/text-cases.js'
import { games, VERSIONS } from './games.mjs'

const [jars, libraries, ...rest] = process.argv.slice(2)
if (!libraries) { console.error('usage: node tools/texts/ask.mjs <folder of <version>.jar, .json and .txt> <folder of libraries> [<protocol> <file of hex lines>]'); process.exit(2) }
ownTemp()
const { ask } = games(jars, libraries)

if (rest.length) {
  const lines = fs.readFileSync(rest[1], 'utf8').split('\n').filter(Boolean)
  const answers = await ask(VERSIONS[rest[0]], 'ReadTexts.java', lines)
  answers.forEach((a, i) => console.log(a === 'ok' ? a : `${a}\n  ${lines[i]}`))
  process.exitCode = answers.every(a => a === 'ok') ? 0 : 1
} else {
  const refused = {}
  // Before 1.20.3 a text is JSON.
  const todo = Object.entries(VERSIONS).filter(([p]) => p >= 765)
  const some = async () => {
    for (let next; (next = todo.shift());) await askAll(...next)
  }
  const askAll = async (protocol, version) => {
    const answers = await ask(version, 'ReadTexts.java', CASES.map(([, text]) => bytes(protocol < 770 ? oldForm(text) : text).toString('hex')))
    refused[protocol] = CASES.flatMap(([name], i) => answers[i] === 'ok' ? [] : [name])
    if (process.env.SAY) CASES.forEach(([name], i) => { if (answers[i] !== 'ok') console.log(version, name, '|', answers[i].slice(0, 300)) })
    console.log(version, 'reads', CASES.length - refused[protocol].length, 'of', CASES.length)
  }
  await Promise.all([some(), some()])
  // By text: the protocols that refuse it.
  const table = Object.fromEntries(CASES.map(([name]) => [name, Object.keys(refused).filter(p => refused[p].includes(name)).map(Number)]).filter(([, p]) => p.length))
  fs.writeFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'refused.json'), '{\n' + Object.entries(table).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n') + '\n}\n')
}
