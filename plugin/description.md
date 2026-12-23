## Play together across Minecraft versions

Players on Minecraft Java 1.8 to 26.3 join your Calcite 26.4.1 server, next to those on 26.4 and 26.4.1, in the same world. They use the game as Mojang made it and the address they always use. Calcite's login and access checks work as before.

## Install

1. Use Calcite 26.4.1, the nightly build of 23 December 2026 or a newer one. An older one doesn't load Refract, and then only players on 26.4 and 26.4.1 can join. Calcite's Legacy build, for processors without AVX2, is fine too.
2. Stop the server and put one copy of `refract.calcite` in `plugins/`.
3. Start the server. The log says `Loaded plugin refract`.

There is nothing to set, and no proxy or extra port. The file is for Linux x64 and Windows x64.

The plugin requests `raw_packets` to translate traffic, `net_http` and `files` to fetch Minecraft's newer textures from Mojang once and keep them, and `persistence` to notice if that has stopped. Calcite's default settings grant these by themselves. A server with strict trust settings needs an explicit approval for native code.

## What players see

What an older game doesn't know is shown as the closest thing it has, under its real name. Players on 1.16.5 and older see 256 of the world's 384 blocks of height. [What players on each version see, and what doesn't work yet](https://github.com/TrygveDev/refract/blob/main/plugin/README.md#what-your-players-see). Try your world before you open it to everyone.

## Newer textures on older clients

With a small resource pack, players on 1.14 and newer see every newer item as itself, and some to many of the newer blocks. On 1.9 to 1.13.2 it is nearly every newer item, but a block or food is an older one while the player holds it. From 1.9 on they hear many newer sounds as they are, too, from the second time they join. The server gets the textures from Mojang on its first start and hands the packs out itself, with nothing for you to set up. [More about it](https://github.com/TrygveDev/refract/blob/main/plugin/README.md#newer-textures).

**Players on 1.8 turn it on themselves**, because of a bug in Minecraft 1.8's own client (1.8.7 to 1.8.9, fixed by Mojang in 1.9). The game crashes when a player accepts any server's resource pack and has no folder named `server-resource-packs` in the game folder. A message in the chat explains how to make that folder and lets each player choose. You can turn the message off.

[Every version and how it was tested](https://github.com/TrygveDev/refract/blob/main/docs/COMPATIBILITY.md) · [Known limits](https://github.com/TrygveDev/refract/blob/main/docs/dev/CALCITE_LIMITS.md) · [Report a problem](https://github.com/TrygveDev/refract/issues)

Refract is an independent, open-source Calx plugin under the MIT license.
