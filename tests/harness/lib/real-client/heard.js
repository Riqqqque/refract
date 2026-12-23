// What a player hears, by the game's own word. Its sound engine can say in the log which recording it plays for which
// sound. That is off as the game comes, and a scene with `sounds` or a step `hears` turns it on.
//
// A recording is the same one if it has the same name or the same bytes as one of those the newest game plays for that
// sound. The names are from Mojang's lists, which are read here and kept nowhere. Some were made anew and named otherwise at
// once, so a game's own recording for a sound that is the same one by its name, or by our table, is told apart as `own`.

import fs from 'node:fs'
import path from 'node:path'
import { NEWEST, sameAs, soundsOf } from '../sound-table.js'
import { gameVersionOf, toProtocol } from '../versions.js'
import { recording, soundFiles } from './mojang.js'

/** The game's own settings for its log (`log4j2.xml` in its jar), and with them the lines marked as the sound engine's. */
const LOG = `<?xml version="1.0" encoding="UTF-8"?>
<Configuration status="WARN">
  <Appenders>
    <Console name="SysOut" target="SYSTEM_OUT">
      <PatternLayout pattern="[%d{HH:mm:ss}] [%t/%level]: %msg%n" />
    </Console>
  </Appenders>
  <Loggers>
    <Root level="debug">
      <AppenderRef ref="SysOut">
        <filters>
          <MarkerFilter marker="SOUNDS" onMatch="ACCEPT" onMismatch="NEUTRAL" />
          <ThresholdFilter level="INFO" onMatch="ACCEPT" onMismatch="DENY" />
        </filters>
      </AppenderRef>
    </Root>
  </Loggers>
</Configuration>
`

/** Writes those settings into `dir` and returns the argument for Java that names them. */
export function logSounds (dir) {
  const file = path.join(dir, 'log-sounds.xml')
  fs.writeFileSync(file, LOG)
  return `-Dlog4j.configurationFile=${file}`
}

/**
 * What a line of the log says was played: `{ event, file }`, or null. The file is without its folder and its ending, as sounds.json
 * has it. 1.9 and 1.10 name the file again where the others name the sound.
 */
