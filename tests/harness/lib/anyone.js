// What a check asks of a bot of any version, whichever of the two drivers plays it.
import { MineflayerDriver } from './survival/driver-mineflayer.js'
import { ModernDriver } from './survival/driver-modern.js'

/** The newest version mineflayer knows. */
export const MINEFLAYER = 775

const text = p => JSON.stringify(p, (_, v) => typeof v === 'bigint' ? String(v) : v)

/** A bot on `options.protocol`, not connected yet. `packet` hears each packet from the server, once it is `listening`. */
export function anyone ({ packet = () => {}, ...options }) {
  const modern = options.protocol > MINEFLAYER
  const client = new (modern ? ModernDriver : MineflayerDriver)(options)
  /** The chat it was sent, as JSON. */
  const heard = []
  const hear = (name, p) => {
    if (/chat/.test(name)) heard.push(text(p))
    packet(name, p)
  }
  const at = () => modern ? client.at : client.bot.entity?.position
  return {
    client,
    modern,
    heard,
    at,
    /** Call it once the bot has begun to connect: the connection is there from then on. */
    listen () {
      if (!modern) return client.wire.on('packet', (p, { name }) => hear(name, p))
      const { observe } = client
      client.observe = function (name, p) { hear(name, p); return observe.call(this, name, p) }
    },
    say (line) {
      if (!modern) return client.bot.chat(line)
      if (line.startsWith('/')) return client.send('chat_command', { command: line.slice(1) })
      client.send('chat_message', { message: line, timestamp: BigInt(Date.now()), salt: 0n, offset: 0, acknowledged: Buffer.alloc(3), checksum: 1 })
    },
    /** The name of the block under its feet, or null while it has none. */
    ground () {
      const p = at()
      if (!p) return null
      const b = modern ? client.block({ x: Math.floor(p.x), y: Math.floor(p.y) - 1, z: Math.floor(p.z) }) : client.bot.blockAt(p.offset(0, -1, 0))
      return b?.name?.replace('minecraft:', '') ?? null
    }
  }
}
