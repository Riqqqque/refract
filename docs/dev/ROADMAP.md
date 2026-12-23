# Roadmap

## Current target

One native plugin on current Calcite. See the [install guide](../../plugin/README.md).
Every [version](https://github.com/TrygveDev/refract/releases) is one `refract.calcite`, and
`plugin/get-sdk.sh` pins the host revision the plugin is built and tested against. The next goal is that every item
and block of 26.4.1 looks right and works on every client from 1.8 to 26.4.

## Remaining work

One section per area. Each entry says what a player notices, on which versions, how sure that is, and where a fix starts:

- **measured**: seen in Mojang's own client, or with a bot against Calcite
- **read in code**: follows from our code, the tables or the client's own files, not tried in play
- **suspected**: a lead nobody has followed yet

Take an entry out in the pull request that fixes it, and add what you find. What a player notices in ordinary play also has a line in
`docs/what-differs.json`, from which the [table of all versions](../COMPATIBILITY.md) is made ([how](TESTING.md#the-numbers-on-that-page)).

### Textures

- **Up to 1.13.2 most newer blocks have no look of their own.** With the texture pack, 1.13.2 shows 250 of the 713 blocks it lacks as themselves, and the games before
  1.13 between 50 and 60 of 900, because they have few states to spare. None is left that anything newer could use
  ([why](LEGACY_TEXTURES.md#18-to-1122)). *Measured.* Which blocks, and why not the others, is in
  [BLOCK_LOOKS](../BLOCK_LOOKS.md). From 1.9 on an armor stand could wear them as it does on 1.14, on items told apart by their wear. Nobody has tried it. Start: `tools/textures/coats.js`.
- **From 1.14 on [displays](LEGACY_TEXTURES.md#displays-over-a-stand-in) show the rest**, up to 1.19.3 armor stands: 488 of 635 on 1.14.4, 435 of 548 on 1.16.5, 338 of 413 on 1.18.2, 220 of 251 on
  1.21.1. They are there for the nearest blocks up to 32 blocks away, 1,024 at most and 512 stands. Farther off, or in a city of newer stairs, a player sees the stand-ins. *Seen* in Mojang's own game. What still goes
  as something else is what the game draws by code (signs, copper chests, golem statues), and a few whose stand-in sticks out or that give light.
  From 16 blocks away a stand-in can come through its armor stand in stripes: *seen* on one step of stairs on 1.14.4. More and smaller
  steps in `RINGS` of `laid.calx` should mend it.
- **In survival a middle click on a newer block takes nothing in hand** on 1.21.3 and older, even if the player has that block. The game looks for the
  stand-in's item by itself, and tells the server only when it finds one. *Read in code.* In creative it says what it took, and there `engine/picks.calx` puts it
  right. Still a stand-in there: a block picked with the control key held, which comes with what is in it, and one picked while swimming or gliding, when
  the eyes are lower than the plugin takes them to be.
- **After a plugin's resource pack** players on 1.20.3 to 26.3 see stand-ins, because nobody knows which files that pack has. Calcite knows the files of the pack it makes from its plugins' assets, and
  could tell. *Read in code.* Start: `OtherPack` in `engine/steps/s777_778/packs.calx`.
- **A pack of the server's own over 25 MB**, or over what the owner has set, 50 at most, goes to players on 1.20.2 and older without the newer textures, and so does a pack from another plugin. Why, and how smaller ones are joined, is in
  [LEGACY_TEXTURES](LEGACY_TEXTURES.md#one-pack-out-of-the-servers-and-ours).
- **Who joins a server with a pack of its own while the packs are made** gets Refract's at the next join on 1.20.3 and newer. *Read in code.* Start: `arrived` in `engine/steps/s777_778/packs.calx`.
- **Three items are lit a little differently in a slot** up to 1.16.5: `calibrated_sculk_sensor`, `shelf_mushroom` and `decorated_pot`.
  *Seen in Mojang's own client.* Those games can't light them from the front, see [LEGACY_TEXTURES](LEGACY_TEXTURES.md).

### Items

[ITEMS](../ITEMS.md) lists what every item becomes on every version, and why where that isn't like the real one. *Measured* in the
packets. What is left:

- **A spear's charge on foot does nothing on 1.8**, because the game walks slowly while it blocks with the sword it is shown. On
  a mount it should work, which was not played. Up to 1.21.10 a shield in the off hand goes up with every use of a spear, and slows the player too. *Read in the jars.*
- **A brush makes a mooshroom vanish** for the player who clicks it, up to 1.12.2: the game shears it, and takes the mooshroom away
  before the server has made a cow of it. It is back when the player has been away. *Seen in Mojang's own client.* Everything else a stand-in does
  to a mob is put right (`engine/mob_clicks.calx`), but for hearts over an animal that wasn't fed. So is what anything does to a mob
  that is shown as another, but for the hearts 1.8 shows for half a minute over a strider fed wheat.
- **Stand-ins stack higher or lower than the real item** up to 1.20.4, where a stack can't say its limit itself.
- **A rare newer item has a colored name in the list on a closed box** on 1.20.5 to 1.21.11, where the game writes them all in one
  color. *Read in code.* On older versions `uncolor` in `engine/steps/s765_766/items.calx` takes the color off.
- **A piglin head on someone's head is a skeleton skull** up to 1.19.2. It is right in a slot and in the hand, but the game draws a worn
  skull with code of its own, which no pack changes. *Measured* in the packets.
- **The player's own copper armor looks like iron armor when worn** on 1.20 to 1.21.1 if the piece has a trim of its own, and to who hasn't got the pack on 1.20 to 1.21.8. On others it is
  leather dyed like copper there, as it is on everybody up to 1.19.4 (but for the player's own boots from 1.17 on). It could be on the player too. A horse's looks like iron armor up to 1.13.2.
  Why is in [LEGACY_TEXTURES](LEGACY_TEXTURES.md). *Read in code.*
- **A hotbar saved in creative mode forgets enchantments in full boxes** if it was saved while many boxes were in sight and is loaded
  on another day. *Read in code.* Why is in [MAPPINGS](MAPPINGS.md), "Creative stacks".
- **A creative player who picks an item off a frame** on 1.21.3 or older gets it without what the version doesn't know. The game
  does that by itself, from the frame's metadata, which `engine/whole.calx` doesn't mark. *Read in code.*
- **On 1.8 no item has a look of its own**, because that game can't tell two of one kind apart. From 1.9 to 1.13.2 blocks, food, maps, boats and
  full buckets keep their stand-in, which does what they do. Why is in [ITEMS](../ITEMS.md). Boats, rafts and buckets could have
  theirs since Calcite leaves out the rest of a click that was taken, but would show late when they are used.

### Blocks

- **Digs of a stand-in take as long as the real block's**, since the client gets the server's speed for them
  (`engine/dig_speed.calx`). What is left of blocks that go too early or too slowly:
  - A block the client breaks with one click and the server doesn't: a lantern, a candle or an amethyst cluster as a plant or a
    torch. One click is enough, where 26.4.1 wants the button held, and the server is through on its own time. *Measured* with bots (`one-click`).
    Until then a block that takes it more than 1.5 seconds is in sight again, and a player who holds the button digs it as on 26.4.1 (*seen* in Mojang's own
    1.8.9, 1.12.2, 1.16.5, 1.19.2, 1.20.4 and 1.21.1, scene `button-held.json`). What
    goes as something without any hardness, such as a lantern as a torch, flickers. To want the button held, the engine would have to
    tell one click from a held button, which clicks again every six ticks once the block is back.
    No speed helps against a hardness of 0, only another stand-in, which is why infested stone is plain stone from 1.13 to 1.16.5.
  - A block that takes the client four ticks or less by itself can be gone before the help is there. It comes back once. With the texture
    pack that is, on 1.19 to 1.19.4, what goes as a chorus flower or as cherry leaves: cherry and pale oak planks, pale oak wood, copper grates and
    trial spawners. `cost` in `tools/textures/match.js` could prefer a carrier that is slower than the block over one that is faster.
  - While a dig is hurried, the arm of a client before 1.20.5 swings too fast to be seen, from about twice the speed on. *Seen* in
    Mojang's clients.
  - What a tool may harvest is not looked at, only what it digs: a wooden pickaxe on copper is as slow as the stand-in lets it be.
  - A copper pickaxe is shown as an iron one up to 1.21.8, which is right for all it can harvest (a speed of 6 for 5). On gold, redstone,
    diamond and emerald ore, where it gets nothing, the client is through four times too soon, and the ore comes back until
    the server is. From 1.20.5 on the stack could say so itself, in `tool`. *Read in code.*
  - Conduit power doesn't hurry a client before 1.13, which has no such effect. *Read in code.*
- **The light of a stand-in, once a block is put down.** A chunk comes with the server's light, so what stands there when a player comes is lit right. After
  a change the game works the light out by itself, from the block it is shown, until the chunk is sent again: a lightning rod shines up to 1.16.5, since an
  end rod does, and glow berries, lava in a cauldron and a charged respawn anchor give none. From 1.17 to 1.20.2 it is only weathered and oxidized copper bulbs, trial
  spawners and vaults, which stay dark. The server sends light only to who has the chunk at the edge of their view, as Mojang's does, and a plugin
  can't ask for it. *Read in code*, and counted from the games' own light of each block. It takes a call in Calcite that sends one player a chunk's light. Up to 1.13.2 light comes only with the
  blocks.
- **Stand-ins that are solid where the block is not.** Powder snow can be stood on up to 1.16.5 by who has no pack, on 1.8 by who has not turned it on. *Read in code.* [BLOCKS](../BLOCKS.md) has them all, on every version. Start: the block tables ([MAPPINGS](MAPPINGS.md)).
- **A refused placing is only tried on samples**: doors, beds, a tall plant and buckets when the
  server says no (scene `refused-halves.json`, and `protected` and `buckets` in the survival suite). What is allowed has been gone through: every item placed on land and in water, and
  every block clicked with an empty hand and 29 items, does on 1.8.9, 1.9.4, 1.12.2, 1.13.2, 1.14.4, 1.16.5, 1.17.1, 1.19.4, 1.20.4 and 1.21.1 what it does on 26.4.1
  ([how](TESTING.md#placing-and-using-every-block)). *Verified end to end* with bots; on 1.12.2 and 1.16.5 also with 100 ms of
  latency, but for the clicks with something in the hand.
- **A fence keeps an arm toward a fence the server refused beside it**, on 1.13 to 1.18.2: the game turns the blocks around by itself, and nobody tells it of those again. *Seen in Mojang's own
  client* on 1.13.2, 1.14.4, 1.16.5 and 1.18.2 (run 51245575815), and not on 1.12.2, which works it out as it draws, nor on 1.19.4. Panes, walls, stairs and chests should do the same. Start:
  `engine/halves.calx`, which does it for the upper half of a door, and `Ctx.ask_around`. The stack in the hand also looks one smaller then, on 1.21.4 too.
- A hole dug from more than 5.5 blocks away stays open on the client up to 1.18.2, because the plugin tells of no block that far away: it
  could be one Calcite hides from the player. *Read in code.*

### Movement

- **Small blocks an older game has less of, in another pose.** Players who crouch, swim or glide are taken to stand
  (`engine/steps/s777_778/obstacles.calx`), so one who crawls under a hanging lantern is led around it. *Read in code.*

### Containers and crafting

- **A click that fills or empties a bundle is answered with the bundle again**, from 1.17 on. On a slow connection the player may have clicked on by then, sees an older picture for a moment, and a click
  made in it can go missing. *Read in the code.* One that only moves the bundle isn't (`engine/steps/s777_778/bundles.calx`), nor is one on any other stack (`engine/steady.calx`, `engine/checksums.calx`).
  Idea: make the server's own checksum of `bundle_contents`, which takes that of every component a stack in it can have.

### Entities

[ENTITIES](../ENTITIES.md) has every entity on every client, with its stand-in, size, name and what is lost. Nothing here throws a client
out. All *read in the client's files* unless it says otherwise.

- **Stand-ins of another size**, *measured* with the table, where the old game has nothing closer that also moves and answers as the entity does: a turtle is a squid and a phantom a bat up to 1.12.2, a bee a
  parrot or a bat up to 1.14.4, a warden an iron golem up to 1.18.2, a camel a horse up to 1.19.2 so that it can be ridden, a llama a horse up to 1.10.2. Start: `tools/datagen/mappings/fallbacks.txt`.
- **A mannequin before 1.21.9** is a player with its skin, gear, pose and name. The line below its name is left out: a text display could show it
  from 1.19.4 on. So is a name that only shows when the player aims at the figure, and a skin the server knows by its owner's name alone, which a newer game
  looks up at Mojang. Start: `engine/steps/s772_773/figures.calx`.
- **A cushion before 1.19.4** is a falling carpet: a quarter as high as it should be, and a click finds it a whole block high. Laid on a carpet, it
  takes that one out of the client's view until its block is told again.
- **A thrown potion can lose its colour** on 1.9 to 1.9.4. Vanilla has the same fault.
- **Wind charges burn** on 1.8, where they are small fireballs, and a player can't hit one away. Nothing white flies there without falling.

### Interface

- **Some sounds have a poor stand-in**: [SOUNDS](../SOUNDS.md) has them all. Since [the pack has newer sounds](LEGACY_TEXTURES.md#the-newer-sounds) this is about
  players who say no to it, about their first visit, about 1.8, and about a quarter of the sounds on 1.9 to 1.12.2 that the 5 MB have no room for. 1.8's own
  table is made by hand and misses 17 sounds that 1.8 has.
- **What an older game still doesn't see of the world**: the purple line from where an enderman, a shulker, a dragon egg or a player who ate a chorus fruit was to where they went, up to 26.2: 26.3 draws it for an event of its
  own. The cloud at the place an enderman or a player left is there, because the server still sends the older word for that too; copper that is scraped or waxed up to 1.16.5, dust under a mace up to 1.20.4, and flames of a trial spawner. Their sounds are there.
  *Read in code.* Start: `LEFT` in `tests/harness/lib/world-events.js`, and `engine/world_events.calx`.
- **What the pack's sounds don't reach yet**: what a player digs and steps on, and from 1.9 on what they place, which a game plays by itself; copper that a player scrapes or waxes up to 1.16.5, which only others hear; what a mob does and the server only says by a number
  (`entity_status`: an evoker's fangs, a totem up to 1.10.2, an armadillo that peeks), sounds that follow an entity up to 1.19.2, and players on 1.20.2 and older on a server with a pack of its own, whose one pack has no sounds.
  *Read in code.* Start: `engine/types/sound.calx`, and `engine/textures/joining.calx` for the last.
- **Coordinates completed in a command are 64 too high** on 1.13 to 1.16.5. *Read in code.* It waits for command completion in Calcite.

### Joining and tags

- **Real accounts.** Mojang's own client has joined and stayed on all 52 versions, but offline. In online mode only four releases
  were tried by hand ([real-client checks](TESTING.md#real-client-checks)), the rest are bots. 1.21.2 was never started: it shares its
  protocol with 1.21.3.
- **Join time.** Building the chain is the slowest part. On 1.8.9 it came to 8.5 million loop turns in one call, the first configuration
  frame (`custom_payload`). On one of GitHub's machines Calcite stopped that call at 21.7 ms, and the player was out. Now no call of a login takes
  more than 1.2 million, or 1.7 on a server without compression. *Counted.* The one that was also timed to its end, 0.9 million on 1.15.2, took
  5.2 ms there while two servers started at once, so the largest may take 7 to 10 of the 20 ms on such a machine. Then comes the tags packet (2 to 3 ms, *measured*). The aim is 1 ms a frame. `s763_764` lets 64 chunks through a tick, which
  nobody has tuned.
- **Newer clients on an older server** are not supported. Add routes as protocols appear beyond the server. The steps that lead up
  don't make a general implementation.
- **Many players at once** are *measured* with bots, up to 50 of seven versions for some minutes ([what they cost](TESTING.md#what-older-players-cost)). Left: 100, an hour or
  more, and joins of so many in the same second. With 50 of them on one of GitHub's machines most of the 1.8.9 players weren't in within a minute.
- **A call that took too long on 1.21.1**, *seen once* and ours until shown otherwise: 20.262 ms of 20 in `net`, which cost the player the
  connection. There were ten bots, the machine was busy to 94 to 99 %, and the player was flying over new land. The packet isn't
  known, as Calcite's report went with the server's folder. By loop turns nothing stands out: in three recorded visits to the same server, 197,000 packets,
  the dearest on 1.21.1 is the registries at the join with 548,000 (1.21.8: 320,000), and a chunk in flight takes at most 74,000 (60,000).
  A million is 0.5 to 1.7 ms ([how](TESTING.md#the-slowest-call)).
- **Making the texture packs goes over its 10 ms now and then**, *suspected* to be a slow moment of the machine, and not shown. Calcite then drops that step, Refract takes it again, and the packs come a
  second or two later. In one night (run 51240426147) it was once each in the visits of 1.13.2 (10.2 ms), 1.15.2 (10.3) and 1.21.3 (13.2 on the processor), 3 of 52, three seconds after the start with nobody on. The night before
  (run 51232380070) had 0 of 52. It was also seen in runs 51212256404 (10.7 ms) and 51232779934 (12.8), before the late packs and the Calcite they need. Against that stand 24,000 steps on GitHub's machines, some with every processor
  busy, of 1.35 ms at most (run 51243531578). Nobody has caught the step it is.
- **A server with a resource pack of its own can have Refract switched off**, *seen once* in two runs with ordinary joins (run 51237414340): three steps over 10 ms while the packs were joined, then four of the players' questions
  about them within a second, and Calcite turns a plugin off after five in a minute. *Read in code:* every question reads and writes all that is remembered of the pack that is looked into. Start: `Now` in `engine/textures/looking.calx`.

### Tools and tests

- **The Windows library hasn't run on a processor without AVX2.** It is built the same way as the Linux one, which [has](TESTING.md#on-a-processor-without-avx2). qemu's user mode
  runs Linux programs only, so it takes such a computer, or a whole Windows inside qemu.
- **The log shows a lost packet only once per connection.** One line for each new kind in a server run would tell an owner more. Start:
  `plugin/refract_plugin.calx` and `plugin/debug.calx`.
- **The audit of meanings** on the branch `audit/semantics` compares what a packet's values mean in each version. It needs its
  coverage map, tests and a CI step. Leads it has not followed: map colours, `craft_progress_bar`, types of command
  arguments, the `MC|*` channels in `s340_393`, `edit_book` in `s753_754` and `s755_756`, spawns of paintings and orbs, fields
  of the configuration and login, and biomes with a particle the client lacks.
- **A real account behind a Velocity** is not tried. Bots on every version from 1.13 are, and Mojang's own client on 20 of them, with a login service of ours
  ([Behind Velocity](TESTING.md#behind-velocity)).
- **An error in the game's own log**, on 22 December. A visit goes red on such a line, and nothing leaves it out on most versions. The other parts of those visits passed.
  - The sound engine at a change of world: `Stop: Invalid name parameter.` It is the game's own on 19 versions from 1.14 to 1.21.8, where it no longer turns a visit red ([REAL_CLIENTS](REAL_CLIENTS.md#the-tour)). *Suspected* to be on
    every version from 1.14 on: the others changed worlds 200 times each on Mojang's own server and didn't say it (run 51243011228), but on those that did it was often once in 200. 1.21.4 logged it in a visit (run 51067464342), as the player
    went into the Nether, and not on Mojang's own server in 400 changes. There 1.15 said it once from the thread that draws too, and that is still an error to us.
    Start: `SOUND_ENGINE` in `tests/harness/lib/real-client/logs.js`. A version goes in when it has said it with no Refract near.

## Translation and multiplayer checks

On Windows x64 with a release build of Calcite `d33a4341`, the one-file
plugin passed the [gallery](TESTING.md) and 318 local-session checks across
52 protocols. The initial run passed 936 offline gameplay stages. After the
final numeric button and trapdoor adjustment, all 11 affected protocols
passed another 198 stages.

The previous translator failed 8,129 block and 1,616 inventory checks when
counting each source and client protocol pair separately. The revised build
passed all 1,967,680 block updates and 87,620 plain inventory stacks.
The [sweeps](TESTING.md#block-state-and-inventory-sweeps) describe what is
checked and where a stand-in is still approximate.

Three rounds of ten simultaneous joins passed. Separate tests added one player
every 250 ms on a fresh flat world at each size. Groups of 10, 50, 100 and
200 players passed player list, group chat, keep-alive and disconnect checks
with zero reported translator faults. These tests rotated ten protocols from
47 to 775. Heavy play is measured with
up to 50 ([what they cost](TESTING.md#what-older-players-cost)), real accounts at these player counts are not.

## One-file install

The default install uses `plugins/` on [Calcite #1368](https://github.com/ellipog/calcite/pull/1368).
The [compatibility matrix](../COMPATIBILITY.md) includes earlier runs on
a host with #1329 and [Calcite #1333](https://github.com/ellipog/calcite/pull/1333).
The initial Windows run passed 27 of 29 complete gameplay sessions. Clients 1.15.1
and 1.20.1 timed out during configuration on some attempts. The same issue affected
1.14 and 1.14.1. Earlier reports labeled 1.14.2 actually sent protocol 477 (1.14).
After the handshake correction, three runs announced 485 and completed all 18
stages with clean disconnects. The 1.14.3 and 1.14.4 runs also passed.

After [#97](https://github.com/TrygveDev/refract/pull/97), the four affected clients
each passed three complete sessions with the original 10 ms frame limit on Windows.
All 216 stages passed, including a 20-second stay with a keep-alive and a clean leave
on each attempt. These are the runs recorded in the chart.

The same four clients also joined one server together in three rounds at 10 ms and
three rounds on the proposed [20 ms host](https://github.com/ellipog/calcite/pull/1341).
Each round used a fresh server. All clients received chunks and a keep-alive and left
cleanly. These concurrent probes cover joining and idling, not full gameplay under load.
See [how to repeat both checks](TESTING.md#direct-plugin-sessions).

All four protocols from 26.2 to 26.4.1 completed all 18 stages in a direct run on
Windows with the default limits and a 20-second idle. Two earlier runs on 26.3 and
26.4 exceeded the host's 50 ms wall-clock safeguard during concurrent builds.
Both passed three subsequent sessions each, including the combined host build with
the proposed admission callback and frame limit. Keep the wall-clock failures in
mind when testing under load.

### 1.8 through 1.13.2

The 14 remaining protocols completed all 252 offline stages on Windows using a
release host with frame timing enabled and the original 10 ms allowance. Each
client received a keep-alive during the 20-second stay, loaded three new rows of
chunks while exploring and disconnected cleanly. In a separate test, two groups
of seven clients each joined a fresh server three times. All 42 connections passed.

Before the startup optimizations, the slowest frame in these full sessions was
the first 1.11 configuration packet (24 bytes, 9.43 ms wall time). The two
concurrent groups peaked at 8.29 ms and 7.79 ms. With compression disabled,
one of two additional 1.11 joins failed at the original 10 ms limit.

After splitting setup across login and configuration, indexing the embedded
mapping directory reduced the median first configuration call from 2.62 to
2.13 ms in ten alternating pairs of fresh 1.11 joins with compression. The
median sum of compression, success, first configuration, tags and play login
fell from 18.23 to 16.83 ms. Both uncompressed joins on each build passed.
These measurements are from one Windows host. They do not establish a worst
case under load or guarantee a 1 ms callback.

## Direct plugin verification

The harness targets one Calcite 26.4.1 server protocol, 779. Its offline session covers
login, spawn, chunks, movement, chat, blocks, inventory, entities, containers, weather,
signs, tab list, damage, death, dimension travel, exploration, idle and clean disconnect.
Run `node tests/harness/bin/refract-e2e.js --task direct` after building the plugin.
The 26.2 and 26.3 probes check initial play and chunks separately. The 26.4 bot also
tests game rules. The initial 26.2–26.4.1 online suite passed all 28 checks twice.
The control without #1350 passed 20 checks including explicit pre-key refusals.

The extended Windows x64 development host with #1329, #1333 and the full
#1350 exchange passed 268 online checks across all 52 protocols at the
default compression threshold, then passed all 268 with compression disabled. Each protocol used a fresh
local session identity and had to reject an invalid session before play.
A valid session had to return the verified UUID, load terrain and exchange chat.
[Real-client checks](TESTING.md#real-client-checks) cover four releases on the development host.
A release build on Calcite `d475bfa0` with #1329 (`269e0609`) and #1350 (`c8764993`)
passed all 318 online checks across 52 protocols using only `plugins/refract.calcite`.
It used the default capability policy from #1368 without #1333. Separate controls
verified that an explicit packet denial and strict mode without trust both blocked
the plugin. The full gameplay suite in online mode remains unverified.

In a concurrent four-server offline run, 51 sessions passed. Protocol 485
disconnected during idle on a 54.31 ms wall-clock call (50 ms limit). Three
subsequent full 485 sessions passed. The final combined build passed all 936
offline stages, including keep-alive and clean exit on every protocol. There
were no parser or handler errors. The 24-byte first configuration call for
1.11 measured 2.17 ms. All 42 joins in six additional seven-client rounds for
1.8–1.13.2 passed. The slowest frame in those rounds took 8.79 ms.

These runs kept the original 10 ms allowance. They do not guarantee every
frame will finish inside 10 ms of wall time. The full parallel run included
a 10.15 ms play login on protocol 47 and a 14.49 ms play frame on 578. Neither
triggered a host fault.

An earlier Windows x64 run on Calcite `e62cab00` with a 25 ms grant passed all 18 stages and a clean leave
for each release protocol below. The idle stage was shortened to 400 ms for this run.
These bot sessions cover the listed actions. They did not exercise vanilla rendering or real accounts.

| Protocol | Client | Protocol | Client | Protocol | Client |
|---|---|---|---|---|---|
| 573 | 1.15 | 757 | 1.18.1 | 767 | 1.21.1 |
| 575 | 1.15.1 | 758 | 1.18.2 | 768 | 1.21.3 |
| 578 | 1.15.2 | 759 | 1.19 | 769 | 1.21.4 |
| 735 | 1.16 | 760 | 1.19.2 | 770 | 1.21.5 |
| 736 | 1.16.1 | 761 | 1.19.3 | 771 | 1.21.6 |
| 751 | 1.16.2 | 762 | 1.19.4 | 772 | 1.21.8 |
| 753 | 1.16.3 | 763 | 1.20.1 | 773 | 1.21.10 |
| 754 | 1.16.5 | 764 | 1.20.2 | 774 | 1.21.11 |
| 755 | 1.17 | 765 | 1.20.4 | 775 | 26.1.2 |
| 756 | 1.17.1 | 766 | 1.20.6 |  |  |

## Step evidence

Earlier rows record how individual steps were originally checked. References to the
old proxy are historical. The current test path is the plugin.

| Step | Versions | Down | Up |
|---|---|---|---|
| s047_107 | 1.8 to 1.9 | | |
| s107_108 | 1.9 to 1.9.1 | | |
| s108_109 | 1.9.1 to 1.9.2 | | |
| s109_110 | 1.9.2 to 1.9.4 | | |
| s110_210 | 1.9.4 to 1.10 | | |
| s210_315 | 1.10 to 1.11 | | |
| s315_316 | 1.11 to 1.11.2 | | |
| s316_335 | 1.11.2 to 1.12 | | |
| s335_338 | 1.12 to 1.12.1 | | |
| s338_340 | 1.12.1 to 1.12.2 | | |
| s340_393 | 1.12.2 to 1.13 | | |
| s393_401 | 1.13 to 1.13.1 | | |
| s401_404 | 1.13.1 to 1.13.2 | | |
| s404_477 | 1.13.2 to 1.14 | | |
| s477_480 | 1.14 to 1.14.1 | | |
| s480_485 | 1.14.1 to 1.14.2 | | |
| s485_490 | 1.14.2 to 1.14.3 | | |
| s490_498 | 1.14.3 to 1.14.4 | | |
| s498_573 | 1.14.4 to 1.15 | | |
| s573_575 | 1.15 to 1.15.1 | passthrough, matching packet tables | passthrough |
| s575_578 | 1.15.1 to 1.15.2 | passthrough, matching packet tables | passthrough |
| s578_735 | 1.15.2 to 1.16 | verified end to end: mineflayer 1.15.2 passed all 18 `refract-e2e` stages against Calcite 26.4.1 through the whole chain (with the local harness patch `s754_755` needs). Schema-checked: a vanilla 1.16 capture translates with 49,665 of 49,665 play packets valid in 1.16 before and 49,674 of 49,674 in 1.15.2 after, every chunk, section, biome, stack and block state walked and paired by name with its source; a mineflayer 1.15.2 client through the proxy (patched locally to log into a 1.16 backend) on vanilla 1.16 passed the whole bot session and a trip to the Nether with a piglin, hoglin and strider. The codec's dimension types as 1.15.2's numbers (a type it lacks by its sky light and ceiling), a world change of the same number through another, spanning chunk longs and heightmaps, lightning as a weather entity, equipment one slot a packet, metadata indexes, new mobs as stand-ins, RGB text and hover contents, attribute keys, the UUID argument, smithing recipes and the smithing screen, custom statistics, menus, enchantments, biomes, block state, item, entity, particle and sound IDs; unit-tested packet by packet | written where the client sends something that changes: `use_entity` (sneaking, from `entity_action`), `abilities`, `update_jigsaw_block`, item IDs in stacks; unit-tested; the rest not written |
| s735_736 | 1.16 to 1.16.1 | verified end to end: mineflayer 1.16 passed all 18 `refract-e2e` stages against Calcite 26.4.1 through the whole chain (with the local harness patch `s754_755` needs). Schema-checked: a passthrough, as the two server jars differ in no class but `DetectedVersion` (every class compared) and their data reports are equal; a vanilla 1.16.1 capture translates with 57,961 of 57,961 play packets valid in 1.16, byte for byte unchanged; a mineflayer 1.16 client through the proxy (patched locally to log into a 1.16 backend) on vanilla 1.16.1 passed the bot session without the console stages | unit-tested: a passthrough |
| s736_751 | 1.16.1 to 1.16.2 | verified end to end: mineflayer 1.16.1 passed all 18 `refract-e2e` stages against Calcite 26.4.1 through the whole chain (with the local harness patch `s754_755` needs). Schema-checked: a vanilla 1.16.2 capture translates with 60,300 of 60,300 play packets valid in 1.16.1, every chunk, section, biome, stack and block state walked and paired by name with its source; a mineflayer 1.16.1 client through the proxy (patched locally to log into a 1.16 backend) on vanilla 1.16.2 passed the whole bot session and a trip to the Nether with piglins and a brute. The 1.16.2 codec, dimension and biomes as 1.16.1's, section updates as chunk ones, piglin metadata, the brute as a zombified piglin, block state, item, entity and sound IDs; unit-tested packet by packet | written where the client sends something that changes: the recipe book (`crafting_book_data` as `displayed_recipe` or four `recipe_book`), item IDs in stacks; unit-tested; the rest not written |
| s751_753 | 1.16.2 to 1.16.3 | schema-checked: a passthrough, as the two server jars differ in no network class (every class compared) and their data reports are equal; a vanilla 1.16.3 capture translates with 52,573 of 52,573 play packets valid in 1.16.2, byte for byte unchanged; a mineflayer 1.16.2 client through the proxy (patched locally to log into a 1.16 backend) on vanilla 1.16.3, and on vanilla 1.16.5 through `s753_754` too, passed the bot session without the console stages; against Calcite 26.4.1 through the whole chain, a mineflayer 1.16.2 client passed all 18 `refract-e2e` stages (with the local harness patch `s754_755` needs) | unit-tested: a passthrough |
| s753_754 | 1.16.3 to 1.16.5 | schema-checked: a vanilla 1.16.5 capture translates with 63,848 of 63,848 play packets valid in 1.16.3; `edit_book`'s hand becomes the inventory slot 1.16.5 reads (the selected hotbar slot, followed from `held_item_slot`, or 40); a mineflayer 1.16.3 client through the proxy (patched locally) on vanilla 1.16.5 passed the bot session without the console stages and edited books in hotbar slot 3 and the offhand, which without the step stay unedited; against Calcite 26.4.1 through the whole chain, a mineflayer 1.16.3 client passed all 18 `refract-e2e` stages (with the local harness patch `s754_755` needs) | unit-tested: `edit_book`'s slot becomes the hand; the rest passes |
| s754_755 | 1.16.5 to 1.17 | verified end to end: mineflayer 1.16.5 passed all 18 `refract-e2e` stages against Calcite 26.4.1 through the whole chain, as did 1.16.3 and 1.16.2; the bot's console commands were given the moved Y by a local harness patch (`docs/dev/requests/steps-s751_755.md`). Schema-checked: a vanilla 1.17 capture translates with 57,579 of 57,579 play packets valid in 1.16.5, and a vanilla 1.18 capture taken down the chain with 46,665 of 46,665; chunks, light, block entities, stacks and metadata walked, 0 errors. The world's lowest 256 blocks are shown from the client's y 0 (Calcite's -64 to 191), with every Y moved both ways; the split title, border, combat and destroy packets put back; `ping` through a `transaction`; the codec, chunks, light and heightmaps in 1.16.5's shape; metadata indices; sounds and custom stats from the registry reports; each click confirmed with a `transaction` (down only) | not written (only `settings`, `window_click`, `transaction`, the stacks and the Ys converted from the client) |
| s755_756 | 1.17 to 1.17.1 | verified end to end: mineflayer 1.17 passed all 18 `refract-e2e` stages against Calcite 26.4.1 through the whole chain. Schema-checked: a vanilla 1.17.1 capture translates with 51,370 of 51,374 play packets valid in 1.17 (the 4 are `sculk_vibration_signal`s the harness schema misreads; the vanilla 1.17 capture fails the same way); chunks, light, block entities and item stacks walked. State IDs dropped and filled back in per window, the cursor as `set_slot` -1 -1, one `destroy_entity` per entity, `edit_book` as pages and title (down only) | not written (only `window_click` and `edit_book` converted from the client) |
| s756_757 | 1.17.1 to 1.18 | verified end to end: mineflayer 1.17.1 passed all 18 `refract-e2e` stages against Calcite 26.4.1 through the whole chain. Schema-checked: a vanilla 1.18 capture (generated world) translates with 46,681 of 46,685 play packets valid in 1.17.1 (the 4 are `sculk_vibration_signal`s the harness schema misreads on both sides); chunks walked and compared block by block with the input (4,812,800 states, 211,968 biome cells, light, block entities), item stacks walked. The world keeps 1.18's height, Y -64 to 319 (the 1.17.1 client accepts it); chunks as `update_light` then `map_chunk` with a bit mask, a biome array and whole block entity compounds; the codec's biomes with `depth` and `scale`; `tile_entity_data` actions; the renamed block tag; items, particles and sounds (down only) | written where the client sends something that changes: `settings` (server listing flag), item IDs in `set_creative_slot` and `window_click`; the rest not written |
| s757_758 | 1.18 to 1.18.2 | verified end to end: mineflayer 1.18.1 passed all 18 `refract-e2e` stages against Calcite 26.4.1 through the whole chain. Schema-checked: a vanilla 1.18.2 capture translates with 35,277 of 35,280 play packets valid in 1.18.1 (the other 3 are block-destination `sculk_vibration_signal`s the harness schema misreads on both sides), and a vanilla 1.21.8 capture down the whole chain gives 37,163 of 37,163; chunks, block entities and item stacks walked. Effect IDs as bytes, `infiniburn` without `#`, tags of 1.18.1's five registries (down only) | not written (the client sends nothing that changes) |
| s758_759 | 1.18.2 to 1.19 | verified end to end: mineflayer 1.18.2 passed all 18 `refract-e2e` stages against Calcite 26.4.1 through the whole chain. Schema-checked: a vanilla 1.19 capture gives 39,414 of 39,414 play packets valid in 1.18.2, a vanilla 1.21.8 capture down the whole chain 37,163 of 37,163; chunks, block entities and item stacks walked. 1.19's codec, chat as 1.18.2 `chat` (unsigned, as D11), mob spawns, paintings, metadata, particles, sounds, effects, trades, tags (down only) | written where the client sends something that changes: chat as unsigned `chat_message` or `chat_command`, block sequences, beacon effects, item IDs, login start; the rest not written |
| s759_760 | 1.19 to 1.19.2 | verified end to end in the chains of the clients at and below this step (End-to-end matrix): the whole session against Calcite 26.4.1. Schema-checked: a vanilla 1.19.2 capture translates with 49,045 of 49,051 play packets valid in 1.19 (the 6 are metadata serializers minecraft-data 1.19 lacks; the vanilla 1.19 capture fails the same way), and a 1.19.3 capture through `s760_761` and this step with 44,966 of 44,968; a mineflayer 1.19 client through the proxy on vanilla 1.19.2, and on vanilla 1.19.3 through both steps (proxy patched to log into those backends), passed the bot session with console chat, not yet Calcite (`s761_762` and `s765_766` are stubs). Chat crosses unsigned, 1.19's chat types in the codec | not written (only chat converted from the client) |
| s760_761 | 1.19.2 to 1.19.3 | verified end to end in the chains of the clients at and below this step (End-to-end matrix): the whole session against Calcite 26.4.1. Schema-checked: a vanilla 1.19.3 capture translates with 44,968 of 44,968 play packets valid in 1.19.2 (and its login), chunks read by the dimension's section count (1.19.3 pads them), every registry ID walked; a mineflayer 1.19.2 client through the proxy on vanilla 1.19.3 (proxy patched to log into a 1.19.3 backend) passed the bot session with console chat, not yet Calcite (`s761_762` and `s765_766` are stubs). Chat crosses unsigned, `enforcesSecureChat` false | not written (only chat, `set_creative_slot` and `window_click` converted from the client) |
| s761_762 | 1.19.3 to 1.19.4 | verified end to end in the chains of the clients at and below this step (End-to-end matrix): the whole session against Calcite 26.4.1. Schema-checked: a vanilla 1.19.4 capture (with `update_1_20`) translates with 44,946 of 44,946 packets valid in 1.19.3, and a 1.20.1 capture through `s762_763` and this step with 54,455 of 54,455; chunks by section count, every registry ID walked; a mineflayer 1.19.3 client through the proxy on vanilla 1.20.2 (with `s763_764` and `s762_763`) passed the bot session, not yet Calcite (`s765_766` is a stub). Damage events as hurt statuses, biome codec in 1.19.3's form, displays as armour stands, `interaction` not spawned, the template smithing table closed | not written (only `set_creative_slot` and `window_click` converted from the client) |
| s762_763 | 1.19.4 to 1.20 | verified end to end in the chains of the clients at and below this step (End-to-end matrix): the whole session against Calcite 26.4.1. Schema-checked: a vanilla 1.20.1 capture translates with 55,482 of 55,482 packets valid in 1.19.4, chunks read by the dimension's section count (1.20.1 pads them); a mineflayer 1.19.4 client through the proxy on vanilla 1.20.2 (with `s763_764`) passed the bot session, not yet Calcite (`s765_766` is a stub). Signs and pots in the old form, `update_1_20` flag added | not written (only `update_sign`, `set_creative_slot` and `window_click` converted from the client) |
| s763_764 | 1.20.1 to 1.20.2 | verified end to end in the chains of 1.20.1 and older clients (End-to-end matrix): the whole session against Calcite 26.4.1. Before that, against vanilla servers: a mineflayer 1.20.1 client through the proxy on vanilla 1.20.2, and on vanilla 1.20.4 through `s764_765` too, passed the bot session without the stages that need Calcite's console. Configuration folded into play. Schema-checked: a 1.20.2 capture translates with 34,013 of 34,013 play packets valid in 1.20.1, and a 1.20.4 capture through both steps with 25,977 of 25,977 (down only) | not written |
| s764_765 | 1.20.2 to 1.20.4 | verified end to end against vanilla 1.20.4 (a mineflayer 1.20.2 client through the proxy, the bot session without the console stages), and since then against Calcite 26.4.1 in the chains of 1.20.2 and older clients (End-to-end matrix); schema-checked: a 1.20.4 capture translates with its login, 6 configuration and 25,986 of 25,986 play packets valid in 1.20.2 (down only) | not written |
| s765_766 | 1.20.4 to 1.20.6 | verified end to end in the chains of 1.20.4, 1.20.2, 1.20.1 and 1.19.4 clients (End-to-end matrix): the whole session, on the first run. Schema-checked: a 1.20.6 capture translates with 36,597 of 36,597 play packets valid in 1.20.4 (36,046 of 36,598 before), and a 1.21.11 capture down the whole chain with 39,841 of 39,841. Item stacks from data components to 1.20.4's NBT; block entity NBT (banners, heads, stacks) in 1.20.4's form; every item ID, block state and block entity type below 1.20.4's counts; chunks walked block by block (down only) | not written (only `chat_command`, `set_creative_slot` and `window_click` converted from the client) |
| s766_767 | 1.20.6 to 1.21 | verified end to end in a 1.20.6 client's chain: the whole session. Schema-checked: a 1.21.1 capture translates with 38,272 of 38,293 play packets valid in 1.20.6 (38,203 before), and a 1.21.11 capture down the whole chain with 39,833 of 39,849; the others are potions, instruments, food, wolf variants and recipes that minecraft-data 1.20.5 misdescribes, as in a 1.20.6 capture. Every item ID, block state and block entity type below 1.20.6's counts; chunks walked block by block (down only) | not written |
| s767_768 | 1.21.1 to 1.21.3 | verified end to end in a 1.21.1 client's chain: the whole session, once `s769_770` converted text components (before that it failed at the sign there). Schema-checked: a 1.21.3 capture translates with 36,358 of 36,372 play packets valid in 1.21.1, and a 1.21.11 capture down the whole chain with 39,837 of 39,849 (the others are potions, instruments and food that minecraft-data 1.21.1 misdescribes). Chunks walked block by block (down only) | not written |
| s768_769 | 1.21.3 to 1.21.4 | verified end to end in the chains of 1.21.1 and 1.21.3 clients: the whole session, once `s769_770` converted text components (before that they failed at the sign there); schema-checked: a 1.21.4 capture translates with 40,081 of 40,085 play packets valid in 1.21.3 (the other 4 are explosions minecraft-data 1.21.3 misdescribes), every entity type and sound naming the same entry and every item the same or its fallback, chunks walked block by block, and registries equal to the 1.21.3 data pack's (down only) | not written |
| s769_770 | 1.21.4 to 1.21.5 | verified end to end in a 1.21.4 client's chain (End-to-end matrix); schema-checked: a 1.21.5 capture translates with 45,714 of 45,714 play packets valid in 1.21.4, every item, block state, entity type, attribute and sound naming the same entry or the mapping data's fallback, and configuration equal to a 1.21.4 server's apart from new tags; 1.21.8, 1.21.10 and 1.21.11 captures down the whole chain validate in 1.21.4 with every chunk walked whole (down only) | not written |
| s770_771 | 1.21.5 to 1.21.6 | verified end to end in the chains of 1.21.4 and 1.21.5 clients (End-to-end matrix); schema-checked: a 1.21.6 capture translates with 42,923 of 42,923 play packets valid in 1.21.5, every item, block state, entity type, attribute and sound naming the same entry or the mapping data's fallback, and configuration equal to a 1.21.5 server's apart from new tags (down only) | not written |
| s771_772 | 1.21.6 to 1.21.8 | verified end to end in the chains of 1.21.4 to 1.21.6 clients (End-to-end matrix); schema-checked: a 1.21.8 capture translates with 38,350 of 38,350 play packets valid in 1.21.6, every item and sound naming the same entry, and configuration equal to a 1.21.6 server's (down only) | not written |
| s772_773 | 1.21.8 to 1.21.10 | verified end to end in the chains of 1.21.4 to 1.21.8 clients (End-to-end matrix), but Calcite sends no code of conduct, so that path is not; schema-checked: a 1.21.10 capture translates with 35,228 of 35,228 play packets valid in 1.21.8 (25,320 before), every block state in its chunks naming the same block, and the code of conduct accepted for the client (down only) | not written |
| s773_774 | 1.21.10 to 1.21.11 | verified end to end in the chains of 1.21.4 to 1.21.10 clients (End-to-end matrix); schema-checked: a 1.21.11 capture translates with 39,863 of 39,863 play packets valid in 1.21.10, and its biomes and dimension types come out as the 1.21.10 server sends them | not written |
| s774_775 | 1.21.11 to 26.1 | verified end to end in the chains of 1.21.4 to 1.21.11 clients (End-to-end matrix); schema-checked (#24): a 26.1 capture translates with 42,880 of 42,880 play packets valid | not needed |
| s775_776 | 26.1 to 26.2 | verified end to end in the chains of 1.21.4 to 26.1 clients (End-to-end matrix); schema-checked: a 26.2 capture translates with 49,457 of 49,468 play packets valid (the other 11 fail minecraft-data 26.1 in vanilla 26.1 bytes too) | not needed |
| s776_777 | 26.2 to 26.3 | verified end to end in the chains of 1.21.4 to 26.1 clients (End-to-end matrix), after folding the client's move after a teleport accept into the accept; schema-checked: a 26.3 capture translates with all 47,722 play packets valid in 26.2 (down only) | not needed |
| s777_778 | 26.3 to 26.4 | verified end to end in the chains of 1.21.4 to 26.1 clients (End-to-end matrix); schema-checked: a 26.4 capture translates with 42,625 of 42,625 play packets valid | not written |
| s778_779 | 26.4 to 26.4.1 | verified end to end in the chains of 1.21.4 to 26.1 clients (End-to-end matrix); schema-checked (#26): play serverbound 336 of 336 valid; Calcite's own bot, patched to 778, joins Calcite 26.4.1 through the plugin | schema-checked (#26): play serverbound 341 of 341 valid |
