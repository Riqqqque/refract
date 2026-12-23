// A dialog, on a game that has none: the question is in the chat, and what the player clicks and writes there gets to the
// server as an answer.
import { component, plainText } from '../text.js'

const DIALOGS_FROM = 771
const QUESTION = {
  type: 'minecraft:multi_action',
  title: 'The shop',
  body: { type: 'minecraft:plain_message', contents: 'What do you want?' },
  inputs: [
    { type: 'minecraft:text', key: 'amount', label: 'How many' },
    { type: 'minecraft:single_option', key: 'kind', label: 'Of what', options: ['apples', 'pears'] }
  ],
  actions: [
    { label: 'Buy', action: { type: 'minecraft:dynamic/run_command', template: 'say I buy $(amount) $(kind)' } },
    { label: 'Leave' }
  ]
}

/** What each clickable word of a text does, by the word. */
function clicks (part, found = new Map()) {
  const event = part?.click_event ?? part?.clickEvent
  if (event) found.set(plainText(part).trim(), event.command ?? event.value)
  for (const inside of Array.isArray(part) ? part : [part?.extra, part?.with].flat()) if (inside && typeof inside === 'object') clicks(inside, found)
  return found
}

export default {
  name: 'question',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    if (protocol >= DIALOGS_FROM) return { summary: 'this game shows dialogs itself' }
    let from = client.texts.length
    const lines = () => client.texts.slice(from).map(t => component(t.raw))
    const words = () => new Map(lines().flatMap(line => [...clicks(line)]))
    const arrives = async text => {
      if (await ctx.until(() => lines().some(line => plainText(line).includes(text)), 3000)) return true
      ctx.problem(`"${text}" isn't in the chat, but ${lines().map(plainText).join(' | ') || 'nothing'}`)
      return false
    }
    const run = command => {
      from = client.texts.length
      if (client.bot) client.bot.chat(command)
      else client.send('chat_command', { command: command.slice(1) })
    }
    const click = word => {
      const command = words().get(word)
      if (!command) return ctx.problem(`nothing to click for ${word}, only ${[...words().keys()].join(' ')}`)
      run(command)
    }

    await server.order(`dialog show ${ctx.username} ${JSON.stringify(QUESTION)}`)
    if (!await arrives('Open the chat')) return { summary: 'nobody was asked' }
    const asked = lines().map(plainText)
    const write = words().get('[write]')
    if (write !== '/refract answer amount ') ctx.problem(`[write] puts ${write} in the chat's line`)
    run(`${write}12`)
    await arrives('How many: 12')
    const buy = words().get('[Buy]')
    // From a line further up: each has the words of the same question.
    run('/refract answer 0.0')
    await arrives('That question is closed')
    run(buy.replace(/\d+$/, '1'))
    await arrives('Of what')
    click('[Buy]')
    await arrives('I buy 12 pears')
    run(buy)
    await arrives('That question is closed')
    return { summary: 'the server heard "I buy 12 pears"', asked }
  }
}
