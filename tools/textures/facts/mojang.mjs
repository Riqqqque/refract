// A client with its libraries, as Mojang gives them, to start its registries with.
import path from 'node:path'
import { about, clientFile, fetched } from '../jar.js'
import { SHARED } from '../places.js'

/** { jars: the client of `version` and its libraries, names: its list of names, if there is one }. */
export async function clientOf (version) {
  const { libraries, downloads } = await about(version)
  const wanted = libraries.map(l => l.downloads?.artifact).filter(a => a && !/natives/.test(a.path))
  const jars = await Promise.all(wanted.map(a => fetched(path.join(SHARED, 'libraries', path.basename(a.path)), a.url, a.sha1)))
  const names = downloads.client_mappings
  return { jars: [await clientFile(version), ...new Set(jars)], names: names && await fetched(path.join(SHARED, 'names', `${version}.txt`), names.url, names.sha1) }
}