export function playedIn (line) {
  const m = /: Playing sound (\S+) for event (\S+)/.exec(line)
  if (!m) return null
  return { event: m[2], file: m[1].replace(/^[a-z0-9_.-]+:/, '').replace(/^sounds\//, '').replace(/\.ogg$/, '') }
}

/**
 * Tells whether what the game played is what the newest one plays for a sound. `here` and `newest` are what
 * `soundFiles` gives: `{ files, sounds }`, the bytes' SHA-1 of each recording and the recordings of each sound. `known` is what the
 * game calls a sound of the newest one, or null.
 */
export function judgeOf (here, newest, known = () => null) {
  return (sound, played) => {
    if (!played) return 'nothing'
    const right = newest.sounds.get(sound) ?? []
    if (right.includes(played.file)) return 'right'
    const bytes = here.files.get(played.file)
    if (bytes && right.some(f => newest.files.get(f) === bytes)) return 'right'
    return here.sounds.get(known(sound))?.includes(played.file) ? 'own' : 'another'
  }
}

/** What was played after each `[CHAT] sound <n>` in the log: by n, a list. */
export function byMark (lines) {
  const heard = new Map()
  let at = null
  for (const line of lines) {
    const mark = /\[CHAT\] sound (\d+)$/.exec(line)?.[1]
    if (mark) { at = []; heard.set(Number(mark), at); continue }
    const played = playedIn(line)
    if (played) at?.push(played)
  }
  return heard
}

/**
 * For a player with the game `version`, from Mojang's lists: `judge`, and `has`, whether our table says that this game has the
 * recordings of a sound, or gets them with its pack, which brings those of `newer`.
 */
export async function earsFor (version, newer = []) {
  const [here, newest] = await Promise.all([version, gameVersionOf(NEWEST)].map(soundFiles))
  const known = (sound) => sameAs(sound, toProtocol(version))
  // A few sounds are there and silent, such as a cod's, and the steps on roots before 1.18.
  return { judge: judgeOf(here, newest, known), has: (sound) => newer.includes(sound) || [here.sounds.get(known(sound)), newest.sounds.get(sound)].every(files => files?.length) }
}

const KINDS = ['right', 'own', 'another', 'nothing']

/** Whether a scene needs the game's word for what it plays. */
export const asksWhatIsHeard = (scene) => Boolean(scene.sounds) || (scene.steps ?? []).some(s => s.hears)

/**
 * Waits until the game has played `sound`, or one of a list, as the newest one does, in its log after line `from`. Returns the recording.
 * With `times` it listens for a second more, and fails if the game has played it more or less often than that. With `own` the game's own
 * recording of the same sound will do, where Mojang has made a new one since.
 */
export async function hears (t, sound, from, withinMs = 5000, { times = null, own = false, moreMs = 1000 } = {}) {
  const played = () => t.client.lines.slice(from).map(playedIn).filter(Boolean)
  const right = () => played().filter(p => [sound].flat().some(s => ['right', own && 'own'].includes(t.ears.judge(s, p))))
  const said = () => `the game played ${played().map(p => `${p.file} for ${p.event}`).join(', ') || 'nothing'}`
  const end = Date.now() + withinMs
  while (right().length < (times ?? 1)) {
    if (Date.now() > end) throw new Error(said())
    await t.sleep(100)
  }
  if (times) {
    await t.sleep(moreMs)
    if (right().length !== times) throw new Error(`${right().length} times, not ${times}: ${said()}`)
  }
  return right()[0].file
}

/** The sounds of a report in a few lines, for its summary. */
export function soundLines (rows) {
  const of = (kind) => rows.filter(r => r.heard === kind)
  return [
    `The game says it played ${of('right').length} of ${rows.length} sounds with the newest game's recording, ${of('own').length} with its own of the same sound, ${of('another').length} with another and ${of('nothing').length} not at all.`,
    '', '```', ...rows.filter(r => !['right', 'own'].includes(r.heard)).slice(0, 40).map(r => `${r.sound}: ${r.file ?? 'nothing'}`), '```'
  ]
}

/** The first recording the newest game has for each of `names`, by the sound: `{ file, bytes }`. */
export async function recordingsOf (names) {
  const { files, sounds } = await soundFiles(gameVersionOf(NEWEST))
  return new Map(await Promise.all(names.map(async name => {
    const [file] = sounds.get(name) ?? []
    if (!file) throw new Error(`the newest game has no recording for ${name}`)
    return [name, { file, bytes: await recording(files.get(file)) }]
  })))
}

/**
 * So many sounds are played before they are stopped again: a game has a limited number of voices, and few for what is long. It
 * reads what is long while it plays, so that gets a moment to begin before it is stopped.
 */
const AT_ONCE = 20
const LONG_AT_ONCE = 4
const LONG_BEGINS = 1000
const LONG = /^music|^ambient/

function * batches (names) {
  let batch = []
  for (const [n, name] of names.entries()) {
    if (batch.length === AT_ONCE || batch.filter(([, name]) => LONG.test(name)).length === LONG_AT_ONCE) {
      yield batch
      batch = []
    }
    batch.push([n, name])
  }
  yield batch
}

/**
 * Has the server play each of `wanted`, a list or `all` for every sound of the newest game, and writes down in the report
 * what the game says it played: `{ sound, as, file, heard }`, where `heard` is right, own, another or nothing.
 */
export async function playSounds (t, wanted) {
  const all = wanted === 'all' ? soundsOf(NEWEST) : wanted
  await t.check(`${all.length} sounds`, async (notes) => {
    await t.stand([0.5, 0, 0.5], [0.5, 1.6, 6])
    let rows = await play(t, all)
    // What docs/SOUNDS.md says, by the game's own word.
    const amiss = () => rows.filter(r => t.ears.has(r.sound) && !['right', 'own'].includes(r.heard))
    // A game that finds no voice free leaves a sound out now and then. It doesn't do so twice.
    const missed = amiss().filter(r => r.heard === 'nothing').map(r => r.sound)
    if (missed.length && missed.length < 20) {
      const again = new Map((await play(t, missed)).map(r => [r.sound, r]))
      rows = rows.map(r => again.get(r.sound) ?? r)
    }
    t.sounds.push(...rows)
    for (const kind of KINDS) notes[kind] = rows.filter(r => r.heard === kind).length
    if (!notes.right && !notes.another) throw new Error('the game said of no sound that it played it')
    if (amiss().length) throw new Error(`the table has these as right: ${amiss().map(r => `${r.sound} (${r.file ?? 'nothing'})`).join(', ')}`)
  })
}

async function play (t, names) {
  const from = t.client.lines.length
  for (const batch of batches(names)) {
    for (const [n, name] of batch) {
      t.command(`tellraw ${t.name} "sound ${n}"`)
      t.command(`playsound minecraft:${name} master ${t.name} ${t.at([0, 0, 0])}`)
    }
    if (batch.some(([, name]) => LONG.test(name))) await t.sleep(LONG_BEGINS)
    t.command(`stopsound ${t.name}`)
    await t.sleep(250)
  }
  t.command(`tellraw ${t.name} "sound ${names.length}"`)
  await t.client.waitFor(new RegExp(`\\[CHAT\\] sound ${names.length}$`), 60000, from)
  const heard = byMark(t.client.lines.slice(from))
  return names.map((sound, n) => {
    const [played] = heard.get(n) ?? []
    return { sound, as: played?.event ?? null, file: played?.file ?? null, heard: t.ears.judge(sound, played) }
  })
}
