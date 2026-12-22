// Boss bars: the title, how full it is, its colour and its notches, two at once, hidden and shown again. 1.8 only
// has the bars of its own bosses, so a player there reads the title and a percentage above the hotbar, for as
// long as the bar is there: the game itself drops such a line after three seconds.
import { component, plainText } from '../text.js'
import { listen } from '../player.js'

const RED = 2
const YELLOW = 4
const TEN_NOTCHES = 2

/** What the client has on its screen, from the packets it got. */
class Bars {
  constructor () { Object.assign(this, { bars: new Map(), line: '', at: 0 }) }

  see (name, d) {
    if (name === 'chat' && d.position === 2) Object.assign(this, { line: plainText(component(d.message)).replace(/§./g, ''), at: Date.now() })
    if (name !== 'boss_bar') return
    const id = String(d.entityUUID)
    if (d.action === 0) this.bars.set(id, { title: plainText(component(d.title)), health: d.health, color: d.color, dividers: d.dividers })
    if (d.action === 1) this.bars.delete(id)
    const bar = this.bars.get(id)
    if (bar && d.action === 2) bar.health = d.health
    if (bar && d.action === 3) bar.title = plainText(component(d.title))
    if (bar && d.action === 4) Object.assign(bar, { color: d.color, dividers: d.dividers })
  }

  /** The line of 1.8 a player still sees, which goes three seconds after it was written. */
  read () { return Date.now() - this.at < 3000 ? this.line : '' }
}

export default {
  name: 'boss-bar',
  timeoutMs: 45000,
  async run (ctx) {
    const { client, server, protocol } = ctx
    const seen = new Bars()
    const stop = listen(client, (name, data) => seen.see(name, data))
    const old = protocol < 107
    const has = want => old
      ? seen.read() === (want.length ? `${want.at(-1).title} ${Math.round(want.at(-1).health * 100)}%` : '')
      : seen.bars.size === want.length && want.every((w, i) => {
        const bar = [...seen.bars.values()][i]
        return bar.title === w.title && Math.abs(bar.health - w.health) < 0.001 && bar.color === w.color && bar.dividers === w.dividers
      })
    const expect = async (what, ...want) => {
      if (!await ctx.until(() => has(want), 2500)) ctx.problem(`${what}: the client shows ${JSON.stringify(old ? seen.read() : [...seen.bars.values()])}, not ${JSON.stringify(want)}`, ctx.packets(/boss|chat/))
    }
    try {
      await server.order('bossbar add refract:arena {text:"Arena",color:"gold"}')
      await server.order(`bossbar set refract:arena players ${ctx.username}`)
      await server.order('bossbar set refract:arena color red')
      await server.order('bossbar set refract:arena style notched_10')
      await server.order('bossbar set refract:arena value 40')
      const arena = { title: 'Arena', health: 0.4, color: RED, dividers: TEN_NOTCHES }
      await expect('a bar', arena)
      // Nothing changes for five seconds.
      await ctx.idle(5000)
      await expect('the bar five seconds later', arena)
      await server.order('bossbar add refract:wave "Wave 2"')
      await server.order('bossbar set refract:wave color yellow')
      await server.order(`bossbar set refract:wave players ${ctx.username}`)
      await server.order('bossbar set refract:wave value 100')
      const wave = { title: 'Wave 2', health: 1, color: YELLOW, dividers: 0 }
      await expect('a second bar', arena, wave)
      await server.order('bossbar set refract:wave name "Wave 3"')
      await expect('a new title', arena, { ...wave, title: 'Wave 3' })
      await server.order('bossbar remove refract:wave')
      await expect('the first bar alone again', arena)
      await server.order('bossbar set refract:arena visible false')
      await expect('a hidden bar')
      await server.order('bossbar set refract:arena visible true')
      await expect('the bar shown again', arena)
      await server.order('bossbar remove refract:arena')
      await expect('a removed bar')
    } finally {
      stop()
      for (const bar of ['arena', 'wave']) await server.ask(`bossbar remove refract:${bar}`)
    }
  }
}
