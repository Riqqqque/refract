// A player who says yes to every resource pack, and notes which they are.

import { MineflayerDriver } from './survival/driver-mineflayer.js'

/** Joins the server at `port` as `name`. Returns the bot, the addresses of the packs it was offered on the way in, and how long that took. */
export async function visit ({ port, protocol, name }) {
  const bot = new MineflayerDriver({ port, protocol, username: name, report: { parseErrors: [], handlerErrors: [] }, log: () => {} })
  const started = Date.now()
  const joined = bot.connect(45000)
  const offered = []
  bot.wire.on(protocol < 765 ? 'resource_pack_send' : 'add_resource_pack', offer => {
    offered.push(offer.url)
    for (const result of [3, 0]) bot.wire.write('resource_pack_receive', { hash: offer.hash, uuid: offer.uuid, result })
  })
  await joined
  return { bot, offered, ms: Date.now() - started }
}
