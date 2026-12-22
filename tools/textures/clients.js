// The versions that get a pack: whose client's files it goes on top of, and for whom it is.
//
// Protocols share a pack where the game's files and the engine's tables are the same, which `build.js`
// checks for the tables. `version` is the newest of them, whose client it reads. `format` is what the
// client calls its resource packs' format (`version.json` in its jar). With `blocks` the pack has looks
// for blocks as well, which blocks.js finds; without, only for items.
export const CLIENTS = [
  { version: '1.8.9', protocols: [47], format: 1, blocks: true },
  { version: '1.9.4', protocols: [107, 108, 109, 110], format: 2, blocks: true },
  { version: '1.10.2', protocols: [210], format: 2, blocks: true },
  { version: '1.11.2', protocols: [315, 316], format: 3, blocks: true },
  { version: '1.12.2', protocols: [335, 338, 340], format: 3, blocks: true },
  { version: '1.13', protocols: [393], format: 4, blocks: true },
  { version: '1.13.2', protocols: [401, 404], format: 4, blocks: true },
  { version: '1.14.4', protocols: [477, 480, 485, 490, 498], format: 4, blocks: true },
  { version: '1.15.2', protocols: [573, 575, 578], format: 5, blocks: true },
  { version: '1.16.1', protocols: [735, 736], format: 5, blocks: true },
  { version: '1.16.5', protocols: [751, 753, 754], format: 6, blocks: true },
  { version: '1.17.1', protocols: [755, 756], format: 7, blocks: true },
  { version: '1.18.2', protocols: [757, 758], format: 8, blocks: true },
  { version: '1.19.2', protocols: [759, 760], format: 9, blocks: true },
  { version: '1.19.3', protocols: [761], format: 12, blocks: true },
  { version: '1.19.4', protocols: [762], format: 13, blocks: true },
  { version: '1.20.1', protocols: [763], format: 15, blocks: true },
  { version: '1.20.2', protocols: [764], format: 18, blocks: true },
  { version: '1.20.4', protocols: [765], format: 22, blocks: true },
  { version: '1.20.6', protocols: [766], format: 32, blocks: true },
  { version: '1.21.1', protocols: [767], format: 34, blocks: true },
  { version: '1.21.3', protocols: [768], format: 42, blocks: true },
  { version: '1.21.4', protocols: [769], format: 46, blocks: true },
  { version: '1.21.5', protocols: [770], format: 55, blocks: true },
  { version: '1.21.6', protocols: [771], format: 63, blocks: true },
  { version: '1.21.8', protocols: [772], format: 64, blocks: true },
  { version: '1.21.10', protocols: [773], format: 69, blocks: true },
  { version: '1.21.11', protocols: [774], format: 75, blocks: true },
  { version: '26.1.2', protocols: [775], format: 84, blocks: true },
  { version: '26.2', protocols: [776], format: 88, blocks: true },
  { version: '26.3', protocols: [777], format: 97, blocks: true }
]

/** What `pack.mcmeta` must say for a client of `format`. From 1.21.9 it won't have the old key. */
export const meta = format => ({
  pack: {
    ...(format > 64 ? { min_format: format, max_format: format } : { pack_format: format }),
    description: 'Refract: newer blocks and items'
  }
})
