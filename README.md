![Refract. Many versions. One server. A beam of light enters a prism and leaves as four bands: 1.8, 1.12.2, 1.16.5 and 1.21.4.](assets/brand/banner.svg)

# Refract

Players on **Minecraft Java 1.8 to 26.4.1** on one [Calcite](https://calcitemc.com) 26.4.1 server. Refract is a plugin in one file. Your players
install nothing and join on the address they always use.

## Install

1. Use **Calcite 26.4.1**, the nightly build of 23 December 2026 or a newer one, on a [processor with AVX2](plugin/README.md#install).
2. Stop the server and put [**refract.calcite**](https://github.com/TrygveDev/refract/releases/latest/download/refract.calcite) in `plugins/`.
3. Start the server.

That's it. No proxy, no extra port, nothing to set. **[The guide](plugin/README.md)** says what your players see, what doesn't work yet, and what to do with a resource pack of
your own, a Velocity proxy or a slow server.

The file is for Linux x64 and Windows x64. [What is new](https://github.com/TrygveDev/refract/releases/latest), and [how to tell if your Calcite is too old](plugin/README.md#install).

## What players see

Everyone plays in the same world. What a game doesn't know is shown as the closest thing it has, under its real name: leaf litter is a dead bush on 1.8.

With a small resource pack that your server makes and hands out by itself, players see many newer things as they are: **every newer item on 1.14 and newer**, nearly all on 1.9 to
1.13.2, and many [newer blocks](docs/BLOCK_LOOKS.md), though few before 1.13. The game asks each player once, and who says no plays on without. On 1.8
[each player turns it on themselves](plugin/README.md#newer-textures-on-18), because of a bug in that game.

[By version](plugin/README.md#what-your-players-see) · [Every item](docs/ITEMS.md) · [Every block with its own look](docs/BLOCK_LOOKS.md) · [How each block acts](docs/BLOCKS.md) · [Every mob](docs/ENTITIES.md) · [Every sound](docs/SOUNDS.md) · [Every window](docs/WINDOWS.md) · [What doesn't work yet](plugin/README.md#what-doesnt-work-yet)

## Compatibility

[![How much of Minecraft 26.4.1's blocks, items, mobs and sounds each version gets as itself, and how much works alike. The table below has the same numbers.](assets/compatibility.svg)](docs/COMPATIBILITY.md)

Every version from 1.8 to 26.4.1 joins and plays. How much of 26.4.1 a player on it sees or hears as itself, once they said yes to the texture pack:

<!-- The table of versions is made by tests/harness/bin/compatibility.js. Do not edit it by hand. -->

| Version | Joins and plays | Blocks | Items | Mobs | Sounds | Use | What works differently |
|---|:---:|---:|---:|---:|---:|---:|---|
| 26.4 to 26.4.1 | ✅ | 🟩 100 % | 🟩 100 % | 🟩 100 % | 🟩 100 % | 🟩 100 % | Nothing |
| 26.1 to 26.3 | ✅ | 🟩 99 % | 🟩 100 % | 🟩 96 % | 🟩 98 % | 🟩 99 % | After a restart of the server players have to join again themselves; with Refract 0.2.0 a brewing stand throws the player out as it opens (1.21.3 to 26.2) |
| 1.21.9 to 1.21.11 | ✅ | 🟩 99 % | 🟩 100 % | 🟩 93 % | 🟩 97 % | 🟩 98 % | The same, and the game doesn't show a spear being charged (up to 1.21.10) |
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

**Red means that much looks different, not that it doesn't work.** What an older game lacks is shown as the nearest thing it has. The numbers are counted from the
tables Refract works by, and are about the newest code: 0.2.0, the last release, is a little behind.

*Joins and plays* is tried on each of the 52 protocols, by bots and in Mojang's own game, without an account. With a real account it was 26.3, 26.2, 1.21.10 and 1.21.1.
On a server in online mode players on 1.19.2 and older can't chat until you [change one setting](plugin/README.md#what-doesnt-work-yet).
**[The table of every version](docs/COMPATIBILITY.md)** says what each number counts, what was played, and all that works differently.

## How it works

![A player on 1.8 says hi. The message goes through the prism to the 26.4.1 server and out to players on 1.12.2, 1.16.5 and 1.21.4.](assets/brand/refract.gif)

Refract runs inside Calcite. It has one small translator, called a step, between each protocol and the next. Packets from
a client pass the steps between its version and the server's. Packets to the client take them in
reverse. A packet that needs no change goes through untouched.

![A 1.8 client passes 51 steps to reach Calcite 26.4.1, a 1.12.2 client 41, a 1.16.5 client 25 and a 1.21.4 client 10.](assets/brand/how-it-works.svg)

Refract is an independent MIT implementation. It shares no code or mapping data with
ViaVersion, ViaBackwards or ViaRewind.

## Contributing

Read [ARCHITECTURE](docs/dev/ARCHITECTURE.md) and [AGENT_GUIDE](docs/dev/AGENT_GUIDE.md) first, then [how to build it](docs/dev/BUILDING.md). What is left to do is in the
[roadmap](docs/dev/ROADMAP.md).

## License

MIT. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

Refract is not an official Minecraft product. It is not approved by or associated with Mojang or
Microsoft, and contains no Mojang code or assets.
