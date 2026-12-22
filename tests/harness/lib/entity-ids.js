import { packetTable, parsePacket } from './protocol.js'

/**
 * What to ask of each packet a client of `version` is sent in play: the ID it gives an entity though another has it, or null.
 * The game puts the new one in the other's place, and all the server says of either then goes to the new one.
 */
export function givenTwice (version) {
  const names = packetTable(version, 'play', 'toClient').byId
  const there = new Set()
  return payload => {
    const name = names.get(payload[0])
    if (!/^(spawn_entity|named_entity_spawn|entity_destroy|destroy_entity)/.test(name)) return null
    const { data } = parsePacket(version, 'play', 'toClient', payload)
    if (!data) return null
    if (/destroy/.test(name)) {
      for (const id of data.entityIds ?? [data.entityId]) there.delete(id)
      return null
    }
    const taken = there.has(data.entityId)
    there.add(data.entityId)
    return taken ? data.entityId : null
  }
}
