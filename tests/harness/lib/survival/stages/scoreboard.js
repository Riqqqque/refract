// Long names on the scoreboard. A client up to 1.17.1 disconnects when an objective's or a team's
// name has over 16 characters or a score's owner over 40 (types/short_name.calx in the engine), and
// the parsers here do not mind, so this stage counts for itself.
import { listen } from '../player.js'

const MAX_NAME = 16
const MAX_OWNER = 40
/** The number format of 1.20.3 that is a text (the others are none and a style). */
const FIXED = 2
const LINE = 'A line of the sidebar that is much longer than any player'

/** What a client keeps of its scoreboard packets: names, and the problems it has reading them. */
export class Scoreboard {
  constructor (protocol) {
    Object.assign(this, { protocol, objectives: new Set(), slots: new Map(), scores: new Map(), teams: new Map(), titles: new Map(), fixed: new Map(), prefixes: new Map(), suffixes: new Map(), problems: [] })
  }

  read (what, text, limit) {
    if (this.protocol <= 756 && text.length > limit) this.problems.push(`${what} ${JSON.stringify(text)} has ${text.length} characters, the client reads ${limit}`)
    return text
  }

  observe (name, p) {
    if (name === 'scoreboard_objective') {
      const objective = this.read('the objective', p.name, MAX_NAME)
      if (p.action === 1) this.objectives.delete(objective)
      else {
        this.objectives.add(objective)
        this.titles.set(objective, p.displayText)
        this.fixed.set(objective, p.number_format === FIXED ? p.styling : undefined)
      }
    } else if (name === 'scoreboard_display_objective') {
      this.slots.set(p.position, this.read('the shown objective', p.name, MAX_NAME))
    } else if (name === 'scoreboard_score') {
      const owner = this.read('the score of', p.itemName, MAX_OWNER)
      const objective = this.read('the score in', p.scoreName, MAX_NAME)
      if (p.action === 1) this.reset(owner, objective)
      else this.scores.set(`${objective}\n${owner}`, { objective, owner, value: p.value, name: p.display_name, format: p.number_format === undefined ? undefined : p.number_format === FIXED ? p.styling : null })
    } else if (name === 'reset_score') {
      this.reset(p.entity_name, p.objective_name)
    } else if (name === 'teams' || name === 'scoreboard_team') {
      const team = this.read('the team', p.team, MAX_NAME)
      const members = this.teams.get(team) ?? new Set()
      for (const m of p.players ?? []) {
        const member = this.read('the member', m, MAX_OWNER)
        if (p.mode === 4 || p.mode === 'leave') members.delete(member)
        else members.add(member)
      }
      if ('prefix' in p && p.prefix !== undefined) this.prefixes.set(team, p.prefix)
      if ('suffix' in p && p.suffix !== undefined) this.suffixes.set(team, p.suffix)
      if (p.mode === 1 || p.mode === 'remove') this.teams.delete(team)
      else this.teams.set(team, members)
    }
  }

  reset (owner, objective) {
    for (const [key, s] of this.scores) if (s.owner === owner && (!objective || s.objective === objective)) this.scores.delete(key)
  }
}

