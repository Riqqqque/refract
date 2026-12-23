import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

function together (commands, ...args) {
  const cwd = mkdtempSync(join(tmpdir(), 'together-'))
  try {
    copyFileSync(fileURLToPath(new URL('together.sh', import.meta.url)), join(cwd, 'together.sh'))
    return spawnSync('bash', ['together.sh', ...args], { cwd, input: commands.join('\n') + '\n', encoding: 'utf8' })
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

test('every command runs, no more at once than it is told, and what each said comes in order', () => {
  // Counted by name alone: `ls` fails when the folder of another command goes as it looks.
  const { status, stdout } = together([0, 1, 2, 3, 4].map(n => `mkdir run${n}; sleep 0.4; set -- run*; echo "${n} beside $#"; sleep 0.2; rmdir run${n}`), '2')
  assert.equal(status, 0, stdout)
  const said = [...stdout.matchAll(/^(\d) beside (\d+)$/gm)].map(([, n, beside]) => [Number(n), Number(beside)])
  assert.deepEqual(said.map(([n]) => n), [0, 1, 2, 3, 4])
  assert.equal(Math.max(...said.map(([, beside]) => beside)), 2)
})

test('it is red when one of them is, whichever that is', () => {
  for (const wrong of [0, 1, 2]) {
    const { status, stdout } = together([0, 1, 2].map(n => n === wrong ? 'exit 3' : 'true'), '1')
    assert.deepEqual([status, stdout.match(/::error::/g)?.length], [1, 1])
  }
  assert.equal(together(['true', 'true']).status, 0)
  assert.equal(together([]).status, 1)
})
