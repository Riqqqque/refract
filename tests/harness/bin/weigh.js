#!/usr/bin/env node
// What an older player costs in memory and time, from a visit that `evening.js --record` kept (lib/evening/weigh.js).
import { cli, run, writeJson } from '../lib/cli.js'
import { weighAll } from '../lib/evening/weigh.js'
import { toProtocol } from '../lib/versions.js'

const USAGE = `usage: node bin/weigh.js --xlate <exe> --record <file.bin> [options]

  --clients <a,b,..>  default 1.8.9,1.12.2,1.16.5,1.20.1,1.21.1,1.21.8
  --times <n>         the record this many times over, as one long stay. Default 1
  --crowd <n>         and among this many players of those versions, who get each packet in turn
  --steps <n>         how many of the largest steps up and of the dearest packets to name, default 6
  --out <file.json>   the numbers`

run(async () => {
  const { values } = cli(USAGE, {
    xlate: { type: 'string' }, record: { type: 'string' }, clients: { type: 'string', default: '1.8.9,1.12.2,1.16.5,1.20.1,1.21.1,1.21.8' },
    times: { type: 'string', default: '1' }, steps: { type: 'string', default: '6' }, crowd: { type: 'string', default: '0' }, out: { type: 'string' }
  })
  if (!values.xlate || !values.record) throw new Error(USAGE)
  const all = await weighAll({ xlate: values.xlate, record: values.record, clients: values.clients.split(',').map(v => toProtocol(v.trim())), times: Number(values.times), steps: Number(values.steps), crowd: Number(values.crowd), log: m => console.log(m) })
  if (values.out) writeJson(values.out, all)
  return Object.values(all).some(w => w.fault) ? 1 : 0
})
