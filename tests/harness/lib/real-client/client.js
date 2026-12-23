// Mojang's client, started on a hidden display and driven with its own keys and mouse.

import fs from 'node:fs'
import path from 'node:path'
import { startProcess } from '../proc.js'
import { logSounds } from './heard.js'
import { offlineUuid, startLine } from './mojang.js'

export const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/** Whether `done()` comes true in the next `ms`. */
export async function within (ms, done) {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) return false
    await sleep(100)
  }
  return true
}

/** Lines that say the client gave up on the server, or the server on it. */
export const REFUSED = /disconnected with reason|Incomplete server tags|Couldn't connect to server|Failed to (?:decode|load) registr|Network Protocol Error/i

/** The last thing a client logs about loading what it draws with: `gui` where there is no `mob_effects`, as in
 *  1.21.10 and newer. Before 1.14 that is over before it connects. */
export const LOADED = /Created: .*(?:textures-atlas|mob_effects|\/gui\.png)/

/** How many screen pixels one of the interface's own pixels takes. */
export const GUI_SCALE = 2

// Settings that keep first-start screens and pauses out of the way. A version ignores the ones it
// does not know. Everything a player would see or hear is at its default otherwise.
const OPTIONS = {
  guiScale: GUI_SCALE,
  renderDistance: 4,
  simulationDistance: 5,
  maxFps: 30,
  enableVsync: false,
  fullscreen: false,
  pauseOnLostFocus: false,
  narrator: 0,
  tutorialStep: 'none',
  joinedFirstServer: true,
  skipMultiplayerWarning: true,
  onboardAccessibility: false,
  realmsNotifications: false,
  telemetryOptInExtra: false,
  soundCategory_music: '0.0'
}

/** The game's `servers.dat` with one server in it, as the multiplayer screen lists it. */
export function serverList (name, address) {
  const text = (s) => { const b = Buffer.alloc(2); b.writeUInt16BE(Buffer.byteLength(s)); return Buffer.concat([b, Buffer.from(s)]) }
  const string = (key, value) => Buffer.concat([Buffer.from([8]), text(key), text(value)])
  return Buffer.concat([
    Buffer.from([10]), text(''), Buffer.from([9]), text('servers'), Buffer.from([10, 0, 0, 0, 1]),
    string('name', name), string('ip', address), Buffer.from([0, 0])
  ])
}

/**
 * Starts the client `installed` describes and lets it join `server` ("host", "port") by itself.
 * Returns a handle with its log lines and the player's hands. With `sounds` its log says what it plays (heard.js).
 * With `byMenu` it isn't told of the server, and joins once it has loaded and `joinByMenu` is called.
 */
