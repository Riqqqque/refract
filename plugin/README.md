# Refract on your server

Refract lets players on Minecraft Java 1.8 to 26.3 join your Calcite 26.4.1 server, next to those on 26.4 and 26.4.1.

## Install

1. Use **Calcite 26.4.1**, the nightly build of 23 December 2026 or a newer one. An older Calcite doesn't load Refract. **On a processor without AVX2**, where you run
   Calcite's Legacy build (most from Intel before 2013 and from AMD before 2015), leave Refract 0.2.0 out: the server crashes as it starts. The version after 0.2.0 runs there.
2. Stop the server and put [**refract.calcite**](https://github.com/TrygveDev/refract/releases/latest/download/refract.calcite) in `plugins/`. Keep only one copy.
3. Start the server. The log says `Loaded plugin refract 0.2.0`.

That's it. Players join on the address they always use, with the game as Mojang made it. There is no proxy, port or folder to set up, and your
login and whitelist work as before. The file is for Linux x64 and Windows x64.

**Is your server in online mode?** Then players on 1.19.2 and older can't chat until you [change one setting](#chat-on-a-server-in-online-mode).

To update, stop the server and replace the file. Your world and settings stay as they are. From 0.1.0, update Calcite first.

**Only players on 26.4 and 26.4.1 can join?** Then Refract didn't load, and the log has a line that begins with `Plugin refract didn't load`. Most often Calcite is
too old: `version` in the console shows which build you have, and `update` gets the newest. An older one may say `missing_capability` there and ask you to grant
something. There is no need to: with the newer Calcite it works by itself, unless you have [strict trust](#servers-with-strict-trust) on. If the line ends
with `.part: not found` on Windows, the path of your server's folder is too long: move it to one of fewer than 115 characters.

## What your players see

Everyone plays in the same world. What a game doesn't know is shown as the closest thing it has, under its real name.
With [a small resource pack](#newer-textures) from your server, much of it is shown as itself.

How much of 26.4.1 they see or hear as itself, once they said yes to the pack:

<!-- The table of versions is made by tests/harness/bin/compatibility.js. Do not edit it by hand. -->

| Version | Joins and plays | Blocks | Items | Mobs | Sounds | Use | What works differently |
|---|:---:|---:|---:|---:|---:|---:|---|
| 26.4 to 26.4.1 | ✅ | 🟩 100 % | 🟩 100 % | 🟩 100 % | 🟩 100 % | 🟩 100 % | Nothing |
| 26.1 to 26.3 | ✅ | 🟩 99 % | 🟩 100 % | 🟩 96 % | 🟩 98 % | 🟩 99 % | After a restart of the server players have to join again themselves; with Refract 0.2.0 a brewing stand throws the player out as it opens (1.21.3 to 26.2) |
| 1.21.9 to 1.21.11 | ✅ | 🟩 99 % | 🟩 100 % | 🟩 93 % | 🟩 97 % | 🟩 98 % | The same, and with Refract 0.2.0 half of the cows, pigs, chickens and cats and most of the young never make a sound but a thump when they are hurt; the game doesn't show a spear being charged (up to 1.21.10) |
| 1.21.2 to 1.21.8 | ✅ | 🟩 98 % | 🟩 100 % | 🟩 92 % | 🟩 95 % | 🟩 97 % | The same |
| 1.19.4 to 1.21.1 | ✅ | 🟩 97 % | 🟩 100 % | 🟨 86 % | 🟩 93 % | 🟩 97 % | The same |
| 1.19 to 1.19.3 | ✅ | 🟩 94 % | 🟩 100 % | 🟨 80 % | 🟩 93 % | 🟩 95 % | The same, and the smithing table opens as a hopper; with Refract 0.2.0 a click goes through leaf litter, torchflower crops and resin clumps (1.19 to 1.19.3); with Refract 0.2.0 holograms of three lines and more lose lines, and figures a plugin shows near them vanish or turn up elsewhere; on a server in online mode nobody sees their chat until the owner sets `enforce-secure-profile=false` (up to 1.19.2) |
| 1.17 to 1.18.2 | ✅ | 🟩 94 % | 🟩 100 % | 🟧 73 % | 🟨 89 % | 🟩 95 % | The same |
| 1.14 to 1.16.5 | ✅ | 🟨 88 % | 🟩 100 % | 🟧 66 % | 🟨 82 % | 🟨 89 % | The same, and players see 256 of the world's 384 blocks of height; one click is enough to break candles, amethyst and other small blocks, which are gone when the server is through; with Refract 0.2.0 TNT, creepers and all other explosions make no sound (up to 1.14.4) |
| 1.13 to 1.13.2 | ✅ | 🟧 64 % | 🟩 99 % | 🟧 62 % | 🟨 79 % | 🟨 86 % | The same, and lanterns are among those small blocks; lecterns, looms, stonecutters, grindstones and cartography tables open as other windows |
| 1.9 to 1.12.2 | ✅ | 🟥 33 % | 🟩 98 % | 🟧 50 % | 🟧 72 % | 🟨 82 % | The same, and with Refract 0.2.0 a chest with a name, or a title, boss bar or chat line without a colour or style, throws the player out (1.9 to 1.11.2) |
| 1.8 to 1.8.9 | ✅ | 🟥 27 % | 🟥 32 % | 🟥 43 % | not counted | 🟨 80 % | The same, and with Refract 0.2.0 blocks the player puts down and what they pick up make no sound; the pack is off until the player turns it on; there is no off hand and no attack cooldown to see; a mount shows one rider, and elytra can't be steered |

🟩 90 % or more · 🟨 75 % or more · 🟧 50 % or more · 🟥 less, rounded down. A row has the number of its lowest version. **Use** is how many of all blocks, items and windows work just like on 26.4.1.

<!-- End of the table of versions. -->

**Red means that much looks different, not that it doesn't work.** From 1.9 to 1.13.2 the pack shows [nearly every newer item](../docs/ITEMS.md#with-the-pack-on-19-to-1132), but
a block or food is an older one while the player holds it. Up to 1.12.2 it shows some fifty newer blocks. Players who say no to it get the closest old one everywhere, and the same mobs.

What becomes what: [items](../docs/ITEMS.md), [blocks](../docs/BLOCK_LOOKS.md), [mobs](../docs/ENTITIES.md), [sounds](../docs/SOUNDS.md), [windows](../docs/WINDOWS.md), and [how each block acts](../docs/BLOCKS.md).
Every single version, how each number is counted, and what was played in Mojang's own game: [compatibility](../docs/COMPATIBILITY.md). It is about the newest code, and 0.2.0 is a little behind.

## What doesn't work yet

- **After a `restart` players on older versions have to join again.** Everyone on 26.4 and 26.4.1 stays on. Refract is ready to keep the others on too, and
  waits for [Calcite](https://github.com/ellipog/calcite/pull/1603) to hand them on. On Windows Calcite can't restart by itself: it stops, and
  whatever runs your server has to start it again.
- **1.16.5 and older see 256 blocks of height**, from the bottom of the world up, or [from y 0](#true-heights).
- **1.8** shows one rider on a mount, and can't steer with elytra.
- **On a server in online mode, players on 1.19.2 and older can't chat** until you [change one setting](#chat-on-a-server-in-online-mode).
- **On a busy server a player on 1.8 to 1.8.9 who joins may see no world for half a minute or longer**, with 0.2.0. The version after it has that mended. Until then
  `newer_textures_1_8_message = false` [among the settings](#settings) helps, but then nobody on 1.8 is told of the newer textures or can turn them on.
- **Small blocks shown as something you can walk through**, such as a lantern shown as a torch up to 1.13.2, or a candle up to 1.16.5: one click
  is enough to break it, and it is gone when the server is through. A slow one is in sight again until then, with 0.2.0 only after two to four seconds. With 0.2.0
  players who walk into one are put back too. The version after 0.2.0 lets them through.
- **On a slow connection** a filled bundle can jump back for a moment when a player on 1.17 to 26.3 puts something in it or takes something out. With 0.2.0 it does so when it
  is only moved too, and so do other items: any stack on 1.16.5 and older, when the player clicks quickly, and items shown as another one on 1.21.5 to 26.3. The version after
  0.2.0 has all of that mended.
- **Not tried yet**: many players at once, and real accounts on more than four versions. Online login on the others was tested with
  a login service of our own.

[The whole list](../docs/dev/ROADMAP.md#remaining-work) says how sure each entry is. Found something else?
[Tell us](https://github.com/TrygveDev/refract/issues), with the player's version and [the log](#debug-mode).

## Chat on a server in online mode

With `online-mode=true` a server takes only signed chat, unless you say otherwise. Minecraft's own server does the same. Games up to 1.19.2 can't sign it the way
26.4 asks, and Refract can't sign for them. Those players get in and play, but nobody sees what they write, and commands such as `/msg` and `/me` are
refused. With Refract 0.2.0 they are told to reconnect, which doesn't help. Newer builds tell them what is wrong, and say it once in the server's log.

To let them chat, set this in `server.properties` and restart:

```properties
enforce-secure-profile=false
```

What that changes:

- **Everyone's account is still checked with Mojang when they join.** That is `online-mode`, which stays as it is.
- **What players on 1.19.2 and older write is unsigned**, so nobody can report it to Mojang. The log marks it `[Not Secure]`.
- **Players on 1.19.3 and newer still sign theirs.** The server only stops asking for it, so a modified game can leave the signature out.
- Newer games say that chat messages can't be verified when they join.

## Newer textures

The pack shows newer blocks and items with Minecraft's own textures. They are not in Refract. On its first start your server
fetches them from Mojang (2 MB), makes the packs and keeps them in `plugins/refract/files/textures`. That takes a few seconds.
Who joins before it is done waits up to ten seconds for theirs. If it takes longer, they are let in with the old blocks and items, and the game asks about the pack as soon as it is there. After a yes the blocks and items around them change. If it fails, the log says why in one line and the next start tries again.

Players get the pack from your server, on the address and port they play on.

- The game asks them once. Who says no, or whose download fails, plays on and is never kicked for it. From 1.17 to 1.20.2 the game asks
  a player whose download failed whether to go on: *Proceed* is the right answer.
- What the server sends waits for the answer, 30 seconds at most.
- The game remembers a no for your server, for every later pack too. The player changes it by editing the server in their list.
- From 1.14 on, some newer blocks, such as stairs, slabs and fences, are drawn with something Refract lays over them: displays, or on 1.14 to
  1.19.3 armor stands nobody sees. Only the nearest get one. If players with weak computers find a town of such blocks slow, lower
  `newer_textures_displays` in [the settings](#settings), or set it to 0.
- On 1.16.5 and older the pack also takes the clouds away. These games draw them [right above the sea](#true-heights), as white boxes on every beach.

To turn the pack off, set `newer_textures = false` in [the settings](#settings). How it works, and what can't be shown and why, is in
[Newer textures on older clients](../docs/dev/LEGACY_TEXTURES.md).

### Newer sounds

On 1.9 to 26.3 the pack has newer sounds too, with Minecraft's own recordings: deepslate, copper and tuff no longer sound like stone, and a warden or a sniffer sounds like
one. When the first player of a version comes, the server fetches from Mojang what that version lacks and makes a pack with it, in a few seconds. **Players hear them from the next
time they join**: nobody is asked about a pack twice in one visit, or waits for this one.

A player downloads the sounds once, together with the textures (up to 1.5 MB), and the game keeps them:

| Version | Sounds |
|---|---:|
| 1.9 to 1.18.2 | 5 MB |
| 1.19 to 1.20.2 | 4 to 5 MB |
| 1.20.3 to 1.21.4 | 3 to 4 MB |
| 1.21.5 to 26.1.2 | 1 to 3 MB |
| 26.2 and 26.3 | up to 0.5 MB |

The server hands them out itself, and fetches as much from Mojang once for each version that comes by. They stay in `plugins/refract/files/textures/sounds`, a file of
0.3 to 6.5 MB for each version that has been there, some 130 MB if it was every one. While it runs, Calcite keeps a copy of each beside them. An update of Refract that changes them makes them again.

- **Your own steps, and the blocks you dig, break and place yourself,** still sound like the block an older game shows. A game plays these by itself. When somebody else walks, builds or breaks a block, you hear the real sound.
- **[1.8](#newer-textures-on-18) gets none**: it calls its sounds something else altogether.
- **On a server with [a pack of its own](#a-resource-pack-of-your-own)** players on 1.20.2 and older don't get them yet.
- `newer_sounds = false` in [the settings](#settings) turns them off, for a server that pays for what it sends. The textures stay.

Which sounds each version has, from its own game and from the pack: [every sound](../docs/SOUNDS.md).

### Newer textures on 1.8

Here **each player turns them on**, because of a bug in Minecraft 1.8.7 to 1.8.9 that Mojang fixed in 1.9. The game crashes when a player says yes to any
server's resource pack and has no folder named `server-resource-packs` in the game folder (`.minecraft`). Making that folder once, empty, prevents it.

The server can't tell who has the folder. So when a player on 1.8 joins, the chat says in two lines what the pack does and what can go wrong, with three things to click:

- **Make the folder** shows how to find the place and what to name the folder. The last line turns the pack on.
- **Download it myself** gives them the file and shows where the game keeps such packs. That way needs no folder.
- **No thanks** ends it.

Who has answered doesn't get the message again, and who said yes is offered the pack at each join. If a game closes before it has the pack, its player gets
the message the next time and not the pack. `/refract textures` brings the message back. After a yes, items and blocks change at once.
What they get for it is [56 newer blocks](../docs/BLOCK_LOOKS.md#18-to-189), such as leaf litter, moss, deepslate and
copper ore, and six of them as items too.

`newer_textures_1_8_message = false` turns the message off, and then nobody on 1.8 gets the pack. `newer_textures_1_8 = true` offers it to all of
them as they join, without the message: only for a server where everyone on 1.8 has the folder.

## A resource pack of your own

Keep it as it is, with `resource-pack` in `calcite.properties`. It always wins.

- **1.20.3 to 26.3** get yours and Refract's, and are asked once. A newer item or block keeps its stand-in where your pack changes a file it needs. To
  know that, Refract reads the list of files in your pack from its address, once while the server runs.
- **1.20.2 and older** hold one server pack, so your server makes one file out of yours and Refract's and offers that. Your players are asked once, about your pack, and
  your files are in it as they are. A newer item or block keeps its stand-in where your pack changes a file it needs. The first player of each version still gets yours alone,
  because that is when the file is made: it takes a few seconds, stays in `plugins/refract/files/textures/joined`, and is there from the start after a restart.
  - Only for a pack of up to 25 MB. Your server hands the file out itself, on the port you play on, once to each player. `newer_textures_joined_mb` changes the limit, up to 50, and 0 turns this off.
    A server you made with an older Refract keeps the 10 it has in `plugins/refract/config.toml` until you change it.
  - Only up to 1 MB if the web server your pack is on can't hand out parts of a file. Most can. The log says so if yours can't.
  - If anything goes wrong, those players get your pack alone, from its own address, and the log says why. The same goes for a larger pack.
- **A pack from another plugin** is treated like yours, but 1.20.3 to 26.3 get stand-ins for everything then.

## A Velocity proxy

You don't need one. If you have [Velocity](https://papermc.io/software/velocity) in front, players on **1.13 and newer** come through it like those on 26.4.1, can change server and come
back, and keep their pack. **1.8 to 1.12.2 can't**: Velocity's signed forwarding refuses them. Put `refract.calcite` in `plugins/` on every Calcite server they should reach, and nothing on Velocity.

1. In Velocity's `velocity.toml`: `player-info-forwarding-mode = "modern"`.
2. In each server's `calcite.properties`, with the text of Velocity's `forwarding.secret`, and an address where players reach that server itself:

   ```properties
   velocity-forwarding=true
   velocity-secret=<the text of forwarding.secret>
   plugin-resource-pack-url=http://203.0.113.5:25566/
   ```

3. In each server's `server.properties`: `online-mode=false`. Velocity checks the accounts now. With `true` the server still asks for signed chat, and nobody hears players on
   [1.19.2 and older](#chat-on-a-server-in-online-mode).

`plugin-resource-pack-url` is for the [newer textures](#newer-textures), which Velocity can't hand out. The server gives them out on the port it listens on, so that port has to be open to players.
Nobody gets past the proxy that way: whoever tries to join there is turned away. Without the setting the log says what to set, and players see the old blocks and items.

## Bedrock players

Refract is for Java games. If you want Bedrock players too, there are plugins for that, such as [Bedrock Bridge](https://calcitemc.com/store/plugins/bedrock) with
[Bedrock Identity](https://calcitemc.com/store/plugins/bedrock_identity). **They are somebody else's** and Refract doesn't need them: how to set them up, what they can do and whom to ask is on
their own pages. They take more than a file in `plugins/`, among other things Java 21 on the server and a port of their own.

Refract can run beside them. Bedrock players come in as if on 26.4.1, so Refract changes nothing for them and doesn't ask them about its [textures](#newer-textures). They and your Java players,
from 1.8 up, are then in one world. A real Bedrock game together with real older Java games hasn't been tried yet.

Know this before you set them up:

- **They change who gets in.** Java players are checked with Mojang as before. With Bedrock Identity, Bedrock players need no Java account: the plugin says who they are, from their Xbox account,
  and your server believes it. Keep `online-mode=true`, and your whitelist if you have one. How a Bedrock player gets on it is on the plugin's page.
- **They ask for [strict trust](#servers-with-strict-trust).** With `require-trusted-plugins=true` Calcite loads Refract only if `trusted-plugins` in `calcite.properties` names it. With only the
  bridge's two there, your server starts without it, and older games can't join. Name all three, and keep what else you have there:

  ```properties
  trusted-plugins=bedrock,bedrock_identity,refract
  ```

  A plugin named there can do anything your server can, so name only those you trust.
- **Players on 1.19.2 and older can't be heard by anyone**, Bedrock players included, until you [change one setting](#chat-on-a-server-in-online-mode). Read there what that changes for everybody.
  They hear the others either way. Bedrock Bridge without Bedrock Identity doesn't start with that setting changed.
- **Not behind [Velocity](#a-velocity-proxy).** The bridge needs `velocity-forwarding=false`. On a server set up for Velocity, which has `online-mode=false`, that lets anybody in under any name.

## A slow server

- **The first start** makes the packs beside everything else. On a slow machine that takes longer, and nothing waits for it. The log may have a line
  or two there that say `Plugin refract ran over its time budget`: Refract then takes that step again, in smaller ones, and goes on.
- **If your server can't reach Mojang**, set `newer_textures_source` to another address for Minecraft's client file, or leave it: players see
  the old blocks and items.
- **If a player on an older version is thrown out** and the log says `Plugin refract ran over its time budget in net: ran past its 20 ms budget`,
  one packet took Refract longer than Calcite lets a plugin work. That is a fault in Refract, so please [report it](https://github.com/TrygveDev/refract/issues)
  with the player's version, what they were doing and the line from the log. Until it is fixed you can give Refract more time in `plugins/capabilities.toml`.
  Leave the other lines of the section as they are, and restart the server:

  ```toml
  [plugins.refract]
  frame-budget-ms = 60
  fault-limit = 0
  ```

  After five such faults in a minute Calcite switches Refract off for everybody until the next restart. `fault-limit = 0` prevents that:
  the one player still loses the connection, and nobody else does.

## Settings

There is nothing you have to set. On its first start Refract writes `plugins/refract/config.toml` with every setting at its default.
Edit it and **restart the server**. A key you leave out keeps its default, and so does a misspelled key or a value of the wrong type, with a warning at
startup. New settings are added to your file by themselves.

| Key | Default | What it does |
|---|---|---|
| `newer_textures` | `true` | Offers players on older versions a resource pack that shows [newer blocks and items](#newer-textures) as themselves. |
| `newer_sounds` | `true` | Gives them [the newer sounds](#newer-sounds) with that pack, up to 5 MB more for each player, once. Needs `newer_textures`. |
| `newer_textures_displays` | `1024` | How many displays at most each player on 1.19.4 to 26.3 gets over newer blocks near them, 0 to 1024. Players on 1.14 to 1.19.3 get half as many armor stands, which are slower to draw. With 0 these blocks look like the closest old ones. |
| `newer_textures_1_8` | `false` | Offers the pack to everyone on 1.8 as they join. **Read [the notice](#newer-textures-on-18) first:** without a certain folder, a player's game crashes when they say yes. |
| `newer_textures_1_8_message` | `true` | While `newer_textures_1_8` is `false`, tells players on 1.8 about the pack in the chat and lets [each of them turn it on](#newer-textures-on-18). |
| `newer_textures_joined_mb` | `25` | How large [your own resource pack](#a-resource-pack-of-your-own) may be, in MB, for players on 1.20.2 and older to get it and the newer textures in one file. 0 to 50, and 0 turns it off. |
| `newer_textures_source` | `""` | Another address for Minecraft's client file, if the server can't reach Mojang's. |
| `true_heights` | `false` | Which 256 blocks of the overworld players on 1.16.5 and older see: the lowest 256, shown 64 too high, or y 0 to 255 at the real heights. Not for flat worlds. See [True heights](#true-heights). |
| `debug` | `false` | [Debug mode](#debug-mode). |
| `trace` | `false` | Also logs the packets of each connection. Needs `debug = true`. |
| `trace_players` | `[]` | Trace only these players, such as `["Steve"]`. Empty traces everyone. |
| `trace_skip` | movement, chunks, keep-alives and other constant traffic | Packets the trace leaves out, by name. |
| `trace_lines_per_tick` | `40` | The most trace lines one connection logs in one server tick, 1 to 1000. |

## True heights

Minecraft 1.16.5 and older has 256 blocks of height, from y 0 to 255. The overworld on a 26.4.1 server
has 384, from y -64 to 319, so these players only see a part of it. `true_heights` picks the part.

| Players on 1.16.5 and older | `false`, the default | `true` |
|---|---|---|
| See the overworld | from y -64 to 191 | from y 0 to 255 |
| Read heights (F3, minimaps and other client mods) | 64 too high: the sea is at 127 | as on the server: the sea is at 63 |
| See the clouds | at server y 64, right above the sea, and none with [the pack](#newer-textures) | at y 128, as on an old server, and none with the pack |
| Dig and explore below y 0 | yes, down to the bedrock | no |
| See builds and mountains above y 191 | no | yes, up to y 255 |
| Work with `/tp`, command blocks and coordinates in chat or on signs | only after taking 64 off the height they read | yes, the heights agree |

The Nether and the End start at y 0 and are the same with both values. Players on 1.17 and newer see
the whole world and never notice this setting.

With `true`, players on 1.16.5 and older give up:

- **Everything below y 0.** They can't see it, dig there or walk into it. Most diamonds and
  the deep dark are out of reach for them.
- **The layer at y 0 itself.** They see it as bedrock, whatever is there, chests included. Without that
  floor they would fall into a world they can't see and hang there. What they do to the bedrock
  changes nothing on the server.
- **Freedom to walk over a cave that is open at y 0**, unless `allow-flight=true` is set in
  `server.properties`. They stand on bedrock where the server has air, so with `allow-flight=false`
  the server kicks them for flying after about four seconds. With `allow-flight=true` they can walk
  there. That setting is for the whole server and turns off its check for flying for everyone.

A player on these versions who is below y 0 anyway is stuck there until an operator teleports
them up, such as with `/tp <player> ~ 80 ~`. That can happen to someone who was below y 0 when you changed the
setting, or who is teleported there.

**Keep `false` for a flat world** and any other world whose ground is below y 0. The default flat
world lies at y -64 to -61, so those players would be stuck under the bedrock.

With `false`, Refract moves every position the game sends as a position. It doesn't change numbers
in text: a coordinate in chat, on a sign or in a command keeps the server's height. From 1.13, Tab
in a command such as `/tp` fills in the height the player reads, which is 64 too high.

## Debug mode

Use it when something looks wrong in a game, such as a block that won't break or an item that comes
back, and the log says nothing.

1. Set `debug = true` in `plugins/refract/config.toml`. To see the packets too, set `trace = true` and
   your name in `trace_players`.
2. Restart the server. It logs `[refract] Debug mode is on`.
3. Join, make the glitch happen, and leave. Leaving writes the summary.
4. Copy the lines with `[refract]` from the server log, `logs/latest.log`.

With `debug` on, the log gets a warning for each packet Refract failed to translate, as it happens, and
a summary of the connection when the player leaves. It has player names, and with `trace` also block
positions, items and entities, but no chat text, addresses or account details. An error message
can quote a value from the packet it is about.
[Reading the output](../docs/dev/DEBUG.md) explains each line and how to turn it into a bug report.

Turn it off again when you are done: the trace writes a lot. With `debug` off Refract logs the first
translation error of a connection and, if it lost any packets, one line of counts when the player
leaves. A connection without losses logs nothing.

## Servers with strict trust

With Calcite's default settings Refract is granted what it asks for:

| Capability | What for |
|---|---|
| `raw_packets` | Translating, login included. Without it Refract can't translate anything |
| `net_http` and `files` | [Newer textures](#newer-textures): fetching them from Mojang once, reading your own pack, and keeping what was made in `plugins/refract/files`. Denied, players see the old blocks and items and nothing else changes |
| `persistence` | Noticing when the fetching has come to a stop, to start it over, which is only kept until the server stops. And remembering what a player on 1.8 answered about the [textures](#newer-textures-on-18): one word, kept with the world |

If you use `require-trusted-plugins=true`, review the library and add `refract` to `trusted-plugins` in `calcite.properties`. A grant in
`plugins/capabilities.toml` alone can't authorize an untrusted native library there.

## For developers

[Building, checking and adding a setting](../docs/dev/BUILDING.md).
