// One process with some of an evening's players. The evening starts it, runs its console commands and tells it when to stop.
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { EveningPlayer } from './player.js'

const waiting = new Map()
let serial = 0
let over = false
const ask = command => new Promise((resolve, reject) => {
  waiting.set(++serial, { resolve, reject })
  process.send({ ask: serial, command })
})
// How late this process is with its own timers says whether the machine keeps up with the players.
const delay = monitorEventLoopDelay({ resolution: 10 })
delay.enable()
setInterval(() => {
  process.send({ late: Math.round(delay.percentile(99) / 1e6), mb: Math.round(process.memoryUsage().rss / 1048576) })
  delay.reset()
}, 5000).unref()
// A library's stray error is one player's, not the end of the evening for the others.
process.on('uncaughtException', e => process.send({ stray: String(e.stack).slice(0, 400) }))
process.on('unhandledRejection', e => process.send({ stray: String(e?.stack ?? e).slice(0, 400) }))

process.on('message', async m => {
  if (m.answer) {
    const { resolve, reject } = waiting.get(m.answer)
    waiting.delete(m.answer)
    m.error ? reject(new Error(m.error)) : resolve(m.lines)
  }
  if (m.over) over = true
  if (m.player) {
    const player = new EveningPlayer({ ...m.player, ask, log: () => {} })
    process.send({ report: await player.play(() => over, () => process.send({ joined: player.name })) })
  }
})