export function startClient (installed, { display, dir, logFile, name, server, account, options = {}, memory = '2G', sounds = false, byMenu = false }) {
  // 1.17, told to join at start, draws the connect screen before it has the shaders for it and
  // crashes, on Mojang's server too. It joins through its menu, as a player does.
  byMenu ||= installed.values.version_name === '1.17'
  const game = path.join(dir, 'game')
  fs.mkdirSync(game, { recursive: true })
  const settings = { ...OPTIONS, ...(byMenu ? { lastServer: `${server.host}:${server.port}` } : {}), ...options }
  fs.writeFileSync(path.join(game, 'options.txt'), Object.entries(settings).map(([k, v]) => `${k}:${v}\n`).join(''))
  // The player is made up and the server is in offline mode, so there is nothing to ask Mojang's
  // account services. With all of these set the client asks this address instead, where nobody
  // answers, and it carries on as it does offline. With an `account` a service of ours answers (account.js).
  const nobody = 'http://127.0.0.1:9'
  const jvm = [
    `-Xmx${memory}`,
    // Java's second compiler makes better code, but takes the processors that also draw for it. The game starts sooner without.
    '-XX:TieredStopAtLevel=1',
    ...['auth', 'account', 'session', 'services', 'profiles'].map(s => `-Dminecraft.api.${s}.host=${account && ['session', 'services'].includes(s) ? account.origin : nobody}`),
    '-Dminecraft.api.env=custom',
    ...(sounds ? [logSounds(dir)] : [])
  ]
  // 26.1 and newer ignore those addresses and have a switch for playing without an account. From
  // 26.2 they try Vulkan first, which Mesa's software driver does not satisfy.
  const modern = !/^1\./.test(installed.values.version_name)
  const extra = modern ? ['--offlineDeveloperMode', '--graphicsBackend', 'opengl'] : []
  const line = startLine(installed.version, {
    jvm,
    server: byMenu ? null : server,
    width: display.width,
    height: display.height,
    values: {
      ...installed.values,
      auth_player_name: name,
      auth_uuid: account?.id ?? offlineUuid(name).replace(/-/g, ''),
      auth_access_token: account?.token ?? '0',
      auth_session: '0',
      auth_xuid: '0',
      clientid: '0',
      user_type: account ? 'msa' : 'legacy',
      user_properties: '{}',
      game_directory: game
    }
  })
  const proc = startProcess(installed.java.java, [...line, ...extra], {
    cwd: game,
    logFile,
    label: 'client',
    env: {
      ...display.env,
      // Mesa draws on the processor, and sound goes nowhere, but both work: a client without
      // them logs faults of its own.
      LIBGL_ALWAYS_SOFTWARE: '1',
      GALLIUM_DRIVER: 'llvmpipe',
      ALSOFT_DRIVERS: 'null',
      // The window library of 26.x finds no GLX visual it likes on Xvfb.
      SDL_VIDEO_FORCE_EGL: '1'
    }
  })

  /** `last` is called with the button still down. */
  const press = async (button, ms, last) => {
    display.buttonDown(button)
    try {
      await sleep(ms)
      last?.()
    } finally { display.buttonUp(button) }
  }
  return {
    proc,
    game,
    name,
    version: installed.values.version_name,
    startLine: line,
    /** Multiplayer, Direct Connection, Join Server, for a client that was not told to join at start. `seen` waits until the menu shows. */
    async joinByMenu (seen = async () => {}) {
      if (!byMenu) return
      await this.waitFor(LOADED, 120000)
      await seen()
      await sleep(4000)
      // The buttons sit at these heights, in the interface's own pixels, in the middle of the screen.
      const w = display.width / GUI_SCALE / 2
      const h = display.height / GUI_SCALE
      for (const y of [Math.floor(h / 4) + 82, h - 42, Math.floor(h / 4) + 118]) {
        display.pointer(w * GUI_SCALE, y * GUI_SCALE)
        await sleep(300)
        await press(1, 80)
        await sleep(1500)
      }
    },
    alive: proc.alive,
    lines: proc.lines,
    /** Waits for a log line after line number `from`. */
    async waitFor (re, timeoutMs, from = 0) {
      const deadline = Date.now() + timeoutMs
      for (;;) {
        const hit = proc.lines.slice(from).find(l => re.test(l))
        if (hit) return hit
        if (!proc.alive()) throw new Error(`the client ended while waiting for ${re}`)
        if (Date.now() > deadline) throw new Error(`no ${re} in the client's log within ${timeoutMs} ms`)
        await sleep(25)
      }
    },
    focus () {
      const [id] = display.windows()
      if (!id) throw new Error('the client has no window')
      display.focus(id)
    },
    leftClick: (ms = 80, last) => press(1, ms, last),
    middleClick: (ms = 80, last) => press(2, ms, last),
    rightClick: (ms = 80, last) => press(3, ms, last),
    async say (text) {
      display.key('t')
      await sleep(400)
      display.type(text)
      await sleep(200)
      display.key('Return')
    },
    /** Files the client wrote when it crashed. */
    crashes () {
      const at = path.join(game, 'crash-reports')
      const reports = fs.existsSync(at) ? fs.readdirSync(at).map(f => path.join(at, f)) : []
      return [...reports, ...fs.readdirSync(game).filter(f => /^hs_err_pid/.test(f)).map(f => path.join(game, f))]
    },
    /** Closes the window as a player would, and ends the process if that does not do it. */
    async stop () {
      if (proc.alive() && display.windows().length) {
        this.focus()
        display.key('alt+F4')
        await Promise.race([proc.exited, sleep(15000)])
      }
      return proc.stop(10000)
    }
  }
}
