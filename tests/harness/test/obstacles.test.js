// The blocks older clients have less of, which the engine leads players around, are the ones the tables say.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { FILE, SOURCE } from '../../../tools/blocks/obstacles.mjs'

test('engine/gen/obstacles.calx is up to date', () => {
  assert.ok(fs.readFileSync(FILE, 'utf8').replaceAll('\r\n', '\n') === SOURCE, 'run node tools/blocks/obstacles.mjs')
})

test('it has the blocks an older game lacks, and none that players walk into on purpose', () => {
  for (const name of ['lantern', 'candle', 'amethyst_cluster', 'bamboo', 'oak_wall_hanging_sign', 'end_rod']) assert.match(SOURCE, new RegExp(`// ${name}\\b`))
  assert.doesNotMatch(SOURCE, /\/\/ (scaffolding|powder_snow|stone)\b/)
})
