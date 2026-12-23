# texts

What each version of the game can read, asked of the games themselves: every packet a server can send, and every text.

From 1.20.5 on a client that meets a number or a name it doesn't know refuses the whole packet and closes the connection. In a text
that is so from 1.20.3 on, where texts are NBT. These programs run inside a version's own jar and tell of each packet or text
whether the game reads it. They start no game.

| File | What it is |
|---|---|
| `games.mjs` | Runs a program of `java/` in a version's jar: the versions, their class paths, and the questions and answers. |
| `java/Game.java` | The game's classes under the names Mojang gives them, in every version from 1.14.4 on. |
| `java/Unnamed.java` | What it takes to read a packet in the versions before, 1.8 to 1.14.3, for which there are no names: found by what is in the classes. |
| `java/ReadPackets.java` | Reads packets, one a line: `ok`, or the game's own complaint. |
| `java/ReadTexts.java` | The same for texts. |
| `session.mjs` | Records what Calcite sends as a player joins, with our own data packs if asked for, so that the packets after it are read with the registries they need. |
| `ask.mjs` | Sends the texts of `tests/harness/lib/text-cases.js` to every version from 1.20.4 on, and writes `refused.json`. |
| `refused.json` | For each text that some version refuses, the protocols that do. |

The check of every packet is `tests/harness/bin/every-value.js`, see
[TESTING](../../docs/dev/TESTING.md#what-the-games-themselves-read). It runs every night.

`tests/harness/lib/strict-text.js` is `ReadTexts.java` in JavaScript, which the bots use on every packet, and
`tests/harness/test/strict-text.test.js` holds it to `refused.json`.

## Asking about texts again

```
node tools/texts/ask.mjs <jars> <libraries>
```

`<jars>` has `<version>.jar`, its `<version>.json` from Mojang's version manifest and, from 1.14.4 to 1.21.11, its `<version>.txt` of
mappings. `<libraries>` has the libraries' jars side by side. `every-value.js --games <folder>` fetches them into `<folder>/jars` and
`<folder>/libraries`. They are Mojang's: they don't go in this repository, a cache or an artifact. It takes a minute, and with `SAY=1`
it prints each complaint.

To ask a game about the texts that really reach it:

```
node tests/harness/bin/texts.js build/xlate --dump dumped
node tools/texts/ask.mjs <jars> <libraries> 767 dumped/767.txt
```

For a new version, add it to `VERSIONS` in `games.mjs`, what it added to `text-cases.js`, and its rules to `strict-text.js`.
