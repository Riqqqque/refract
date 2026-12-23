// A player who says yes to every resource pack, and notes which they are.

import { MineflayerDriver } from './survival/driver-mineflayer.js'
import { ModernDriver } from './survival/driver-modern.js'

/** Joins the server at `port` as `name`. Returns the bot, the addresses of the packs it was offered on the way in, and how long that took. */
export async function visit ({ port, protocol, name }) {
  // Mineflayer knows no version after 26.1.2.
  const modern = protocol > 775
  const bot = new (modern ? ModernDriver : MineflayerDriver)({ port, protocol, username: name, report: { parseErrors: [], handlerErrors: [] }, log: () => {} })
  const started = Date.now()
  const offered = []
  const yes = (offer, say) => {
    offered.push(offer.url)
    for (const result of [3, 0]) say('resource_pack_receive', { hash: offer.hash, uuid: offer.uuid, result })
  }
  if (modern) {
    bot.observe = function (packet, p) {
      if (packet === 'add_resource_pack') yes(p, (...said) => this.client.send(...said))
      return ModernDriver.prototype.observe.call(this, packet, p)
    }
  }
  const joined = bot.connect(45000)
  if (!modern) bot.wire.on(protocol < 765 ? 'resource_pack_send' : 'add_resource_pack', offer => yes(offer, (...said) => bot.wire.write(...said)))
  await joined
  return { bot, offered, ms: Date.now() - started }
}
