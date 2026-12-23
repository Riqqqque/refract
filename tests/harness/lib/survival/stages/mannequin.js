// A mannequin, which servers use for figures that are not players. A client before 1.21.9 lacks it and has a player in
// its place, which takes an entry in the list of players and, for its name, a team.
import { HOME } from '../context.js'
import { entityData, hit, listen, typeOf } from '../entities.js'

/** Where the skin comes from. Nobody asks for it here: a bot draws nothing. */
const TEXTURES = 'eyJ0ZXh0dXJlcyI6e319'
const EMPTY = /^(§.)+$/

/** Whether a team was taken away. The numbers of the packet have names from 1.21.5 on. */
const gone = team => team?.mode === 1 || team?.mode === 'remove'

/** What a text component of any version says. */
const words = text => typeof text === 'string' ? text : JSON.stringify(text)

export default {
  name: 'mannequin',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const heard = listen(client)
    const at = { x: HOME.x + 0.5, y: HOME.y, z: HOME.z + 3.5 }
    const k = protocol === 47 ? 32 : 1
    const lacks = protocol < 773
    const told = re => heard.packets.filter(p => re.test(p.name))
    const all = '@e[type=minecraft:mannequin,limit=1]'

    /** The entries of `uuid` in the list of players, in the order they came and went. */
    const entries = uuid => told(/^player_(info|remove)$/).flatMap(({ name, data }) => {
      if (name === 'player_remove') return data.players.includes(uuid) ? [{ gone: true }] : []
      return data.data.filter(row => (row.uuid ?? row.UUID) === uuid).map(row => ({
        gone: data.action === 'remove_player' || data.action === 4,
        name: row.player?.name ?? row.name,
        properties: row.player?.properties ?? row.properties ?? [],
        listed: protocol < 761 || Boolean(row.listed)
      }))
    })
    /** The team that has `member` in it, as the client was last told of it. */
    const teamOf = member => {
      const first = told(/^(scoreboard_team|teams)$/).find(p => p.data.players?.includes(member))
      return first && told(/^(scoreboard_team|teams)$/).filter(p => p.data.team === first.data.team).at(-1).data
    }
    const says = (team, name) => Boolean(team) && !gone(team) && words(team.prefix).includes(name)
    const summon = async (nbt) => {
      const start = Date.now()
      await server.order(`summon minecraft:mannequin ${at.x} ${at.y} ${at.z} {DeathLootTable:"minecraft:empty"${nbt}}`)
      const seen = await ctx.until(() => heard.since(start, /^(named_entity_spawn|spawn_entity)$/).find(p => Math.hypot(p.data.x / k - at.x, p.data.z / k - at.z) < 0.1), 3000)
      if (!seen) throw new Error('the mannequin never reached the client')
      const uuid = seen.data.playerUUID ?? seen.data.objectUUID
      return { id: seen.data.entityId, uuid, first: heard.packets.indexOf(seen) }
    }

    try {
      await client.lookAtPoint?.({ x: at.x, y: at.y + 1.6, z: at.z })
      const one = await summon(`,CustomName:"Shopkeeper",CustomNameVisible:1b,profile:{properties:[{name:"textures",value:"${TEXTURES}"}]},equipment:{mainhand:{id:"minecraft:diamond_sword",count:1},head:{id:"minecraft:golden_helmet",count:1}}`)
      const type = typeOf(client, one.id)
      if (type !== (lacks ? 'player' : 'mannequin')) ctx.problem(`the client has a ${type} for a mannequin`)
      const wears = () => told(/^entity_equipment$/).filter(p => p.data.entityId === one.id).flatMap(p => p.data.equipments ?? [p.data])
      if (!await ctx.until(() => wears().length >= 2, 1000)) ctx.problem(`it has a sword and a helmet, and the client was told of ${wears().length} things`)

      let entry = null
      if (lacks) {
        entry = entries(one.uuid)[0]
        if (!entry || entry.gone) throw new Error('the client has no entry for it in the list of players, so it shows nothing')
        const before = heard.packets.findIndex(p => p.name === 'player_info' && p.data.data.some(row => (row.uuid ?? row.UUID) === one.uuid))
        if (before > one.first) ctx.problem('its entry in the list of players came behind it')
        if (!EMPTY.test(entry.name) || entry.name.length > 16) ctx.problem(`its entry has the name ${JSON.stringify(entry.name)}, which a player could see`)
        if (entry.properties[0]?.value !== TEXTURES) ctx.problem(`its entry has another skin: ${JSON.stringify(entry.properties)}`)
        if (protocol >= 761 && entry.listed) ctx.problem('it is in the list the player sees')
        const team = () => teamOf(entry.name)
        if (!await ctx.until(() => says(team(), 'Shopkeeper'), 1000)) ctx.problem(`its team does not have its name: ${JSON.stringify(team())}`)
        await server.order(`data merge entity ${all} {CustomName:"Night watch"}`)
        if (!await ctx.until(() => says(team(), 'Night watch'), 1500)) ctx.problem(`it has a new name, and its team does not: ${JSON.stringify(team())}`)
        // A client before 1.14 has a bit in the entity's flags for it.
        const data = () => client.bot?.entities[one.id]?.metadata ?? []
        const crouches = () => !client.bot || (protocol < 477 ? (data()[0] & 2) === 2 : data()[6] === 5)
        await server.order(`data merge entity ${all} {pose:"crouching"}`)
        if (!await ctx.until(crouches, 1500)) ctx.problem(`it crouches, and the client has the flags ${data()[0]} and the pose ${data()[6]}`)
        // From 1.19.3 on it was never in the list. Before that it goes from there once the player has seen it, and stays in the world.
        if (protocol < 761 && !await ctx.until(() => entries(one.uuid).at(-1).gone, 6000)) ctx.problem('it is still in the list of players')
        if (!client.hasEntity(one.id)) ctx.problem('it is gone from the world')
      }

      const health = () => entityData(server, all, 'Health')
      const whole = await health()
      hit(client, one.id)
      if (!await ctx.until(async () => await health() < whole, 1500)) ctx.problem(`it was hit and still has ${whole} health`)

      await server.ask('kill @e[type=minecraft:mannequin]')
      if (!await ctx.until(() => !client.hasEntity(one.id), 3000)) ctx.problem('it is dead, and the client still has it')
      if (lacks) {
        if (!await ctx.until(() => gone(teamOf(entry.name)), 1000)) ctx.problem('it is gone, and its team is not')
        if (!entries(one.uuid).at(-1).gone) ctx.problem('it is gone, and its entry in the list of players is not')
        // Without a name: a player's would show, so its team hides it.
        const other = await summon('')
        const { name } = entries(other.uuid)[0]
        const hides = () => { const t = teamOf(name); return ['never', 1].includes(t?.nameTagVisibility) }
        if (!await ctx.until(hides, 1000)) ctx.problem(`it has no name, and its team does not hide one: ${JSON.stringify(teamOf(name))}`)
      }
    } finally {
      heard.stop()
      await server.ask('kill @e[type=!minecraft:player]')
    }
  }
}
