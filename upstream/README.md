# Calcite's plugin API and what Refract needs from it

## Current integration

The login fix [#1296](https://github.com/ellipog/calcite/pull/1296) merged.
[PR #1329](https://github.com/ellipog/calcite/pull/1329) implements the connection
heap selected for the native translator. Refract now uses it. See the
[guide](../plugin/README.md) and [current limits](../docs/dev/CALCITE_LIMITS.md).

## Online login from 1.8 through 26.4.1

Run `npm ci` in `tests/harness`, then run these commands from the repository root.
Use a development host combining [#1329](https://github.com/ellipog/calcite/pull/1329), [#1368](https://github.com/ellipog/calcite/pull/1368) and the extended version of [#1350](https://github.com/ellipog/calcite/pull/1350) for all protocols.

```sh
node --test upstream/older-client.test.mjs upstream/legacy-client.test.mjs upstream/online-session.test.mjs
node upstream/check-online.mjs --calcite <binary> --calcite-src <calcite-source> --bundle <refract.calcite> --task <slot>
```

The first command tests the client and mock session service with loopback fixtures.
The second starts Calcite with the plugin in `plugins/` and makes direct
connections for all 52 protocols. The older clients use each release's packet definitions
and the harness's minecraft-protocol dependency for the login exchange. The local service
matches each client join to exactly one server lookup. Each version must receive an
encrypted refusal without access for an invalid session. A valid session must use the
service's fresh UUID on both ends, load chunks at spawn, echo chat and disconnect cleanly.
Once the server has made its texture packs, it asks about them and sends no world before the answer. These
players say no.

Use `--legacy-online` for protocols 47 through 777 only. It needs no Calcite source checkout.
Add `--legacy-clients 47,315,759` to target specific releases. Use `--record` to update the chart
after the entire selected suite passes at the default compression threshold.
Add `--secure-chat` to leave `enforce-secure-profile` on, as Calcite and vanilla have it by default. The local service then has a
key of its own and certifies a chat key for each bot, as Mojang does for an account. From 1.19.3 on what the bots sign must
come through. Through 1.19.2 the server must refuse it, tell the player why and keep them in, and the log must say once what the
owner can set. It takes protocols below 776 and records nothing.
`--any-chat` in its place turns the setting off, as the plugin's README tells that owner to. What the older games say must then come through,
marked as not secure, and what the newer ones sign must still come through as signed.
Use `--no-compression` to exercise login without the compression packet.
This run cannot update the chart. Use `--heap-only` on a host without
[Calcite #1350](https://github.com/ellipog/calcite/pull/1350) to require a local
refusal for 776 and 777 before encryption or session lookup. That control cannot
record chart results. All identities are disposable.

## Historical findings on API 1.3

The text below records the original investigation before the migration.

What Refract's plugin (`plugin/`) cannot do because of Calcite's plugin API, what would fix
each thing, and what has been sent to Calcite. Checked against Calcite `main` at `05aaf2bd`
(#1289, 2026-12-20).

The short version: Calcite merged plugin API 1.3 on 2026-12-20 (#1263, "Add protocol translation
and connection control plugin API"), written with Refract in mind (its end-to-end test plugin is
called `refract_e2e`). It covers all five limits this file was going to ask about. So the work
here was to check that API against a real server and a real 26.4 client, and to fix what did not
hold. One thing did not, and there is a pull request for it.

Refract's `main` still builds against the pinned Calcite commit `29d55d1`
(`plugin/get-sdk.sh`), which has none of this. Moving the plugin to API 1.3 is a task of its
own.

## The five limits Refract started with

Each was real at `29d55d1` (`docs/dev/CALCITE_LIMITS.md`). This is where each stands on `main`.

| # | Limit at `29d55d1` | On `main` | Checked here |
|---|---|---|---|
| 1 | Calcite derived the session keys from its own protocol number, so a 26.4 client could only join offline or behind Velocity | Fixed. `Network.handshake` keeps the protocol the client announced (`ConnHooks.client_protocol`) before a plugin rewrites the handshake, and `Network.key_packet` derives the keys from it | Yes: Refract's plugin as it is, a 26.4 bot, online mode, the harness's session server |
| 2 | No call reached login, so no client that logs in differently from 26.4 could be carried | Fixed. `connection_translate` with `TRANSLATE_FLAG_OWN_LOGIN` hands the login's packets to the plugin, with `connection_set_encryption`, `connection_set_compression` and `connection_login_complete` | Partly: offline, with a 26.4 bot, in both forms. One bug found (below). Not checked: an online login spoken by the plugin, and a client older than 26.4 |
| 3 | Serverbound packets were intercepted by the server's ID and replaced only by the same type; nothing could be injected | Fixed. A claimed connection's frames come as `CALL_KIND_FRAME` calls before Calcite reads them. `frame_replace` changes ID and body, `frame_emit` adds frames in either direction | Yes for replacing and re-sending every frame. A changed ID was not tried with a real client, since 778 and 779 number their packets alike; Calcite's own tests cover it |
| 4 | Several clientbound packets were observe-only (`registry_data`, `update_tags`, play `login`, `respawn`, `commands`, `player_position`, `game_event`, `player_chat` and more) | Fixed for a claimed connection: every frame Calcite sends comes to the translator after encoding, with no observe-only rule | Yes: every packet the client received had been handed to the probe first, in order, and replacing each one with itself changed nothing |
| 5 | `registry_remap` had to be one-to-one | Fixed. `registry_remap_fallback` maps many server IDs to one client ID | No. Calcite's tests cover it (`fallback_remapping` in `src/test/plugin_protocol_translate.calx`) |

Also new on `main`, and asked for in `docs/dev/requests/plugin-s778-779.md`: a plugin keeps
state per connection (`connection_state_read`, `connection_state_write`), reads its
`config.toml` in a net call, and words its own refusal of a version at the handshake
(`connection_disconnect`). The raw packet docs now say 779.

## What is left, in order

Ordered by what it is worth to Refract over its size and risk for Calcite.

| # | Item | Worth to Refract | Size and risk for Calcite | Status |
|---|---|---|---|---|
| 1 | A login the translator speaks hangs when Calcite's checks wait | High: every client older than 26.4 logs in this way | About 30 lines in the login state machine, only for connections with `TRANSLATE_FLAG_OWN_LOGIN`. Low | Pull request open: [ellipog/calcite#1296](https://github.com/ellipog/calcite/pull/1296) |
| 2 | A translator's state is one byte buffer, copied whole on every call, at most 256 KiB | High once steps keep real state (entities, chunks, inventories) | New calls or a new kind of storage. A design question | [PROPOSAL.md](PROPOSAL.md), part 1 |
| 3 | A translator is not told when its login is let through | Medium: without it, it must answer its client before Calcite has decided | A new call kind or a frame Calcite makes up. A design question | [PROPOSAL.md](PROPOSAL.md), part 2 |
| 4 | A frame call that runs past the plugin's tick budget drops the client | Medium: one slow packet (a large chunk, `registry_data`) costs a player their connection | Operators can raise it today. Changing what happens is a design question | [PROPOSAL.md](PROPOSAL.md), part 3 |
| 5 | Clients from before 1.7 are answered by Calcite before any plugin call | Low for now: far down the chain | Unknown | Not looked at further |

### 1. A login the translator speaks hangs when Calcite's checks wait

With `TRANSLATE_FLAG_OWN_LOGIN` the plugin answers `hello`, calls `connection_login_complete`,
and sends its client the end of the login. Calcite then runs its own checks
(`Network.complete_translator_login`, `Network.verify`). They can take more than one tick:

- a player with the same UUID is in the world, so the login waits until they are gone
  (`LoginState.WaitingForDupe`, resumed from `Network.tick_login`);
- a plugin listens to `pre_auth` or `player_login` and its turn comes on a later tick
  (`Network.pre_auth_waiting`, `LoginTurn.Waits`).

The translator is not told, and has already told its client the login is over. The client
answers at once with `login_acknowledged` and its first configuration packets. In
`Network.packet`, a frame that comes while the translator owns the login and Calcite is not yet
in `LoginState.ProtocolSwitching` is handed to the translator and then dropped. So the
acknowledgement is lost, Calcite waits for it for 30 seconds and closes the connection with
"Took too long to log in".

Seen with the probe: `--mode own-login --dupe` on `main` fails "a second login of a player in the
world takes their place". The same run with Calcite's own login (`--mode hash --dupe`) passes.
For players this is the reconnect after a dropped connection, while the old session is still in
the world.

The fix holds back what the client sends while such a login waits (it stays in the connection's
buffer, unread) and reads it once the login is through. With it the probe's run passes. This is
only for `enter_configuration` 0. With `enter_configuration` 1, which is what a client without a
configuration phase needs anyway, the translator can wait for Calcite's first configuration
packet before it answers its client, and nothing is lost (`--mode own-login-config --dupe`
passes on `main`).

### 4. A frame call that runs past the budget drops the client

Each clientbound frame call gets the plugin's tick budget, 10 ms by default (`Budget.Frame` in
`src/plugin/isolation.calx`). A call that runs past it is a fault, and Calcite fails closed: the
client is disconnected, and five faults in a minute disable the plugin. Seen with the probe's
`--mode slow`, which spends about 400 times the work of hashing a packet in every call: the
server logs "Plugin refract_probe ran out of its budget in net: ran past its 10 ms budget" at
`registry_data`, and the bot is disconnected in configuration.

An operator can raise it today in `plugins/capabilities.toml` (`tick-budget-ms`, up to 60000).
Refract's install notes should say so once the plugin does real work per packet.

## What was run

Everything below ran on Windows x64 against a Calcite `main` build (`05aaf2bd`), with
Calcite's own protocol bot (`src/rig/session.calx`) built as a 26.4 client (protocol 778,
`upstream/bot.mjs`). No Mojang client ran, and no client older than 26.4.

- `node upstream/check-online.mjs --calcite <main build> --calcite-src <checkout>`: Refract's
  plugin as it is on `main`, built against Calcite `main`'s SDK. A 26.4 bot joins in online mode
  through the plugin, Calcite asks the session server about it once, and a 26.4.1 bot still
  joins. 8 passed. The same check against the pinned build (`--trusted --expect-mismatch`)
  shows the old behaviour: the 26.4 bot is refused with Calcite's "Signature mismatch" line.
  7 passed. The session server is the harness's stand-in, which says yes to every name: this
  shows both ends derive the same keys, not that Mojang's server agrees.
- `node upstream/probe/check-frames.mjs --mode <mode> --scenarios join,clicks`, with the probe
  plugin in `upstream/probe/`:

  | Mode | What the probe does with each frame | Result on `main` |
  |---|---|---|
  | `hash` | Nothing | 18 passed. With `--online` and ten scenarios, 74 passed |
  | `replace` | `frame_replace` with itself, both directions, every state | 18 passed |
  | `emit` | `packet_cancel`, then `frame_emit` of the same frame | 18 passed |
  | `marker` | Clientbound: replaces it with a packet of its own and sends the original after | 22 passed |
  | `own-login` | Speaks the login itself, `enter_configuration` 0, with compression | 20 passed |
  | `own-login-config` | Speaks the login itself, `enter_configuration` 1 | 20 passed |
  | `slow` | Works 400 times as long per frame | The client is dropped at the first frame over 10 ms, as above |

  In every mode the probe counts and hashes each frame it is handed, per state and direction, in
  its connection state, and the runner compares that with what the client received: same count,
  same bytes, same order. A status ping is claimed too, and a 777 login is refused with the
  probe's own text.
- `--dupe` adds a second login of a player who is in the world, with `--scenarios join,clicks`
  as above unless said. `own-login --dupe` on `main`, with the one scenario `join`: 12 passed,
  1 failed, "a second login of a player in the world takes their place" (item 1). On a build of
  the pull request's branch: 21 passed, and `hash` without `--dupe` still 18. On `main`,
  `hash --dupe` (12 passed, `join`) and `own-login-config --dupe` (13 passed, `join`) pass.
- In Calcite, for the pull request: its new test in `src/test/plugin_protocol_translate.calx`
  fails without the change and passes with it, the formatter is clean, and the debug suite with
  `CALX_LEAKS=1` ended at 638 passed, 5 failed. Four of the five (`plugin_ops_gate`, `offers`,
  `packs_templates`, `updater`) fail the same way on unchanged `main` on this machine; the fifth
  (`plugin_events`) timed out under the suite's load and passes run alone. The suite and the
  probe ran the change on top of `05aaf2bd`; after the rebase on `1eba008e` only the one test
  and the formatter ran again. Not run: the release suite, the rig, the Java comparison. The
  `pre_auth` and `player_login` waits share the code path but have no test of their own.

## Notes for the move to API 1.3

Things the probe showed that the plugin will need to know:

- A frame sent with `frame_emit` from a clientbound frame call goes out after the frame the call
  is for (`Network.send_bytes_as` writes the frame, then `apply_frame_ops`). To put packets
  before it, replace the frame with the first of them and emit the original last. The `marker`
  mode does this for every packet.
- A status response for a claimed 778 connection still says protocol 779. The translator
  rewrites it, or a `status_ping` handler sets `protocol`.
- With `TRANSLATE_FLAG_OWN_LOGIN`, Calcite sends nothing in login. Compression must be turned on
  in the call for the client's `login_acknowledged`, which is the last packet a 26.4 client
  sends uncompressed.
- A connection with a translator refuses an in-place hot restart, so Calcite restarts by
  transfer instead. A client older than 1.20.5 has no transfer packet, so its translator has to
  turn that into a disconnect.
- `docs/plugins/data-and-config.md` in Calcite still says `config_read` is for a region or the
  global instance. It works in a net call on `main`. Not sent upstream: a one-line docs change in
  six languages.

## Files

| File | What it is |
|---|---|
| `check-online.mjs` | The online-mode check for Refract's plugin |
| `bot.mjs` | Builds Calcite's protocol bot as a 26.4 client with the online-mode key exchange |
| `probe/` | The probe plugin and its runner, `check-frames.mjs`. Not part of Refract's plugin |
| `PROPOSAL.md` | The larger changes, for the owner to read before anything is opened upstream |
