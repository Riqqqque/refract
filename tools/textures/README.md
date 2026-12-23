# Newer textures

Works out how older clients see newer blocks and items as themselves, and how the plugin makes the
resource packs for it out of Minecraft's own client. Why it works this way and what it can't do:
[Newer textures on older clients](../../docs/dev/LEGACY_TEXTURES.md).

Nothing of Mojang's is in the repository or the plugin, and nothing may be added: no picture, no model, no
jar and no finished pack, nor in a release, a CI cache or an artifact. The tool notes where in the client's
jar each file lies and what to change in it. The plugin fetches those bytes from Mojang when a server first
starts.

```sh
node tools/textures/build.js            # after any change here or in the mappings, and for a new Minecraft version
node tools/textures/build.js --check    # fails if something they are made from changed since, and says what. Needs no client
node tools/textures/build.js --fresh    # works through every version again, as `ci` does
node tools/textures/build.js --only 1.16.5,1.21.1   # while working: just these packs. Never commit what it leaves
npm test --prefix tools/textures
```

`build.js` reads which blocks and items each older game lacks from the engine's own mappings, and what they look like
from the newest client. It fetches that client and one for each version with a pack to a folder that all worktrees of
a machine share (some 800 MB the first time): `textures` in the `cache` of the reference folder beside the checkout, or `build/textures`
where there is none, or what `REFRACT_TEXTURES` names. Then it makes every pack in `build/textures` with the engine's own code,
because a game knows a pack by its SHA-1 and those must be in the engine, and reads each one back the way its game
does: a model or texture that isn't there, or a form that game doesn't know, stops it.

For the blocks it also has to know what each block state is to a player in that version: what they bump into and aim
at, how long it digs, its sound and light. The game itself says so. `facts/BlockFacts.java` starts a client's registries, without a
window, and writes it down. That takes a Java of 25 or newer.

1.13 and 1.13.2 can't be asked that way, because Mojang has no list of the names in their code. Theirs come from
1.14.4's answers and what `tools/blocks` reads from the old games. 1.8 to 1.12.2 take a third way. Their states are numbers,
and the client's code says which line of a file draws each. `facts/OldLooks.java` asks it, and the rest comes from `tools/blocks` again.

`build.js` sees to all of that by itself, several games at a time, the first time and again when one of these programs
has changed. The answers lie in the shared folder, under `facts`. To have them without a pack:

```sh
node tools/textures/facts/all.mjs [version...]    # says in which folder they are
```

**Only what changed is made again.** `build.js` works through several versions at once, as many as there are processors and
memory for (4 GB stay free), each in a thread of its own. What came of a version is kept in the shared folder under a hash of all it goes by: the
programs, 26.4's names, what the mappings say of that version, its facts, its lists and its client (`kept.js`). A new stand-in that only 1.16.5
sees has one pack made again, and a change in `match.js` all of them. A pack that was read back once isn't read back again. What nobody has asked for
in a week is deleted. `made.json` has the hash of each of these under `from`, by which `--check` and the tests say what is
another one now.

GitHub keeps nothing of it. On `main`, every night, and for a pull request that reaches the packs, `packs.yml` fetches the games, asks them for their
facts, makes every pack from nothing and is red if anything comes out differently from what is in the repository.

**Sounds** come from lists, so they take seconds:

```sh
node tools/textures/sounds.js            # how many recordings and MB each version gets, and how many of its sounds are right with them
node tools/textures/sounds.js 1.16.5     # every sound it lacks too, with the recordings that come along and those that don't
node tools/textures/sounds.js --write    # after a change to sounds.txt or for a new version; --check says whether it is up to date
```

The same lists say how loud and how high a game plays each recording, and Mojang has moved that from the server into them for clicks, anvils, saddles and others.
`loudness.js` compares every game's list with the newest one's, for the sound the translator gives that game, and writes `engine/gen/loudness.calx`:

```sh
node tools/textures/loudness.js build/xlate            # for a new version, or after a change to what stands in for a sound; --check says whether it is up to date
```

Only where most of the recordings are the same: another recording is as loud as it is, and no list says how loud that is. The clicks of newer wood are an
exception, since every older server said how loud those are.

A recording is one file at Mojang's, listed by its SHA-1, so none has to be fetched to choose among them. `sounds.txt` says what
a sound is worth, and how much of that a second and a third recording of it still are: steps come back all the time, and one
recording over and over sounds wrong. The best for its size comes first, up to 5 MB for a player. What an older game has under another name
isn't fetched, and a sound only the game itself plays, such as those of its own digging, is worth nothing here. `engine/gen/sounds.bin` has names, sizes and SHA-1s, no
recording.

**For a new Minecraft version:** change `VERSION` in `jar.js` and the folder in `data.js`, give the version that
is now the second newest its line in `clients.js`, run `build.js` and `sounds.js --write`, and commit `made.json` with what they
wrote in `engine/gen`. A new kind of item model stops it with the item's name.

| File | What it has |
|---|---|
| `clients.js` | The versions that get a pack, and which protocols share one |
| `items.js` | How every missing item gets its look, for each way a game can tell items apart |
| `worn.js` | The models of items that 1.9 to 1.13.2 tell apart by how worn they are |
| `shapes.js` | Models of our own for the few items a game draws by code, such as chests and heads |
| `files.js` | Which files of the newest client a model needs, and the edits that make them readable for an older game |
| `blocks.js` | The blocks of one pack: which states they go on, and the files for their looks |
| `wanted.js` | Which blocks a version lacks, and which of them players meet most |
| `carriers.js` | The states a version has twice, so that one of the two can show something else |
| `match.js` | Which look goes on which of those, and why a block gets none |
| `states.js` | How the newest client draws a state: models, turns, shape, holes |
| `facts.js`, `tint.js` | What a state is to the player, and what colors it |
| `report.js` | Writes [BLOCK_LOOKS](../../docs/BLOCK_LOOKS.md): what each version shows, and why not the rest |
| `shown.js` | Reads back from `looks.bin` what a client gets in place of what |
| `old.js` | What `carriers.js` does, for 1.8 to 1.12.2: whole lines of a file in place of states, and the six items these games can spare |
| `sounds.js`, `sounds.txt` | Which newer sounds each version gets, and writes `engine/gen/sounds.bin` |
| `verify.js` | Reads a finished pack as its game does |
| `jar.js` | Fetches a client and finds files in it |
| `places.js` | Where what is fetched and what is made lies |
| `facts/all.mjs` | Asks every game what its blocks are to the player |
| `facts/java.mjs` | How the programs in Java that ask them are compiled, once for all of them, and run |
| `recipe.js` | Writes `engine/gen/textures.bin`, the recipe the plugin makes the packs by |
| `pack.calx` | Makes the packs as the plugin does (`engine/textures`) |
| `data.js`, `mappings.js` | Read the block states, the items and the engine's mappings |
| `version.js` | What one version's pack is made of |
| `lanes.js`, `lane.js` | The threads the versions are worked through in |
| `kept.js` | What the packs are made from, and what was made from it before |
| `build.js` | Runs it all, and writes `engine/gen/looks.bin`: what the engine sends as what |
| `made.json` | What came out: each pack's items, size and SHA-1, and the hash of everything they were made from |

To see a change in a game, build the plugin and run `node tests/harness/bin/textures.js --task <name>`. That
fetches from Mojang and checks what reaches a bot and what the server keeps. Only a real client shows what is
drawn: `tests/harness/scenes/newer-items.json` puts every item a version lacks in chests and opens them.
