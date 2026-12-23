// What a player does who stays on a server that restarts under them.

import { expect } from './player.js'

/** What shows that the game goes on: things with a look of their own, one of them in the hand, the debug screen, a walk and a word. */
export async function playsOn (t, notes, { where, word, slot, count }) {
  const { server, client, name } = t
  server.command(`setblock 2 ${server.feet} 4 minecraft:deepslate`)
  server.command(`setblock 0 ${server.feet} 4 minecraft:moss_block`)
  server.command(`setblock -2 ${server.feet} 4 minecraft:cherry_planks`)
  if (count) server.command(`item replace entity ${name} hotbar.${slot} with minecraft:echo_shard ${count}`)
  await t.stand([0.5, 0, 0.5], [0.5, 0.5, 5])
  await t.sleep(2500)
  t.shot(`on ${where}`)
  t.display.key('F3')
  await t.sleep(1500)
  t.shot(`on ${where} with the debug screen`)
  t.display.key('F3')
  await t.stand([0.5, 0, 0.5], [-10, 1.6, 0.5])
  t.display.keyDown('w')
  await t.sleep(1200)
  t.display.keyUp('w')
  await t.sleep(1000)
  const at = /\[(-?[\d.]+)d, (-?[\d.]+)d, (-?[\d.]+)d\]/.exec(await server.ask(`data get entity ${name} Pos`, /entity data/))
  notes.blocks = Math.round((0.5 - Number(at?.[1])) * 10) / 10
  expect(notes.blocks >= 2, `the server has the player ${notes.blocks} blocks on`)
  const from = server.lines.length
  await client.say(`hello ${word}`)
  const line = await server.waitFor(new RegExp(`<${name}> hello ${word}`), 5000, from)
  notes.signed = line.includes('[Not Secure]') ? 'no' : 'yes'
  await t.sleep(500)
  t.shot(`a word on ${where}`)
}

/** Two restarts, with a visit before, between and after. The things in the hand are given once, at first. */
export async function restart (t) {
  await t.check('before a restart', notes => playsOn(t, notes, { where: 'the server as it started', word: 'first', slot: 0, count: 3 }))
  for (const [n, word] of ['second', 'third'].entries()) {
    await t.check(`restart ${n + 1}`, async (notes) => {
      notes.ms = await t.throughRestart()
      t.shot(`just after restart ${n + 1}`)
    })
    await t.check(`after restart ${n + 1}`, notes => playsOn(t, notes, { where: `the server after restart ${n + 1}`, word }))
  }
  await t.check('stay for 35 seconds', async () => {
    await t.sleep(35000)
    expect(t.client.alive(), 'the client ended')
    t.shot('after the stay')
  })
}