export default {
  name: 'scoreboard',
  timeoutMs: 40000,
  async run (ctx) {
    const { server, client, username } = ctx
    const board = new Scoreboard(ctx.protocol)
    const stop = listen(client, (name, p) => board.observe(name, p))
    const objectives = ['refract_minigame_kills', 'refract_minigame_deaths']
    const teams = ['refract_minigame_red', 'refract_minigame_blue']
    const lines = [`${LINE} 1`, `${LINE} 2`].map(l => l.replaceAll(' ', '_'))
    const scores = objective => [...board.scores.values()].filter(s => s.objective === objective)
    try {
      for (const [i, o] of objectives.entries()) await server.ask(`scoreboard objectives add ${o} dummy ${i ? '{translate:"block.minecraft.stone"}' : '{text:"Points",color:"gold"}'}`)
      for (const t of teams) await server.ask(`team add ${t}`)
      await server.ask(`team modify ${teams[0]} color red`)
      await server.ask(`team modify ${teams[0]} prefix {text:"[Red] ",color:"gold"}`)
      await server.ask(`scoreboard objectives setdisplay sidebar ${objectives[0]}`)
      await server.ask(`scoreboard objectives setdisplay list ${objectives[1]}`)
      for (const [i, line] of lines.entries()) {
        await server.ask(`scoreboard players set ${line} ${objectives[0]} ${i + 1}`)
        await server.ask(`team join ${teams[i]} ${line}`)
      }
      await server.ask(`scoreboard players set ${username} ${objectives[1]} 5`)
      await server.ask(`team join ${teams[0]} ${username}`)
      await ctx.idle(500)

      if (board.objectives.size !== 2) ctx.problem(`the client has the objectives ${[...board.objectives].join(', ') || 'none'}, not two`)
      const [sidebar, list] = [board.slots.get(1), board.slots.get(0)]
      if (!board.objectives.has(sidebar) || !board.objectives.has(list) || sidebar === list) ctx.problem(`the sidebar shows ${sidebar} and the player list ${list}, not the two objectives`)
      const shown = scores(sidebar)
      if (shown.map(s => s.value).sort().join() !== '1,2') ctx.problem(`the sidebar has the scores ${JSON.stringify(shown)}, not 1 and 2`)
      if (!scores(list).some(s => s.owner === username && s.value === 5)) ctx.problem(`${username} has no score of 5 in the player list`)
      if (board.teams.size !== 2) ctx.problem(`the client has the teams ${[...board.teams.keys()].join(', ') || 'none'}, not two`)
      const teamOf = owner => [...board.teams].filter(([, members]) => members.has(owner)).map(([team]) => team).join()
      const line = value => shown.find(s => s.value === value)?.owner
      if (!teamOf(line(1)) || !teamOf(line(2)) || teamOf(line(1)) === teamOf(line(2))) ctx.problem(`the two lines are in the teams "${teamOf(line(1))}" and "${teamOf(line(2))}", not one in each`)
      if (teamOf(username) !== teamOf(line(1))) ctx.problem(`${username} is in the team "${teamOf(username)}", not with the first line`)
      // Up to 1.12.2 a colour is a code in the text, and a team's colour is the last one in its prefix.
      const [title, prefix] = [board.titles.get(sidebar), board.prefixes.get(teamOf(username))]
      const coloured = ctx.protocol <= 340
        ? title === '§6Points' && prefix === '§6[Red] §c'
        : [title, prefix].every(text => JSON.stringify(text ?? '').includes('gold'))
      // Letters can't be looked up, so up to 1.12.2 a translated name comes as English.
      const translated = board.titles.get(list)
      if (ctx.protocol <= 340 ? translated !== 'Stone' : !JSON.stringify(translated ?? '').includes('block.minecraft.stone')) ctx.problem(`the title that is the name of stone is ${JSON.stringify(translated)}`)
      if (!coloured) ctx.problem(`the sidebar's title is ${JSON.stringify(title)} and the red team's prefix ${JSON.stringify(prefix)}, without their colours`)

      await server.ask(`scoreboard players reset ${lines[0]}`)
      await server.ask(`team leave ${lines[1]}`)
      await ctx.idle(300)
      if (scores(sidebar).map(s => s.value).join() !== '2') ctx.problem(`after a reset the sidebar has ${JSON.stringify(scores(sidebar))}, not only the second line`)
      if (teamOf(line(2))) ctx.problem('the second line left its team, but not on the client')
      return { objectives: [...board.objectives], teams: [...board.teams.keys()], lines: shown.map(s => s.owner) }
    } finally {
      for (const o of objectives) await server.ask(`scoreboard objectives remove ${o}`)
      for (const t of teams) await server.ask(`team remove ${t}`)
      if (!await ctx.until(() => !board.objectives.size && !board.teams.size, 1500)) ctx.problem(`removed on the server, still on the client: ${[...board.objectives, ...board.teams.keys()].join(', ')}`)
      for (const p of new Set(board.problems)) ctx.problem(p)
      stop()
    }
  }
}
