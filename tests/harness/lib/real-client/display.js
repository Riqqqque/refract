// A display nobody sees, and a hand on its keyboard and mouse: Xvfb, a small window manager, and
// xdotool. Linux only, and meant for a CI runner, not for somebody's desktop.

import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { startProcess } from '../proc.js'

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

// One window, without a frame, over the whole screen: a point on the screen is the same point in
// the game.
const OPENBOX = `<?xml version="1.0" encoding="UTF-8"?>
<openbox_config xmlns="http://openbox.org/3.4/rc">
  <focus><focusNew>yes</focusNew><followMouse>no</followMouse></focus>
  <keyboard><keybind key="A-F4"><action name="Close"/></keybind></keyboard>
  <applications>
    <application class="*"><decor>no</decor><focus>yes</focus><maximized>yes</maximized></application>
  </applications>
</openbox_config>
`

/**
 * Waits for `.github/scripts/install-display.sh`, which leaves its exit status in `file` when Xvfb and the rest
 * are there, and what it said in `file`.log.
 */
export async function toolsReady (file, timeoutMs = 300000) {
  const deadline = Date.now() + timeoutMs
  while (!fs.existsSync(file)) {
    if (Date.now() > deadline) throw new Error(`Xvfb was not installed within ${timeoutMs / 1000} s`)
    await sleep(100)
  }
  if (fs.readFileSync(file, 'utf8').trim() === '0') return
  const said = fs.existsSync(`${file}.log`) ? fs.readFileSync(`${file}.log`, 'utf8').trim().split('\n').slice(-5).join(' | ') : ''
  throw new Error(`Xvfb could not be installed: ${said}`)
}

export async function startDisplay ({ width, height, dir, number = 99 }) {
  if (process.platform !== 'linux') throw new Error('the real client runs on Linux in CI only, on a display of its own')
  fs.mkdirSync(dir, { recursive: true })
  const env = { DISPLAY: `:${number}` }
  const screen = startProcess('Xvfb', [`:${number}`, '-screen', '0', `${width}x${height}x24`, '-nolisten', 'tcp', '+extension', 'GLX', '+extension', 'RANDR'],
    { logFile: path.join(dir, 'xvfb.log'), label: 'Xvfb' })
  const config = path.join(dir, 'openbox.xml')
  fs.writeFileSync(config, OPENBOX)

  /** Runs a tool on this display and returns what it printed. */
  const tool = (cmd, args, { allowFail = false, encoding = 'utf8' } = {}) => {
    const r = spawnSync(cmd, args, { env: { ...process.env, ...env }, encoding, timeout: 60000 })
    if (r.status !== 0 && !allowFail) throw new Error(`${cmd} ${args.join(' ')}: ${r.stderr || r.error?.message || `status ${r.status}`}`)
    return r.stdout ?? ''
  }
  const deadline = Date.now() + 15000
  while (!/dimensions/.test(tool('xdpyinfo', [], { allowFail: true }))) {
    if (Date.now() > deadline || !screen.alive()) throw new Error('Xvfb did not start')
    await sleep(100)
  }
  const manager = startProcess('openbox', ['--config-file', config], { env, logFile: path.join(dir, 'openbox.log'), label: 'openbox' })

  return {
    env,
    width,
    height,
    tool,
    /** The whole screen, as a PNG. */
    shot: (file) => { fs.mkdirSync(path.dirname(file), { recursive: true }); tool('import', ['-window', 'root', file]) },
    /** The same without waiting for it: the picture is of now, and the promise is for the file. */
    shotNow: (file) => new Promise((resolve, reject) => {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      const p = spawn('import', ['-window', 'root', file], { env: { ...process.env, ...env }, stdio: 'ignore' })
      p.on('error', reject)
      p.on('close', code => code === 0 ? resolve() : reject(new Error(`import ${file}: status ${code}`)))
    }),
    /** The pixels in a part of the screen as it is now, as one text like that of `pixels` in picture.js. */
    part: (x, y, w, h) => tool('import', ['-window', 'root', '-crop', `${w}x${h}+${x}+${y}`, '-depth', '8', 'rgb:-'], { encoding: 'latin1' }),
    key: (name) => { tool('xdotool', ['key', '--delay', '60', name]) },
    keyDown: (name) => { tool('xdotool', ['keydown', name]) },
    keyUp: (name) => { tool('xdotool', ['keyup', name]) },
    type: (text) => { tool('xdotool', ['type', '--delay', '40', '--', text]) },
    pointer: (x, y) => { tool('xdotool', ['mousemove', String(Math.round(x)), String(Math.round(y))]) },
    buttonDown: (button) => { tool('xdotool', ['mousedown', String(button)]) },
    buttonUp: (button) => { tool('xdotool', ['mouseup', String(button)]) },
    // From the window manager's own list. Only the client opens windows here, and a search by name
    // does not find the ones 26.3 and newer open.
    windows: () => tool('xprop', ['-root', '_NET_CLIENT_LIST'], { allowFail: true }).match(/0x[0-9a-f]+/gi) ?? [],
    /** Every window there is, for when something is wrong with them. */
    tree: () => tool('xwininfo', ['-root', '-tree'], { allowFail: true }),
    focus: (id) => { tool('xdotool', ['windowactivate', '--sync', id], { allowFail: true }) },
    async stop () {
      await manager.stop(3000)
      await screen.stop(3000)
    }
  }
}
