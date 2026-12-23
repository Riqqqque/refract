# Compatibility boundaries

Refract is an in-process plugin for Calcite 26.4.1 (779). The release SDK and test host
are pinned to [326e10a2](https://github.com/ellipog/calcite/commit/326e10a2f9eb14104a5392b84776d567d4201525). The original login wait bug
was fixed in [Calcite #1296](https://github.com/ellipog/calcite/pull/1296).
[Calcite #1329](https://github.com/ellipog/calcite/pull/1329) adds the per-connection heap
used here and has merged. See [Building Refract](BUILDING.md) for the builds.

## What the host controls

- With [Calcite #1368](https://github.com/ellipog/calcite/pull/1368), the default policy
  grants the bundle in `plugins/` its requested `raw_packets` access unless denied.
  See [the guide](../../plugin/README.md#servers-with-strict-trust) for strict mode.
- A native instance is created lazily for each claimed connection. Its memory is bounded by
  the plugin heap limit per connection, and there are at most 256 of them (`MAX_CONNECTION_HEAPS`): whoever comes on
  another version than 26.4.1 after that is closed out, and the log says why. [How much memory one takes](TESTING.md#what-older-players-cost).
  The heap is released on close, failure or disable. This feature is native only.
- Calcite owns authentication and access checks. Refract translates legacy hello and success
  packets, starts compression at the older protocol's boundary and acknowledges login on
  behalf of clients predating configuration. With [Calcite #1350](https://github.com/ellipog/calcite/pull/1350),
  Calcite negotiates the older exchange for 1.8 through 26.3. Refract passes the challenge
  and response through. The host checks the session and supplies the accepted profile.
  On heap-only hosts, these clients receive a refusal in online mode.
- **Calcite moves some mounts for the player.** Since 1.9 the game of whoever steers a mount moves it and tells the
  server where it is. 1.8 never does, and a newer game doesn't when it shows the mount as something nobody steers: a
  strider up to 1.15.2, a happy ghast up to 1.21.5, a nautilus up to 1.21.10. For those Refract calls
  `connection_server_steers` ([Calcite #1447](https://github.com/ellipog/calcite/pull/1447), plugin API 1.12), and the
  server moves the mount by vanilla's own rules from the keys the player holds. The rider then sees each move a
  round trip later than their key.
- **Calcite leaves out the rest of a click that a block or a mob took.** An older client is shown another block in the place of one
  it doesn't know. Its game goes on after a click that the real one took, and uses the item in the hand as well. Only the server knows
  better, so Refract calls `connection_use_once` ([Calcite #1457](https://github.com/ellipog/calcite/pull/1457)) for every
  client it translates. What takes time, such as eating or drawing a bow, the client starts to show until the server stops it.
  From a boat it holds for 1.17 to 1.20.1 since [Calcite #1487](https://github.com/ellipog/calcite/pull/1487).
- **Calcite sends a client its chunks and items once more** when Refract calls `connection_resend` ([Calcite #1517](https://github.com/ellipog/calcite/pull/1517), plugin API 1.16), for one that got
  the newer textures while it was in the world ([LEGACY_TEXTURES](LEGACY_TEXTURES.md#how-it-works)). Two small things are left there: with a view distance over 32 the near chunks wait for all the
  far ones, and a torch placed in the tick its chunk goes again can come with the light from before.
- **Calcite compares a stack of an older client by its item and count.** A click says since 1.21.5 what the client has in each slot, with
  a checksum for each component, and Refract can't make the server's checksums for an older client's stack. It gives none and calls
  `connection_clicks_by_item` ([Calcite #1452](https://github.com/ellipog/calcite/pull/1452)). Without it Calcite sends an
  enchanted or named stack again after every click, and with latency it jumps back onto the cursor for a moment.
- **Behind a [Velocity proxy](TESTING.md#behind-velocity)**, clients from 1.13 on are let in on the same proof as
  26.4.1: Calcite asks the proxy who the player is and checks its signature with the shared secret. Refract
  passes the question and the answer through ([Calcite #1436](https://github.com/ellipog/calcite/pull/1436)).
  1.8 to 1.12.2 can't join there. They have no login packet to ask with, Velocity's signed forwarding refuses them
  itself, and its two older ways don't sign what they say about the player.
- **Older players have to join again after a `restart`, until Calcite hands them on.** Calcite's hot restart, on Linux and
  macOS, hands its players to a new process, but not those whose version a plugin translates: what the plugin knows of
  them stays in the old one. They are told to join again, and everyone else stays on
  ([Calcite #1453](https://github.com/ellipog/calcite/pull/1453)).
  [Calcite #1603](https://github.com/ellipog/calcite/pull/1603), open, hands them on too and starts their game over where
  they stand, for a plugin that says it can take them up again. Refract says so already
  ([through a restart](TESTING.md#through-a-restart)), and needs no new version for it. Refract and its texture packs come along
  ([how it's tested](TESTING.md#drag-and-drop-and-the-resource-packs)). Windows has no hot restart: the server tells
  everyone to join again and ends, unless `restart-transfer-address` names another server, and whatever runs it has
  to start it again.
- **What a plugin sends to a region arrives late on a busy server.** Calcite hands such messages over in a tick that has time left for plugins, and the rest wait for the next. With
  twenty players on one of GitHub's machines an answer took over 20 seconds. So nothing a player waits for may hang on one: what Refract remembers about a player
  (`ctx.recall`) keeps their world back for a second at most, and counts also when it comes later.
- **A list that grows anew each time takes more and more of a player's heap.** The runtime lets a block at the end of
  the heap grow where it lies, and doesn't look for a freed one of the new size. When something small lands behind it, it
  moves on, and what it leaves is never taken again. The lists of the nearest blocks with a display did this: three players
  in a town full of them went from 27 to 220 MiB in three minutes. [Calx #225](https://github.com/ellipog/calx/pull/225),
  open, mends it, and Refract needs a Calcite built with it. Until then keep a list that is filled again and
  again, or `reserve` what it takes at once. An ordinary evening of seven versions stays at 78 MiB.
- **On Windows Calcite can't load Refract in a folder whose path has 115 characters or more.** It unpacks the library to `cache/plugins/bundles/`, which makes a path of 260, and the log says
  `Plugin refract didn't load: its library didn't open: cache/plugins/bundles/…: not found`. A shorter folder helps. The fault is Calx's, which measures a relative path without the folder it counts from
  ([Calx #228](https://github.com/ellipog/calx/pull/228), open). Paths longer than that work once it is in.
- The native client is left alone. The plugin claims implemented older release protocols,
  using the announced version for status. Other versions follow Calcite's built-in refusal.

## Game and test limits

- Through 1.16.5 only 256 blocks of each dimension are visible. In this overworld that is
  Y -64 through 191, shown 64 blocks higher, or with [`true_heights`](../../plugin/README.md#true-heights)
  Y 0 through 255 with bedrock at Y 0. Heights in text and commands are never changed.
- On 1.15.x piglins, hoglins and striders use older entity models.
- The [modern client](../../tests/harness/modern-gameplay.md) tests all 18 offline stages
  on 26.2 through 26.4.1. The online checks use a local substitute for Mojang's session
  service. They verify the returned profile and require an invalid session to stay out.
  The local test server has `enforce-secure-profile=false`. The tests cover 52 wire
  protocols. They do not establish compatibility with every official client build,
  live account, profile policy, item, block or entity. Separate [real-client checks](TESTING.md#real-client-checks)
  used one account with secure profiles enabled on four releases.
- With `online-mode=true` and `enforce-secure-profile=true`, which is Calcite's default as it is vanilla's, the server refuses every
  unsigned chat message and every command with a signed argument (`/msg`, `/me`, `/say` and the like). Games through 1.18.2 sign nothing, and what 1.19 to
  1.19.2 sign is made another way than 26.4.1 checks, so [step 760_761](../../engine/steps/s760_761/chat.calx) drops it. Those players get in
  and play, but nobody hears them. Nobody can sign for them, and Refract doesn't go around the owner's setting: the
  log says once what to set (`plugin/unsigned.calx`). Chat of 1.19.3 through 1.21.11 keeps its signature through every step.
  `check-online.mjs --secure-chat` tests both, and `--any-chat` the same with the setting off: Calcite still takes the chat sessions of newer players then
  and passes their signatures on. Servers with `online-mode=false` aren't affected. One behind Velocity that kept `online-mode=true` is: Calcite
  leaves the accounts to the proxy then, and still asks for signed chat.
- [Calcite #1340](https://github.com/ellipog/calcite/pull/1340) adds an opt-in notification
  for translators that own login. Refract still uses host authentication. The callback
  alone cannot make a legacy client answer a modern challenge.
- [Calcite #1341](https://github.com/ellipog/calcite/pull/1341) merged a 20 ms allowance per
  translator frame on a fresh install. Ordinary tick work keeps its 10 ms limit.
  An explicit per-plugin limit still applies. An overrun disconnects the client, and five in
  a minute switch the plugin off for everybody. Calcite counts the processor time of the call, so a slower
  processor matters and a busy machine doesn't, and loop turns, 20 million a frame. A call of a function
  counts as a turn too. A million of Refract's turns take 0.5 to 2.5 ms, so the time runs out first. What an owner can set is in the
  [plugin's README](../../plugin/README.md#a-slow-server).
  The chart records runs with no operator override.
- Direct clients range from 1.8 (47) through native 26.4.1 (779). The manifest pins
  the server to 779. Older server protocols are outside this build.
- The 1.8 client shows one rider, has no offhand or attack cooldown display and
  cannot control elytra flight. Some newer items and entities appear as substitutes.
  See the [1.8 step](../steps/notes/s047_107.md). Older clients can also lack
  newer containers. Clients before 1.12 have no recipe book.
