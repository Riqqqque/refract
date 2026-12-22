![Refract 0.2.0 for Calcite 26.4.1](https://raw.githubusercontent.com/TrygveDev/refract/v0.2.0/assets/brand/release.png)

Players on Minecraft Java 1.8 to 26.4.1 on one Calcite 26.4.1 server. Mojang's own game now gets in on all of them, and on many versions Minecraft's newer items and blocks look like themselves.

**If you run 0.1.0, please update.** It kept some versions out altogether, and players on 26.2 and older could not break most blocks in survival. 0.2.0 also makes the server sturdier.

### Install

1. Use **Calcite 26.4.1**, the nightly build of 22 December 2026 or a newer one. Type `version` in the console to see which you have, and `update` to get the newest. The processor needs AVX2 (most from Intel since 2013 and from AMD since 2015): **on an older one, where you run Calcite's Legacy build, leave Refract out**, because the server crashes as it starts.
2. Stop the server and put **refract.calcite** from below in `plugins/`. Keep only one copy.
3. Start the server. The log says `Loaded plugin refract 0.2.0`.

One file for Linux x64 and Windows x64. No proxy, no extra port, nothing to set, and your players install nothing. [The guide](https://github.com/TrygveDev/refract/blob/v0.2.0/plugin/README.md) has the rest.

### Update from 0.1.0

Update Calcite first, then replace the file in the same way. Your world and your settings stay as they are.

- **Is Calcite too old?** Then the log has a line that begins with `Plugin refract didn't load`, and only players on 26.4 and 26.4.1 can join. Update Calcite and start again. You don't have to grant anything, even if an older Calcite asks for it.
- Refract now writes its settings to `plugins/refract/config.toml`. You don't have to change any of them.
- On the first start the server fetches 2 MB of Minecraft's textures from Mojang. Players on older versions are then asked once whether they want a small resource pack. Who says no plays on without it. `newer_textures = false` turns it off.
- With `require-trusted-plugins=true`, look at [what Refract asks for now](https://github.com/TrygveDev/refract/blob/v0.2.0/plugin/README.md#servers-with-strict-trust): `net_http`, `files` and `persistence` are new.

### New

- **Newer items as themselves**: every newer item on 1.14 and newer, and most that aren't blocks on 1.9 to 1.13.2. The server makes the resource pack and hands it out by itself.
- **Newer blocks as themselves**: [up to 242 of them](https://github.com/TrygveDev/refract/blob/v0.2.0/docs/BLOCK_LOOKS.md), on 1.14 to 26.3.
- **On 1.8** each player can turn a few of the newer textures on from a message in the chat. It is off until they do, because of a bug in that game.
- **Real names**: whatever is shown as something else is called what it is. Leaf litter is a dead bush on 1.8, and it is called Leaf Litter.
- **Everything can be ridden and steered** on older versions: horses, camels, boats, striders, happy ghasts and nautiluses.
- **Things that were missing for older players**: floating texts, item and block displays, clickable areas and cushions.
- **Windows and recipes**: the recipe book from 1.12 on, and the smithing table, stonecutter, loom, lectern and crafter on versions that never had them.
- **Messages in words**: deaths, advancements and the answers to commands no longer show raw keys.
- **Velocity**: if you have that proxy in front, players on 1.13 and newer can join through it. Nobody needs one.
- **Two settings worth knowing**: [`true_heights`](https://github.com/TrygveDev/refract/blob/v0.2.0/plugin/README.md#true-heights) shows 1.16.5 and older the world at its real heights, and [`debug`](https://github.com/TrygveDev/refract/blob/v0.2.0/plugin/README.md#debug-mode) writes down what happened when something looks wrong.

### Fixed

- **1.16.2 to 1.18.1, 1.19 to 1.20.4, 1.21.2 and 1.21.3**: Mojang's own game could not join. It can now.
- **1.8 to 26.2**: blocks came back after they were dug in survival, and dropping one item dropped the whole stack.
- **1.8**: blows did a fifth of their damage, ladders could not be climbed, and boats lay crosswise.
- **1.16.5 and older**: a stack could stay on the cursor after quick clicks.
- **Thrown out of the game**: by a brown mooshroom, a croaking frog, a sitting camel or a breeze in sight, by some death messages, by a chest of full shulker boxes, by a map to a newer place, for knowing nearly every recipe, or for being an operator.
- **Slow servers** could throw a player out at the login, because Refract took too long over one step of it.
- **Holes in the world** on 26.2 and older, where very many kinds of blocks were close together.
- **Sounds**: many were the click of a button, another sound or nothing on older versions. Whoever's game has a sound now hears that one.
- **Explorer maps**: a map to a newer place showed no goal on older versions. The place is marked with a cross now.
- **Wind charges** burned like fireballs up to 1.20.2. From 1.10 on they are white and without fire now; 1.8 to 1.9.4 still show a burning one.
- **Colors** of names, teams, item lore, wolves, arrows, shields and boats on many older versions.

[Every change since 0.1.0](https://github.com/TrygveDev/refract/compare/v0.1.0...v0.2.0)

### What doesn't work yet

- After a `restart` players on older versions have to join again.
- 1.16.5 and older see 256 of the world's 384 blocks of height.
- Many newer blocks, and all newer mobs, are still shown as the closest old one.
- On a server with a resource pack of its own, players on 1.20.2 and older get yours alone.
- With Velocity, 1.8 to 1.12.2 can't join, and the textures need one setting.
- On a slow connection a stack can jump back for a moment while a player on 1.16.5 or older clicks quickly. From 1.21.5 on this happens with items shown as another one.
- On a very busy machine Calcite can stop a call of Refract's that takes too long, and one player then loses the connection. We saw it once in an evening with ten players, on 1.21.1. They can join again.
- On 1.19 to 1.19.3 a click goes through Leaf Litter to the ground below. Dig that, and the leaves go with it.
- On a slow server the first start may log a line or two about a time budget while the packs are made. It tries again by itself, up to three times. If the log then says `No newer textures`, start the server once more.

[The whole list](https://github.com/TrygveDev/refract/blob/v0.2.0/plugin/README.md#what-doesnt-work-yet) · [What each version was tested with](https://github.com/TrygveDev/refract/blob/main/docs/COMPATIBILITY.md) · [Report a problem](https://github.com/TrygveDev/refract/issues)

### What we tested

This very file, on Calcite's public nightly of 22 December 2026:

- **Mojang's own game on all 52 versions**: a whole visit on a server with nothing set up. It took the textures, dug and placed newer blocks, opened a chest, crafted, hit a mob, died, went to the Nether and back, left and joined again. Everything went well but the Leaf Litter on 1.19 to 1.19.3, as said above.
- **Bots on all 52 versions, on Linux and on Windows**: a whole session each.
- **Online login on 1.8 to 26.3**, at a login service of our own and not Mojang's.
- **Dropped into an empty server on Linux and on Windows**, restarted, and put in the place of 0.1.0.

Not checked: several real players who join in the same second, many players at once, real accounts on more than four versions, and the textures behind Velocity. In one earlier test Mojang's 1.16.5 stood still for 30 seconds, and we don't know why. It didn't happen again.

SHA-256 of `refract.calcite`  
`92b2879bc3bbe94cab8012976031eb20923fa44545360f5bc525a1e9a764d619`
