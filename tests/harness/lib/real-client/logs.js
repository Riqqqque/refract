// Reads a client's log for trouble, and says which of it a run without Refract does not have.

const HEAD = /^(?:\[stderr\] )?\[[^\]]*\d{1,2}:\d\d:\d\d[^\]]*\] \[([^\]]*)\/(TRACE|DEBUG|INFO|WARN|ERROR|FATAL)\](?: \[[^\]]*\])?: ?(.*)$/

/** Whether a line belongs to the one before it: the frames and causes of a stack trace. */
const more = (line) => /^(?:\[stderr\] )?(\s+at |\s*Caused by: |\s*\.\.\. \d+ more|\s+Suppressed: )/.test(line)

/** What stays the same from run to run in a line: no numbers, hashes, addresses or folders. */
export function shape (text) {
  return text
    .replace(/[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\/[^\s:'"]*\/([^\s/:'"]+)/g, '<dir>/$1')
    .replace(/@[0-9a-f]{4,}/gi, '@<id>')
    .replace(/-?\d+(?:[.,]\d+)*/g, '#')
    .trim()
}

/**
 * The warnings, errors and exceptions in a client's log, in order: `{ level, text, trace, count }`,
 * one for each distinct shape. A line that is not in the log's own form, such as an exception
 * printed straight to the terminal, counts when it names an exception or error.
 */
export function troubles (lines) {
  const found = new Map()
  let current = null
  const add = (level, text) => {
    const key = `${level} ${shape(text)}`
    current = found.get(key)
    if (current) { current.count++; current = { trace: [] }; return }
    current = { level, text, shape: shape(text), trace: [], count: 1 }
    found.set(key, current)
  }
  for (const line of lines) {
    const head = HEAD.exec(line)
    if (head) {
      current = null
      const [, , level, text] = head
      if (level === 'WARN' || level === 'ERROR' || level === 'FATAL') add(level, text)
      continue
    }
    if (more(line)) { if (current && current.trace.length < 40) current.trace.push(line.trim()); continue }
    const bare = line.replace(/^\[stderr\] /, '')
    // The line after a logged error is often the exception itself.
    if (/^[\w.$]+(?:Exception|Error)\b/.test(bare)) {
      if (current && !current.trace.length) current.trace.push(bare)
      else add('EXCEPTION', bare)
    } else if (/^\[stderr\] /.test(line) && bare.trim()) add('STDERR', bare)
  }
  return [...found.values()]
}

/** The troubles of `lines` whose shape `baseline`, a list of shapes, does not have. */
export function newTroubles (lines, baseline) {
  const known = new Set(baseline)
  return troubles(lines).filter(t => !known.has(t.shape))
}

/** Keys the client had no text for and showed raw, in chat lines: `death.attack.x`, `block.minecraft.y`. */
export function rawKeys (lines) {
  const keys = new Set()
  for (const line of lines) {
    const chat = /\[CHAT\] (.*)$/.exec(line)?.[1]
    if (!chat) continue
    for (const m of chat.matchAll(/(?<![\w./:-])[a-z][a-zA-Z_]*(?:\.[a-zA-Z0-9_]+){1,}(?![\w/:])/g)) keys.add(m[0])
  }
  return [...keys]
}

// What a client says by itself on a runner: it has no account, no voice to read aloud with, nobody to
// stream to, and no packs from before to tidy.
const ITS_OWN = [/yggdrasil public key/i, /verify authentication/i, /fetch user properties/i, /profile key pair/i, /realms/i, /twitch stream/, /narrator/i, /deleting old server resource pack/]

/** What a game says as it goes to a server, so also when it has taken a click on one. */
export const connects = line => /Connecting to /.test(line)

/**
 * `lines` without what a game logs for the packets it had still to read when its player left. 1.8.9 logs an error for
 * each, as its world is gone. `left` is where in the log the player left, and that lasts until the game goes to a server
 * again. The list of servers on the screen isn't the end of it: 1.11 read them a moment after (run 51205788294).
 */
export function withoutUnread (lines, left) {
  const gone = left.map(from => [from, lines.findIndex((l, i) => i >= from && connects(l))])
  const kept = []
  let unread = false
  for (const [i, line] of lines.entries()) {
    if (!more(line) && !/^[\w.$]+Exception\b/.test(line)) unread = /Error executing task/.test(line) && gone.some(([from, to]) => i >= from && (to < 0 || i < to))
    if (!unread) kept.push(line)
  }
  return kept
}

/**
 * What the game's sound engine now and then logs as the player changes worlds, word for word, and the versions that did so on
 * Mojang's own server, with no Refract near. From 1.14 on it came 34 times in 8,600 changes there, and on 1.13.2 the two lines once
 * in 200 (runs 51070342787, 51074217805, 51077097785 and 51243011228). In the last of them 32 versions had 200 changes each, and those
 * that aren't here didn't say it. Another version is added when it has done so there too, and not before.
 */
const SOUND_ENGINE = [
  { words: ["Error in class 'Source'", "Channel null in method 'stop'"], versions: ['1.13', '1.13.1', '1.13.2'] },
  {
    words: ['Stop: Invalid name parameter.'],
    versions: ['1.14', '1.14.1', '1.14.2', '1.14.3', '1.15', '1.15.1', '1.16', '1.16.1', '1.16.2', '1.16.3', '1.16.5', '1.17', '1.18.1', '1.19', '1.19.3',
      '1.20.4', '1.21.5', '1.21.6', '1.21.8']
  }
]
/** How many seconds from a change of world those lines may be. */
const NEAR = 5
const DAY = 24 * 60 * 60

/** The time of day in seconds, as the game's log has it. */
export const timeOfDay = (at = new Date()) => at.getHours() * 3600 + at.getMinutes() * 60 + at.getSeconds()

/**
 * `lines` without those of the sound engine that are the game's own in this `version`, and how often each of them was there in
 * any version: `{ kept, heard: { <words>: <times> } }`. `changes` are the times of day at which the player changed worlds. Away from
 * them such a line is an error like any other, and so is everything else the sound engine says.
 */
export function withoutSoundEngine (lines, changes, version) {
  const apart = (a, b) => Math.min((a - b + DAY) % DAY, (b - a + DAY) % DAY)
  const heard = {}
  // The thread has no name of its own before 1.14. It is the one that has started the sound.
  let sound = 'Sound engine'
  const kept = lines.filter(line => {
    const [, thread, level, text] = HEAD.exec(line) ?? []
    if (text === 'OpenAL initialized.' && /^Thread-\d+$/.test(thread)) sound = thread
    const own = level === 'ERROR' && thread === sound && SOUND_ENGINE.find(s => s.words.includes(text))
    if (!own) return true
    const [h, m, s] = /(\d{1,2}):(\d\d):(\d\d)/.exec(line).slice(1).map(Number)
    if (!changes.some(c => apart(c, h * 3600 + m * 60 + s) <= NEAR)) return true
    heard[text] = (heard[text] ?? 0) + 1
    return !own.versions.includes(version)
  })
  return { kept, heard }
}

/**
 * What a game logs when it draws a frame between the two packets a dropped item comes in, the entity and then what it is, and the
 * versions that did so on Mojang's own server, with no Refract near. It shows a block of stone for that frame. There it was 29 items of
 * 90,000 on 1.8.9 (run 51202901760), some 50, 13 and 10 on 1.9.1, 1.9.2 and 1.9 (run 51204222573), and 11 and 1 of 30,000 on 1.9.4 and
 * 1.10.2 (run 51199443667).
 */
const LATE_ITEM = { words: /^Item entity (\d+) has no item\?!$/, versions: ['1.8.9', '1.9', '1.9.1', '1.9.2', '1.9.4', '1.10.2'] }
// One frame says it once to three times for an item. An item that says it more often waited longer than chance has it.
const ONE_FRAME = 3
// So many items of a visit may be late.
const MOST_LATE = 2

/**
 * `lines` without those of an item that was late for one frame, and how many items were: `{ kept, late }`. One that is late for longer,
 * or never told what it is, is an error like any other, and so are more than two of them.
 */
export function withoutLateItems (lines, version) {
  const said = new Map()
  for (const line of lines) {
    const [, , level, text] = HEAD.exec(line) ?? []
    const id = level === 'ERROR' && LATE_ITEM.words.exec(text)?.[1]
    if (id) said.set(id, [...said.get(id) ?? [], line])
  }
  const late = [...said.values()].filter(l => l.length <= ONE_FRAME)
  if (!LATE_ITEM.versions.includes(version) || late.length > MOST_LATE) return { kept: lines, late: late.length }
  const gone = new Set(late.flat())
  return { kept: lines.filter(line => !gone.has(line)), late: late.length }
}

/**
 * What is wrong in `found`, in words, for a visit whose sound engine said `heard`: `{ error, onlySound }`. A line of the sound engine
 * at a change of world, on a version that hasn't said it without Refract, says so. `onlySound` is whether there is nothing else.
 */
export function inWords (found, heard, version) {
  const knownOn = (t) => {
    const versions = heard[t.text] === t.count ? SOUND_ENGINE.find(s => s.words.includes(t.text)).versions : []
    return versions.includes(version) ? [] : versions
  }
  const error = found.map(t => t.text.slice(0, 200) + (knownOn(t).length ? ` (seen without Refract on ${knownOn(t).length} other versions, not on this one)` : '')).join('; ')
  return { error: error || null, onlySound: found.length > 0 && found.every(t => knownOn(t).length) }
}

/** What a game says for each letter it draws while it loads its packs anew, some thousand times (1.16.1 to 1.16.5). */
const LOADS = /^Couldn't load texture minecraft:textures\/font\/unicode_page_/

/**
 * The errors of a game that was shown a scene, in words, or null. Beside a client's own business the sound engine's are left out: a scene can
 * play two thousand sounds one after another, and the engine says itself when it has no room for more.
 */
export function inScene (lines, version) {
  // Before 1.14 that thread has only a number.
  const quiet = withoutLateItems(lines, version).kept.filter(line => !/^(?:Sound engine|Thread-\d+)$/.test(HEAD.exec(line)?.[1]))
  const said = errors(troubles(quiet)).filter(t => !LOADS.test(t.text))
  return said.map(t => (t.count > 1 ? `${t.count} times ` : '') + t.text.slice(0, 200)).join('; ') || null
}

/** Those of `troubles` that are errors and not the client's own business. */
export function errors (found) {
  // A virtual display has no hand to point with. The game says so in three lines of its own.
  const cursor = found.some(t => /65547: .*cursor shape/.test(t.text)) ? [/65547: /, /^#+ GL ERROR #+$/, /^@ Render$/] : []
  return found.filter(t => ['ERROR', 'FATAL', 'EXCEPTION'].includes(t.level) && ![...ITS_OWN, ...cursor].some(re => re.test(t.text)))
}
