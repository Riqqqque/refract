# What each block does on each client

A client works out a lot about a block by itself: what the player bumps into, what they aim at, how long it takes to dig.
A block it doesn't have it works out from the stand-in it is shown, and where that differs from the server the player
notices: they are put back, or the block returns. This folder finds every such difference, for every block and version.

```sh
node tools/textures/facts/fetch.mjs <folder>      # 1.14.4 and newer, from Mojang's own clients
node tools/blocks/old-facts.mjs <folder>          # 1.8.9 to 1.13.2, from their servers
node tools/blocks/table.mjs build/xlate <folder>  # the counts, one column per version
node tools/blocks/table.mjs build/xlate <folder> --only 'lower for the client' --clients 47
node tools/blocks/digging.mjs build/xlate <folder>/servers <folder>  # engine/gen/digging.*, or with --check whether they are up to date
node tools/blocks/shapes.mjs <folder>             # shapes.bin, from which docs/BLOCKS.md is counted
node tools/blocks/obstacles.mjs                   # engine/gen/obstacles.calx, from shapes.bin
node tools/blocks/picks.mjs                       # engine/gen/picks.calx, from shapes.bin and the names of 26.4
node tools/blocks/solid.mjs                       # engine/gen/solid.calx, from the same: what nobody can see past
node tools/blocks/breaks.mjs <folder>             # engine/gen/breaks.calx, or with --check whether it is up to date
node tools/blocks/shelved.mjs                     # engine/gen/shelved.calx, or with --check whether it is up to date
node tools/blocks/colors.mjs                      # how far the color of each stand-in is off, and which would be closer
```

The folder has to lie outside the repository. The first two need Java 25 and fetch from Mojang. The table takes ten seconds.

- **The facts are the games' own.** `OldBlockFacts.java` starts a server's registries and nothing else, puts each state alone at
  0 64 0 with air around it and asks for its boxes, hardness and tool. The old jars have no names, so it finds each method by
  its types and by blocks whose answer is known. The boxes of 1.8.9 were compared with those read from the client by hand:
  1,382 of 1,394 states are the same, and the other twelve are anvils, which that reading had not turned.
- **What the client is shown** comes from the real chain, through `xlate`. From 1.17 on the tools come from the tags the chain sends.
- **A class says what differs, not how bad it is.** A block that is lower, narrower or not solid for the client would put the player
  back: the server takes no move into a shape that wasn't touched before. So the engine tells the server a place outside of it, for the blocks in
  `engine/gen/obstacles.calx`. One that is higher or solid only for the client is just in the way. The survival stages `stand` and `walk-through` try both.
- Before 1.13 the client works out connections, corners and doors from the blocks around, so those states are left out.
- Digging is compared for a diamond tool of the server's kind and for the bare hand. "Too early" is less than 0.7 of the
  server's time, "too slow" more than half as much again.

## The shapes in the repository

`shapes.bin` has the boxes of every block state of every version, and whether it breaks at one click: numbers measured in the games, nothing of
Mojang's. With it [BLOCKS](../../docs/BLOCKS.md) and the [table of all versions](../../docs/COMPATIBILITY.md) are counted anywhere in a second, by
`node tests/harness/bin/compatibility.js`. Its count was compared with the one through the real chain for 30 versions on 22 December 2026: the same blocks
on each, but for the six infested stones, which the engine sends as plain stone to the versions that need it. Make it again for a new version of the game, or a new fact.

## The colors

`colors.mjs` compares each block's textures with those of the block it is shown as, on twelve versions, and with a pattern (`'_wool_stairs$'`) says which others would be
closer. It writes nothing. Use it for the blocks of a new version of the game, before you choose their stand-ins. A number says nothing of the
pattern: warped planks are as green as dark prismarine, and have boards.

## What lies on a shelf

`shelved.mjs` works out how large each item is on a shelf and where, from the models in 26.4's client, for `engine/steps/s777_778/shelves.calx`. Games
without shelves get an item on display for each thing, which they draw as in an item frame, and the table says what lies between the two. It also has the
name of every item as a hash, because a block entity names its items. Run it again for a new version of the game.

## The digging speed

`digging.mjs` writes how hard every block state of every version is and which tools dig it, for `engine/dig_speed.calx`. The
engine compares the server's block with the one the client is shown while it runs. From 1.17 on the server's tags say what
digs a block, and a stand-in is in those of what it stands for, so run it again after a change of the stand-ins and for a new version
of the game. `tests/harness/bin/tags.js` says when the table has other tools than the tags. The table still counts "too early" and "too slow" by what the client does by
itself, without the help.

## What a middle click gives

`breaks.mjs` writes what each block sounds like when it breaks and how many pieces fly, for `engine/world_events.calx`: only for blocks an older game lacks, and
for sounds it gets with Refract's pack. The sets of sounds are plain data in 26.4's client. Make it again after a change of `tools/textures/sounds.txt`.
It also writes what each block sounds like when it is put down, for `engine/own_hands.calx`: 1.8 doesn't play that for the player who does it.

`picks.mjs` writes which item each block of 26.4 gives when it is picked, and whether it fills its place for who aims at it, for `engine/picks.calx`, and which items aim for themselves, for `engine/pours.calx`. Nearly every block gives the
item of its own name. The others were read in the game's code (`getCloneItemStack` in 26.4.1), and the file names them. Look there for blocks of a new version whose item has another name.
