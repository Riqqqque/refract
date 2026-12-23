// Another plugin with files of its own for the game (tests/harness/plugins/pack). Calcite makes one resource pack of the files of all plugins
// and sends it to every player right after `login`, from the port they play on.
import fs from 'node:fs'
import { Jar } from '../../../tools/textures/jar.js'
import { zip } from './real-client/packs.js'

/** Writes the plugin at `bundle` to `file` with `files` in it, `[path from the top of a resource pack, bytes]` each. What describes a pack is Calcite's. */
export function withFiles (bundle, files, file) {
  const plugin = new Jar('the plugin', bundle, fs.readFileSync(bundle))
  fs.writeFileSync(file, zip([
    ...[...plugin.files.keys()].filter(name => !name.endsWith('/')).map(name => [name, plugin.readPath(name)]),
    ...files.filter(([name]) => name.startsWith('assets/'))
  ]))
  return file
}
