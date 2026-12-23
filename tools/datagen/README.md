# tools/datagen

Calx package `refract_datagen`. Reads each release protocol's `protocol.json` and writes:

| Output | What it holds |
|---|---|
| `engine/gen/versions.calx` | `protocols()` and `game_version(protocol)`. |
| `engine/gen/packets.calx` | `packet_names(protocol, state, bound)`: names in ID order. |
| `engine/gen/carriers.calx` | Which packets carry items, block states, block IDs, entity types, entity metadata, particles, sounds, effects, NBT, chat, chunks, recipes, tags and command trees: `carries`, `carrying`, `mask`, `masks`. |
| `docs/steps/diff/sLLL_HHH.md` | Per step: a summary, then shared types that changed with the packets they affect, then per state and direction the added, removed, proposed renames, ID changes and a field-level diff of each changed packet. |
| `docs/steps/diff/sLLL_HHH.json` | The same, for tools. |
| `docs/steps/diff/README.md` | One line per step. |
| `engine/mappings/mappings.bin`, `data.calx` | The registry ID mapping tables for every step, both directions, and the module that embeds them. [docs/dev/MAPPINGS.md](../../docs/dev/MAPPINGS.md). |
| `engine/mappings/names.calx`, `mobs.calx` | The items a step only has a stand-in for, and from which version on a client has each mob, with their English names. |
| `engine/mappings/stack_sizes.calx` | How many of an item go in a slot in the games up to 1.16.5, where it isn't 64. |
| `engine/mappings/sounds.calx` | The sounds each step has another name for, and those a client only plays by name. |
| `docs/steps/mappings/sLLL_HHH.md`, `README.md` | Per step, every rename, fallback, property mismatch and override the mapping tables use. |

Never edit these files by hand. Change the generator or its input and run it again.

## Running it

From the repository root, with a minecraft-data checkout:

```sh
CALX_LTO=0 calx run --release tools/datagen/refract_datagen.calx -- --minecraft-data ../refract-ref/minecraft-data
```

Options:

| Option | Default | Meaning |
|---|---|---|
| `--minecraft-data <path>` | required | The folder that holds `data/dataPaths.json`. |
| `--supplement <path>` | `<out>/data/supplement/pc` | Version folders in minecraft-data's `data/pc` layout, with `protocol.json` and `version.json`, and optionally `common/protocolVersions.json`. A folder here wins over minecraft-data for the same game version. It may be missing. |
| `--out <path>` | `.` | The repository root to write into. |
| `--check` | off | Write nothing. Exit 1 if a generated file is out of date or missing, or `docs/steps/diff` or `docs/steps/mappings` holds a file that is no longer generated. |

The output is deterministic: sorted, no timestamps, no paths from the machine it ran on. Run with
`--check` in CI to catch hand edits and forgotten regenerations.

On Windows, run `calx run` and `calx build` from PowerShell or cmd. From Git Bash they can exit
with 127 and print nothing.

## Where the data comes from

For each protocol in ARCHITECTURE.md's list, `protocolVersions.json` (the supplement's, then
minecraft-data's) gives the game versions that speak it, newest first. The first of those that has
a `protocol.json`, in the supplement or through minecraft-data's `dataPaths.json`, is used. A
protocol with no data is reported and skipped: its tables are empty and its steps say "no data".
Every release protocol has data today.

A supplement folder whose `version.json` has `derivedFrom` is a copy of that version's
`protocol.json` in minecraft-data (1.14.2, which minecraft-data lacks, is 1.14.1's:
data/supplement/README.md). The generator compares the copy with the original on every run and
stops if they differ, and the step files say the data is a copy.

Everything else worth knowing is printed at the end of a run and written into the notes of the
step files it concerns: data borrowed from a pre-release, a data folder shared by several
protocols (so differences between them are invisible), a `version.json` that names another
protocol, IDs without a packet, types used but never defined, and carrier rules that matched
nothing.

The handshake's `legacy_server_list_ping` (ID 0xfe) is left out: it is the pre-Netty ping, not a
framed packet.

Where minecraft-data is known to list a packet vanilla doesn't have, `corrections.calx` leaves it
out: each correction names its protocols, the packet and the evidence (vanilla's
`reports/packets.json` from the server jar), and the step files list it in their data notes.
Today that is `custom_report_details` and `server_links` in serverbound configuration for 767 to
770, which are clientbound only.

## How it works

| File | Role |
|---|---|
| `sources.calx` | Finds each protocol's `protocol.json`. |
| `protodef.calx` | Reads protodef JSON into trees: global and per-state types, the `packet` mapper and switch. |
| `shape.calx` | Fingerprints a tree with every named type resolved, and prints it as one line per field. |
| `corrections.calx` | Reviewed corrections to minecraft-data's packet lists. |
| `carry.calx` | The carrier rules and the classifier. |
| `stepdiff.calx` | Diffs two versions: packets by name, then bodies by fingerprint, then line by line. |
| `report.calx` | Markdown and JSON per step. |
| `emit.calx` | The Calx source of `engine/gen`. |
| `regdata.calx` | Reads each protocol's registries (minecraft-data's `blocks.json`, `items.json` and the rest, `common/legacy.json` before 1.13) into ID spaces. |
| `maprules.calx` | Parses the mapping rules in `mappings/*.txt`. |
| `mapbuild.calx` | Builds one mapping table: same name, rename, fallback search, nearest block state. |
| `mapfmt.calx` | The binary format of `mappings.bin`. |
| `itemnames.calx`, `mobnames.calx` | The names of items and mobs older clients only have stand-ins for. |
| `stacksizes.calx` | How many of an item go in a slot, from each protocol's `items.json`. |
| `mapgen.calx` | The mapping driver: loads every protocol, builds, overrides and checks every table, writes the reports. |
| `refract_datagen.calx` | The command line. |

Two fingerprints are kept for every tree. The full one includes field names; the wire one leaves
them out, so a change that only renames fields in minecraft-data shows as `names only`. A named
type counts by its structure, not its name, so a change inside `slot` shows on every packet that
carries an item, marked `!` on the line that names it, and the type itself gets its own diff with
the list of packets it reaches.

A rename is only ever a proposal: a packet only the lower side has and one only the higher side
has, whose bodies share at least 70% of their wire lines. Very small bodies also need a word of
the name in common; those are marked.

The carrier rules are in `carry.calx`, `all_rules()`. A rule names a type, a native, a field, a
switch case, a packet's field or a whole packet, optionally bounded by protocol range and
direction. A packet carries what any type it reaches carries. The generated `carriers.calx` lists
every rule in its module doc.

## Tests

```sh
cd tools/datagen
calx test protodef.calx
calx test shape.calx
calx test sources.calx
calx test carry.calx
calx test corrections.calx
calx test stepdiff.calx
calx test report.calx
calx test emit.calx
calx test regdata.calx
calx test maprules.calx
calx test mapbuild.calx
calx test mapfmt.calx
calx test itemnames.calx
calx test mobnames.calx
calx test stacksizes.calx
calx test mapgen.calx
```

The generated modules carry their own tests: `calx test gen/packets.calx` (and the others) from
`engine/`. The mapping tables are tested by `calx test mappings/lookup_test.calx` from `engine/`.
