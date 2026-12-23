# Testing

The Node harness in `tests/harness/` answers two questions without a human:

1. **Is this translated packet a valid packet of the client's version?** `validate` parses a
   packet stream with minecraft-protocol's codecs for that version and fails any packet that
   doesn't parse or leaves bytes over.
2. **Can a bot join Calcite and play?** `refract-e2e` starts a temporary Calcite server
   with the packaged plugin and connects a mineflayer client directly. Each version gets
   a separate server directory and a fresh world.

`fixtures` and `capture` make the packet streams the first question needs. `backend`, `bot`, and the
port allocator also work independently.

Everything is Node (24 or newer), and runs on Windows and Linux.

## Setup

```sh
cd tests/harness
npm ci
```

Dependencies are pinned in `package.json` and `package-lock.json`. Tools that start Calcite or
build Calcite's protocol bot need the reference folder: set `REF` to it (AGENT_GUIDE.md, "Reference
material"), or point at the pieces directly:

| Variable | What it points at | Default |
|---|---|---|
| `REF` | The reference folder | none |
| `REFRACT_CALCITE` | The Calcite executable | `$REF/calcite-server/calcite/calcite[.exe]` |
| `REFRACT_SESSION_BOT` | A built Calcite protocol bot (see `capture`) | built once into `tests/harness/.cache/` |
| `REFRACT_SUPPLEMENT_DIR` | Version data for versions minecraft-data lacks | `data/supplement/pc` |
| `REFRACT_TASK` or `REFRACT_PORT_SLOT` | The port range to use | none |
| `REFRACT_HARNESS_CACHE` | Downloads and build output | `tests/harness/.cache` |

Every command prints its usage with `--help`. Commands that start servers need `--task <name>`
or `--slot <n>` (see "Ports").

```sh
npm test            # unit tests, a few seconds, no network, no servers
npm run selftest    # proves the whole harness against servers it can talk to today, about 45 s
```

## Typical use: schema-check a step

```sh
calx build --release tools/xlate/xlate.calx -o build/xlate      # build/xlate.exe on Windows
cd tests/harness
node bin/fixtures.js --version 107 --state play --bound clientbound --out ../../build/hi.bin
../../build/xlate --server 107 --client 47 --state play --bound clientbound < ../../build/hi.bin > ../../build/lo.bin
node bin/validate.js --version 47 --state play --bound clientbound --input ../../build/lo.bin --summary
```

Exit status 0 from `validate` means every packet the step produced is a whole, valid packet of
the client's version: the step is **schema-checked** for that state and bound (AGENT_GUIDE.md,
"Reporting"). With the step stubs as merged, 1.21.11 to 1.21.10 passes all 139 synthesized play
clientbound packets, and 1.9 to 1.8 fails 16 of 69: the work still to do.

## While you work

```sh
node tests/harness/bin/check.js
```

checks what your branch and your uncommitted changes can have broken ([below](#what-a-change-reaches)), and nothing else: formatting, `calx check`, the Calx and Node tests, the sweeps, the tables and the pages. The
nearest tests go first, and the first fault ends it and is printed. When all is well it prints one line, and one every half minute until then. It is what you run before a push. `ci` checks the same on both systems, and `main` everything.

**When a change reaches more than 16 versions, the sweeps look at one of each kind here** (`KINDS` in `lib/reach.js`, twelve of them, and the newest), and the last line says how many are left and to whom. When something other than steps has changed, `ci` sweeps them all before anything is merged.
When only steps have, `ci` takes the same few and `main` sweeps the rest minutes after the merge ([why](CI.md#only-what-a-change-reaches)). With `--every-version` you see them before. All of them for every change took most of the time of a machine that ten threads share. The tests of the engine run for every version as ever.

| Option | What |
|---|---|
| `--list` | What it would run |
| `--files a,b` | As if only these had changed |
| `--keep-going` | The rest too, after a fault |
| `--seconds 40` | Begins nothing more after so long: the nearest tests and some of the sweeps, for when the machine is full. The last line says how many are left to `ci`, which runs them before anything is merged |
| `--again` | Also what has passed before |
| `--every-version` | The sweeps of every version, where the change reaches more than 16 |
| `--games <folder>` | The code of the games in it reads [every value a server can send](#what-the-games-themselves-read) too, for the versions that are swept. `REFRACT_GAMES` says the same. `ci` doesn't run this for a pull request, only the nightly does. It needs Java 25 |
| `--all` | Everything `ci` runs, on this system |

**It does nothing twice.** What passed is remembered by the sum of every file the check hangs on, the compiler and its options, and all worktrees of a machine share that. So a check another worktree has run on the same
contents is done, and after an edit only what hangs on that edit runs again. They share what Calx compiled as well: `--no-line` leaves the folder's path out of the C, which makes it the same in every worktree, and `CALX_CACHE_MB` keeps
more than the 64 programs Calx keeps by itself.

**The engine's tests are one program there** (`lib/test-program.js`). `calx test` takes one file, and builds the whole engine around it. A change in `wire.calx` reaches 270 such files, and started the compiler as many times. So a copy of the engine is written to `build/check/tests` in which a test is a function other modules may call, with one more module that calls them all. That is compiled once, with `-O1`, as five files took most of the time and take a third of it that
way. What Calx checks of a program's memory stays in. The tests of a file run one after another in one process, but for those five. The nearest three files go first and don't wait for a turn in the queue, and all others follow. **What fails there is a fault**: it says which test, where and why, and which `calx test` shows the calls that led there. Only a
test that couldn't even start, as happens on a machine without memory, is run once more by itself. `main` and `--all` run every file by itself, and [a pull request](CI.md#the-engines-tests-as-one-program) does as this does, but there what fails is confirmed by itself.
When the copy doesn't compile, all of them run one by one.

**A Node test that opens a file `reach.js` doesn't know it for is red here too**, as in [`ci`](#what-a-change-reaches), with what to do about it. The check compares what the test opened with what its result is shared by.

**A check that hangs is ended.** One that says nothing for ten minutes counts as failed, and a file of Node tests ends three seconds after its last test, also when one that failed has left a connection open (`lib/ends.js`, here and in `ci`). Until 23 December such a file never ended, and one check stood still for 85 minutes.

**A Node test that fails runs once more.** A few count on an answer within a second, which a full machine doesn't always give. When it passes the second time, the check goes on and prints what it said the first time, so that somebody mends it. `ci` runs each once.

**A sweep whose answers are the same doesn't run again** (`lib/calls.js`, `lib/again.js`). A sweep reads files and what `tools/xlate` puts out, and nothing else, and most of its time goes into reading that. So when one passes, what it asked the
translator is written down with the sum of each answer and of each file it opened. After a change in the engine the new translator is asked the same first. When every answer is the same byte for byte, and the files are too, the sweep would say what it
said, and it has passed. When one differs, it runs. Every version is by itself, so only those that get something else take long.

**Import `minecraft-data` only for what you use of it.** `minecraftData(version)` reads all it has of a version, up to 5 MB, and until 23 December every program of the harness read 80 MB of 24 versions as it began, to put a few packets right. `loadVersion` in `lib/versions.js` reads the one file with the packets, already put right.

**Build the translator with `CALX_LTO=0`** when you do it by hand, as `check.js` does: `CALX_LTO=0 calx build --release --fuel tools/xlate/xlate.calx -o build/xlate`. By itself a release build optimizes the program as a whole when it links, which took 57 seconds
of processors after a change in `wire.calx` and 11 after one in a step, and this takes 3 and 2 (23 December). It gives the same answers and the same count of loop turns, and is a tenth slower. Leave it out when you measure time.

It uses the compiler `ci` uses. When the machine's own `calx` is another release, it fetches that one into the shared folder and leaves the machine's alone. The folder is `refract-dev` in `%LOCALAPPDATA%` or `~/.cache`, or
`REFRACT_SHARED`: up to 4 GB of programs and as much of compiled files (`CALX_CACHE_MB`), 2 GB of each for the one program with all tests, a compiler, a Calcite, the last thirty plugins, and what has passed. That is 14 GB after a night of ten threads. What nobody has used for two weeks goes by itself, and all of it can be deleted at any time.

**What stays on the disk: nothing but that folder.** Every command that starts a server, a game or a compiler has a temporary folder of its own (`ownTemp` in `lib/own-temp.js`, `refract-run-<process>-…`), which all it starts use too, and which goes when it ends. When it is cut off, the next command removes that
folder once an hour has passed. So copy what you want to keep out of a server's folder, or give the command a folder outside it. A program that writes more than 256 MB is ended and its log says so, and a trace stops there. On 23 December one that never ended wrote 54 GB in three minutes, by a script that had no limit.
**A script of your own needs the same three things**: a time after which it ends what it started, a limit for what that writes to a file, and a `finally` that removes both.

It runs as many at a time as there are processors and memory for, at low priority. On a machine with a queue for long jobs (`REFRACT_QUEUE`, or `cache/orchestrator/heavy.sh` in the reference folder) it takes its turn there by itself when there is much to do, so don't start
it through the queue.

**How long it takes** (22 December, on a machine with 16 threads that others used too): a fault in the step you work on is found after 1 to 3 seconds. Everything a change in `s107_108` reaches, 67 checks with all sweeps, takes 31 seconds after an edit that
changes no answer, and 1 second when nothing has changed. One wrong sound number there, which no test looks at, was found by `sounds.js` after 35 seconds.
Everything a harmless change in `wire.calx` reaches, 1,493 tests and all sweeps, took 40 to 55 seconds on 23 December, and one wrong item number that two files of tests notice, neither of them near it, was found after 15. The first round after Calx or most of the engine has changed takes minutes longer, as all is compiled anew.

### One test, again and again

While you write a test or mend what it found, ask the one program by hand instead of `calx test`:

```sh
node tests/harness/bin/engine-tests.js engine/steps/looks_test.calx a_mob_that   # a file, and a piece of a test's name
node tests/harness/bin/engine-tests.js engine/wire.calx engine/picks_test.calx   # whole files
node tests/harness/bin/engine-tests.js                                           # all of them
```

After an edit it compiles only what the edit changed, so an answer about `looks_test.calx` came after 2 to 4 seconds on 23 December, where `calx test` took 30 to 145 on the same full machine, and all 1,587 tests after 24. Right after a merge of `main` they took 78. It says which test failed, where and why. For the calls that led there, run
`calx test <file> <name>`. For the files of `tools/` and `plugin/` there is only `calx test`. It needs no turn in the queue.

## A round of bots

```sh
node tests/harness/bin/bots.js --clients 47,340 --stages dig,use          # short, so it is played here
node tests/harness/bin/bots.js --clients eras --latency 100               # long, so it goes to GitHub with the pushed branch
node tests/harness/bin/bots.js refract-e2e.js --clients reached           # another program of tests/harness/bin
node tests/harness/bin/bots.js --run 51184347770                          # what came of a run
```

plays a round, [survival](#survival-gameplay) unless you name another program, and says in a few lines what came of it: each fault once, with the versions that have it, and one line in the end. Options it doesn't know are the program's.

- **Several servers at a time.** Every stage starts clean, so the stages of a version are shared out over servers of about two minutes each (`lib/survival/parts.js`), and a round takes as long as its machines need, not as long as its stages do one after another.
- **Here** a round is played when all servers together need twenty minutes at most, which is four or five in all. It builds the plugin from the worktree, once for the same sources, on the Calcite `plugin/get-sdk.sh` names, which it builds once as well, or on
  `REFRACT_CALCITE`. Where the machine has a queue, each server takes its own turn. `--here` plays any round here.
  This plugin is linked without ThinLTO, so it is there sooner after an edit and a tenth slower in the game than the one that is released. GitHub's machines play the one that is released. When you build one by hand to try something, do the same: `CALX_LTO=0 bash plugin/build.sh`.
- **On GitHub** it starts `real-client.yml` for the branch, so what counts is what is pushed, and it stops when something isn't. `--machines` is how many at most, 12 unless you say otherwise, of the 40 that everybody shares. `--no-wait` leaves at once
  and prints the command that fetches the answer. `--github` sends a short round there too.
- **A stage that fails is played once more**, with the trace. It counts as failed either way, and the answer says when it passed the second time: a rare fault, or a machine with too much to do. Play that stage alone before you believe either.

Twelve versions with all stages, 869 in all, take 4.3 hours one after another and took 6.7 minutes on twelve machines, building included (run 51184347770, 22 December).

## Waiting for GitHub

```sh
node tests/harness/bin/wait.js            # the checks of this branch's newest commit
node tests/harness/bin/wait.js 385        # those of a pull request
node tests/harness/bin/wait.js 51181749832    # a run
node tests/harness/bin/wait.js 385 391 51181749832    # several side by side
node tests/harness/bin/wait.js --now 385 391    # how they stand, and why one is red, without waiting
```

ends at the first red job (of each, when there are several) and prints the end of the step that failed, without what passed, or one line when all is well. Its exit status is 1 or 0. It says at once when there is nothing to wait for: the branch isn't pushed, or it conflicts with `main`, and then
GitHub runs no checks and doesn't say so. A green pull request that conflicts by the end stays open whatever it was told, so that is an error too, and one that isn't told to merge is named. Run it in the background and do something else. `--all` goes on to the end. Asking again for what hasn't changed doesn't count against GitHub's hourly limit, which all threads share, so use this and no loop of your own.

## Merging main

```sh
node tests/harness/bin/merge-main.js && node tests/harness/bin/check.js
```

merges `origin/main` into your branch and makes again what programs make: the mapping tables, the packs, the pages in `docs/`. Don't take one side of those by hand and don't look up who makes them, as `lib/made.js` has that, with the order.

- **A made file is made again only where both sides changed what it is made from**, by the ties of the next section. Otherwise the one there is right already. The pages that are measured with the translator (`ENTITIES.md`, `SOUNDS.md`, `ITEMS.md`) are made again when git can't merge them, and `check.js` says when one is out of date.
- **Of two additions in the same place both are kept**, those of `main` first: facts in `docs/what-differs.json` in the order of their versions, rows of a table, names in one long line of code. It prints each one, so have a look. Two that are alike are left to you, as one may be an earlier state of the other, and so is everything else in code.
- **What is left it names.** Mend that, run it again, and it goes on from there. `git merge --abort` takes all of it back at any time.

Of the last 200 merges before 23 December 105 had conflicts, most often in made files. Seven of those were done again with this. Six came out as they were committed, in 7 to 37 seconds. In the seventh two facts stood in another order, and one spot in the code was left to a person. A file that a new program makes goes into `lib/made.js`; a test finds one that says "GENERATED by" and isn't there.

## What a change reaches

`bin/reach.js` says which checks a change can turn red, so that nobody has to run the rest. It needs nothing but Node and answers in a quarter of a second.

```sh
node tests/harness/bin/reach.js                                       # this branch and what isn't committed yet, as JSON
node tests/harness/bin/reach.js --files engine/wire.calx,docs/x.md    # these files; --files - reads a list
node tests/harness/bin/reach.js --base <commit> --head <commit>
node tests/harness/bin/reach.js --print tests                         # one field: a list, all or none
```

| Field | What |
|---|---|
| `all`, `why` | Whether it is everything, and the reason for each file. When `all` is true the other fields say everything too |
| `fmt`, `calx`, `tests` | Calx files to format, to check, and with tests to run |
| `sweeps`, `itemTable`, `sweepVersions` | The programs of `ci`'s "Every packet on every version", whether `item-table.js` is one, and the versions they have to look at |
| `sweepSome`, `sweepWhole` | The versions a pull request's sweeps look at, none when it is all of them, and the sweeps that see all of them anyhow ([CI.md](CI.md#only-what-a-change-reaches)) |
| `node`, `harness` | The files with Node tests, and whether there is one |
| `plugin`, `docs` | Whether the native plugin changes, and whether `compatibility.js --check` has to run |
| `versions` | The versions of Mojang's client that can notice |

It follows the imports and embeds of Calx, the imports of Node and the files a program names in its text (`lib/reach.js`). A folder that is read by a pattern is in its table `READS`. A step reaches the versions at or below it,
the tests that import it, and those that build the whole chain: 34 of 311 files with tests for `s107_108/entry.calx`, 249 for `engine/wire.calx`. **What it can't judge reaches everything**: a new kind of file, a deleted one, an
import it can't follow, and whatever decides how the checks run (workflows, `package.json`, `calx.toml`, itself).

It doesn't have to be believed. In every run of `ci` the Node tests and the sweeps write down each file of the repository they open (`lib/reads.js`), and `reach.js --verify` turns the run red when a check opened one that it says can't reach it.
What a Calx test reads at run time isn't written down. Only two do, and `READS` or their own text names it.

## Ports

Many tasks run tests on one machine at once, so each gets its own ports. A task name (any
string, such as `steps/s047-107`) or a slot number picks a slot; a slot is 10 consecutive
ports, from 30000 up to 48999. That stays below 49152, where Windows starts to hand
out ephemeral ports, and never touches 25565. Linux hands them out from 32768 on, so where many servers run there, pass a slot below 270, as the workflows do.

| Port | Role |
|---|---|
| base | The backend server |
| base + 1 and base + 2 | Reserved for standalone tools |
| base + 3 to base + 9 | Spare, for anything else a test starts |

```sh
node bin/ports.js --task steps/s047-107 --check
```

prints the slot and ports, and with `--check` whether each is free. Every tool that starts a
server checks its ports first and stops with an error naming each port that is taken. Two tasks
with the same name collide on purpose; two different names collide by chance about once in 1,900,
and the error says to pick another name or `--slot`.

## validate

```sh
node bin/validate.js --version 779 --state play --bound clientbound --input out.bin
xlate ... < in.bin | node bin/validate.js --version 47 --state play --bound clientbound
```

Reads a stream in `xlate`'s framing (VarInt length, VarInt packet ID, body; no compression),
from `--input` or standard input. Parses each packet with minecraft-protocol's codecs for that
version, state and bound, and prints a JSON report:

```json
{
  "version": { "protocol": 47, "gameVersion": "1.8.9", "source": "minecraft-data", "data": "1.8.8" },
  "state": "play", "bound": "clientbound",
  "total": 3, "passed": 2, "failed": 1, "framingError": null, "ok": false,
  "packets": [
    { "index": 0, "offset": 0, "id": 0, "name": "keep_alive", "size": 2, "parsed": true, "consumed": true, "ok": true, "error": null },
    { "index": 1, "offset": 3, "id": 0, "name": "keep_alive", "size": 3, "parsed": true, "consumed": false, "ok": false, "error": "1 trailing bytes after 1 body bytes read" }
  ]
}
```

- A packet passes only if it parsed **and** every byte was consumed. Trailing bytes fail.
- An ID the version doesn't have in that state fails, naming the ID.
- A broken frame (a length running past the end) is reported in `framingError`, after the
  packets before it.
- `--summary` leaves passing packets out; `--data` adds each packet's parsed fields.
- Exit status: 0 all passed, 1 something failed, 2 usage error or no data for the version.

**Version data.** `--version` takes a protocol number or a game version. Data comes from
minecraft-data (pinned in `package.json`) when it has the version, and otherwise from
`data/supplement/pc/<version>/protocol.json` in the repository, in minecraft-data's layout. A
supplement folder is matched to a protocol by its `version.json` (`{"version": 779, ...}`), or by
its name as a game version. `--prefer-supplement` reads the supplement even where minecraft-data
has the version. `node bin/fixtures.js --list` shows where each protocol's data comes from.

Today minecraft-data covers 47 of the 52 release protocols. 108 (1.9.1) is read from
minecraft-data's `1.9.1-pre2` folder, which carries protocol 108. 776 (26.2), 777 (26.3),
778 (26.4) and 779 (26.4.1) are read from `data/supplement/pc`. So is 485 (1.14.2), whose folder
is a copy of 1.14.1's `protocol.json` (`version.json` says `derivedFrom`, and
data/supplement/README.md has the evidence). Every release protocol has data.

`login-probe` and other tools that need a minecraft-protocol *client* for 485 use
`clientLibrary(485)` from `lib/versions.js`: the 1.14.1 client announcing protocol 485. There is no
real 1.14.2 client library, and a report says "1.14.1 announcing 485".

**What it proves:** that a packet has exactly the layout minecraft-data gives for that packet
name, version, state and bound. It doesn't prove that field values make sense: an out-of-range
block state or an item ID the version lacks parses fine.

## fixtures

```sh
node bin/fixtures.js --version 1.12.2 --state play --bound clientbound
node bin/fixtures.js --all            # every version, state and bound with data, about 5 s
node bin/fixtures.js --list
```

Writes `tests/fixtures/<protocol>/gen/<state>-<bound>.<source>.bin` and a manifest beside it
(`.json`) listing every packet's name, ID, size and source. `gen/` is gitignored: generated
streams are rebuilt on demand, and the same arguments give the same bytes.

`--source` picks the packets:

| Source | Packets |
|---|---|
| `auto` (default) | Real packets (captures, then recordings), then one synthesized packet for each packet type they don't cover |
| `real` | Captures and recordings only |
| `capture` | The committed captures in `tests/fixtures/<protocol>/capture/` |
| `recorded` | PrismarineJS/minecraft-packets recordings |
| `synth` | Synthesized packets only, one per type (`--per-packet n` for more) |

Synthesized packets that move the connection to another state (play's `start_configuration`,
configuration's `finish_configuration`, login's `success`; serverbound `set_protocol`,
`login_acknowledged`, `finish_configuration`, `configuration_acknowledged`) come last, since
`xlate` follows them and would read every packet after one in the new state. Real packets keep
their order.

Every packet is validated before it is written. A real packet that doesn't parse is left out and
listed in the manifest's `rejected`; a type that couldn't be synthesized is listed in
`synthFailures`, and the exit status is 1.

**Recorded packets.** [PrismarineJS/minecraft-packets](https://github.com/PrismarineJS/minecraft-packets)
(MIT; npm `minecraft-packets@1.9.0`) holds packets recorded from vanilla servers with mineflayer.
It covers 16 versions, **play state, clientbound only**: 1.8.8, 1.9.4, 1.10.2, 1.11.2, 1.12.2,
1.13.2, 1.14.4, 1.15.2, 1.16.5, 1.17.1, 1.18.2, 1.19, 1.19.2, 1.19.3, 1.19.4 and 1.20.1
(protocols 47, 110, 210, 316, 340, 404, 498, 578, 754, 756, 758, 759, 760, 761, 762, 763), about
55 to 68 packet types each and 190 to 230 packets. It's fetched into the harness cache the first
time it's needed (`--fetch` does only that), and only the raw packets are kept (12 MB). Every one
of its packets passes `validate`.

**Synthesized packets.** For every packet type in the schema, a seeded generator walks the
protodef type and makes a value: small numbers, short strings, arrays of 0 to 3 elements, a
switch's discriminator chosen from the switch's own cases, counts set from the arrays they count.
The value is serialized with the same codecs `validate` uses and parsed back; only a packet that
parses back completely is kept. All packet types of every protocol with data
synthesize this way. The generator is deterministic: the same `--seed` gives the same bytes on
any machine. Synthesized packets are **structurally valid and semantically random**: IDs need not
name real blocks, a chat string need not be valid JSON. They test a translator's handling of
layout, not of meaning, and a translator may rightly reject one whose values make no sense.

**Committed fixtures.** Only the 26.4.1 capture (`tests/fixtures/779/capture/`, about 160 KB plus
its manifest) is committed: it can't be made on a machine without Calcite, and it's the only real
input for the newest version. Everything else comes back with `fixtures`.

## capture

```sh
node bin/capture.js --task tests-harness
```

Records real clientbound 26.4.1 traffic from Calcite. mineflayer can't speak 26.4.1, but
Calcite's oracle rig has a protocol bot, `src/rig/session.calx` (MIT), which joins as a 26.4.1
client and writes down every packet the server sends. `capture`:

1. builds the bot once from `$REF/calcite` into `tests/harness/.cache/calcite-session/` (it
   copies the sources first, so nothing is written into `$REF`; about 10 s with `calx`);
2. starts Calcite (offline, no forwarding), and from its console puts a cow, a sheep, an armor
   stand, a dropped item, an experience orb, a chest and a sign near spawn;
3. runs the bot's `join` scenario: login, configuration with vanilla's core pack, its view's
   chunks, a walk into the next chunk, chat, an unknown command, leave. While it plays, the
   console sets blocks, fills a row, says something, starts rain, sets the time and summons a
   chicken;
4. converts the bot's record into `xlate` framing, one file per state:
   `tests/fixtures/779/capture/{login,configuration,play}-clientbound.bin`, keeping the first 9
   chunk packets (`--max-chunks`), and writes `capture.json`: each packet's state, ID, size and
   vanilla name, the console commands, and counts by name.

The committed capture has 34 `registry_data`, `update_tags`, the `login` packet, 9
`level_chunk_with_light`, 6 `add_entity`, entity data, moves and motion, block and section
updates, `system_chat`, `player_chat`, `disguised_chat`, `take_item_entity`, `container_set_content`
and more: 835 packets across 56 names. Names in `capture.json` are vanilla's registry names
(from Calcite's `src/protocol/ids.calx`), not minecraft-data's. Only clientbound packets are
recorded. The bot's record is the server's packets as sent, decompressed.

The 26.4.1 capture is schema-checked by `validate` against `data/supplement/pc/26.4.1`.

## backend

```sh
node bin/backend.js --task tests-harness --forwarding --seconds 60
```

Starts Calcite 26.4.1 from `$REF/calcite-server/calcite` in a fresh folder under the system's
temp folder, which is gone when it ends, and prints one JSON line when it's ready:
`{"ready":true,"host":"127.0.0.1","port":42990,"dir":"...","secret":"..."}`.

| Setting | Value |
|---|---|
| Address | `127.0.0.1`, the task's backend port |
| Mode | `online-mode=false`, `enforce-secure-profile=false` |
| World | flat, `{"layers":[bedrock 1, dirt 2, grass_block 1],"biome":"minecraft:plains"}`, seed `refract`, no structures; the bot stands at y = -60 |
| Game | `difficulty=peaceful`, `gamemode=survival` (`--gamemode creative`), `spawn-protection=0`, view and simulation distance 4 |
| Calcite | `heartbeat=false`, `auto-update=off`, `auto-upgrade=false`, `language=en` |
| Forwarding | `--forwarding` (random secret) or `--forwarding-secret <s>`: `velocity-forwarding=true`, `velocity-secret` |

- **EULA.** The tool writes `eula=true` into the throwaway folder, as Calcite's own rig does for
  its scratch servers. Running it means accepting [Minecraft's EULA](https://aka.ms/MinecraftEULA)
  for that test server.
- **Ready** is Calcite's vanilla `Done (…s)!` line followed by the port accepting connections.
  It takes about 0.3 s. The first start downloads 5.7 MB of vanilla data from Mojang, which is
  then kept in `tests/harness/.cache/calcite-cache/` and copied into each new folder.
- **Plugin settings.** `startCalcite` takes the text of `plugins/refract/config.toml` as
  `pluginConfig`, such as `debug = true`. Without it the plugin writes its defaults.
- **Log.** Everything Calcite prints is in `harness-backend.log` in its folder; `--log <file>`
  copies it out before the folder is removed.
- **Cleanup.** On `--seconds`, Ctrl+C, SIGTERM, or the harness exiting or throwing, it sends
  `stop`, waits up to 30 s, kills the process tree if it's still there, and removes the folder
  (`--keep` keeps it).
- **Forwarding.** With forwarding on, Calcite answers a client's login with a
  `velocity:player_info` query and lets the client in only with an answer signed with the secret.
  `selftest` checks this with Calcite's protocol bot.

## bot

```sh
node bin/bot.js --port 42991 --version 1.12.2
```

Joins with mineflayer, offline, as `RefractBot` (`--username`), and runs these stages, each with
a timeout (`--timeout`, default 20 s). A stage that fails stops the rest, which are reported as
skipped.

| Stage | Passes when |
|---|---|
| login | The server's play `login` packet arrives |
| spawn | The bot has a position |
| chunks | Chunk columns around spawn are loaded and the block under the bot is known |
| move | The bot walks east and ends at least 2 blocks from where it started, after 1.5 s for the server to pull it back |
| chat | A message with a random token is sent and comes back from the server |
| blocks | The bot breaks the block 2 east of its feet and sees the block update, then puts dirt in its hotbar the way the creative menu does, places it there and sees the block update |
| inventory | The bot moves the item from its hotbar to slot 9 with a window click, and after 1 s the slot still holds it and the old slot is empty |
| entities | The server's console summons a cow, a sheep (orange, no AI), an armor stand with a name and a dropped stack of 3 diamonds around the bot; each reaches it as an entity of its own type within 12 blocks, and the item's metadata shows 3 diamond |
| container | The console puts a chest holding 5 emeralds in slot 0 two blocks north of the bot; the bot sees the block update, opens the chest, finds a 27-slot window with 5 emerald in slot 0 and closes it; the console then removes the chest |
| weather | The console starts rain and sets the time to 13000: the bot sees the rain start and its time of day reach 13000 |
| sign | The console sets an oak sign reading `refract` / `sign test` two blocks south-east of the bot; its block entity data reaches the bot and the sign's front reads those two lines; the console then removes it |
| tablist | The tab list has an entry for the bot, in creative; the console sets the bot to survival, and both the tab list entry and the bot's own game mode change |
| damage | The console deals the bot 10 `generic` damage: its health falls by at least 8 (peaceful may heal one point before the update) and the server's hurt reaches it as its own entity hurt |
| death | The console kills the bot: it sees its death, asks to respawn (mineflayer does that by itself), gets the respawn and is alive with 20 health on loaded ground; the console then sets it back to creative |
| dimension | `dimension` takes the bot to the End and back, as a portal would: each trip comes as a respawn into the right dimension, then a position, and the block under the bot is loaded and solid (the End's obsidian platform, then the overworld's grass at spawn) |
| explore | The bot sprints at least 32 blocks north and ends on solid ground. The server sends `update_view_position` on 1.14 and newer. Earlier clients must load new chunk rows north of the initial view along the sprint path. |
| stay | The bot idles for `--stay` ms (default 20 s) and stays connected; a stay of 16 s or more must see at least one keep-alive (vanilla and Calcite send one every 15 s), which mineflayer answers |
| leave | The bot quits and its connection closes without a kick |

`blocks` and `inventory` need **creative mode**, which `e2e` sets on the backend. `entities`,
`container`, `weather`, `sign`, `tablist`, `damage`, `death` and `dimension` need the server's
console (`runBot`'s `console` option, which `e2e` gives it for Calcite; `dimension` uses Calcite's
own `dimension`); without one they're left out, so against flying-squid the bot runs the
other stages. `tablist` leaves the bot in survival for `damage` and `death`, and `death` sets it
back to creative. The bot listens for `spawn` from the moment it connects: the server's first health update, which makes mineflayer
emit it, may come before the `login` stage has finished.

`--trace <file>` writes one line per packet the bot sends (`C>S`) or receives (`S>C`): time in
ms, state, minecraft-protocol's name and the fields, shortened (chunks, registries, tags,
commands, recipes and light without fields). It shows the client's side of a failure: which
packet came last before a kick, or what the bot sent twice.

**Parse errors.** minecraft-protocol only prints trailing bytes and partial reads to the console,
so the bot wraps its parser and records every one: kind, state, packet ID and name, size, bytes
read. Errors thrown while mineflayer handles a packet are recorded too, with the packet name, and
so are the errors mineflayer catches itself and reports as bot errors (a chunk it can't decode,
an update for a scoreboard objective it doesn't know); the socket's own errors are not. Any of
either fails the stage it happened in and the run. The JSON
report has `client`, `server`, `stages` (each with `ok`, `ms`, `error`, `detail`),
`parseErrors`, `handlerErrors`, `kicked` and `ended`. Exit status 0 only if everything passed.

## Direct plugin sessions

Build the [plugin](BUILDING.md) first. In `tests/harness`, set
`REFRACT_CALCITE` to the host build with the connection heap, then run:

```sh
npm run e2e:refract -- --task matrix
npm run e2e -- --task quick --clients 1.15,1.19,1.21.4,26.1 --stay 400
node bin/login-probe.js --task login --clients 1.15,1.19,26.1 --plugin ../../build/plugin/refract.calcite
```

The default matrix uses the release protocols in `bin/refract-e2e.js`. Override it with
`--clients` and select another package with `--plugin`. Both e2e commands use the same
runner. The default idle stage lasts 20 seconds. The short example tests disconnect
and cleanup but does not wait for a full keep-alive interval.

The harness installs only the bundle in `plugins/`, checks that Calcite
loaded Refract and runs the bot on the server port. There is no second connection to tap.
Each report includes the bot stages, a clean-leave check and the log directory. A plugin
translation error, a plugin time-budget fault, an incomplete bot session or a missing
clean leave fails the run. Use the separate schema validator to check packet layouts.

`--at-once 4` plays four versions at the same time, each in a process and on a server of its own, on the port slots from
the given one on. `--part 1/2` plays the first of two shares of the versions, for two machines. That is for GitHub's machines, where 13 versions take under three minutes instead of eight. Most of a session is waiting: 20 seconds of it
for a keep-alive. On your own machine leave it at one while others work there.

These bots say no when Refract offers them its pack, so the newer blocks stay the stand-ins the stages know. An offer has to be answered: whoever joins while the packs are made waits
for theirs, and gets no world for 30 seconds if they say nothing. To play with a pack, see [below](#playing-with-the-resource-packs).

Before a test server stops it says how long Refract's calls took (`/profile plugins`): how many, the mean and the slowest, in
the report as `profile`. Calcite takes a call for a fault when it takes too long ([CALCITE_LIMITS](CALCITE_LIMITS.md)), and `--budget 10` makes that
10 ms, to see how near a change comes. The slowest call includes the plugin's own start.

To see what Refract did to a connection, turn on debug mode: [DEBUG.md](DEBUG.md) explains the output
and how to turn a glitch from a real client into a report, and
`node plugin/debug-check.mjs --task <name>` checks debug mode end to end.

For the four clients that previously timed out, run the following from the repository
root. The first command runs three complete sessions per protocol on separate servers.
The second launches all four clients together on one fresh server per round, rotating
their start order for three rounds.

```sh
node tests/harness/bin/refract-e2e.js --task repeated --clients 1.14,1.14.1,1.15.1,1.20.1,1.20.1,1.15.1,1.14.1,1.14,1.15.1,1.14,1.20.1,1.14.1 --out repeated.json
node tests/harness/bin/join-burst.js --task concurrent
```

Each concurrent client must send its own protocol number, spawn, receive chunks,
stay for 20 seconds with a keep-alive and leave cleanly. A translation or budget
fault fails the round. The concurrent run saves logs, traces and reports for
diagnosis. Only the full sessions qualify for gameplay checkmarks.

For the longer translation chains, repeat the test with two groups of seven.
The runner accepts two to ten distinct Mineflayer protocols.

```sh
node tests/harness/bin/join-burst.js --task early --clients 47,107,108,109,110,210,315
node tests/harness/bin/join-burst.js --task later --clients 316,335,338,340,393,401,404
```

For a larger group, use the mixed-version player test. It starts a disposable
offline server and assigns protocols in rotation. It adds one player every
250 ms until the requested count is reached, up to 200. The run stops adding
players on a client failure or if the machine has less than 2 GiB free.

```sh
node tests/harness/bin/multiplayer.js --task group --players 10
```

Every client must load terrain, see every test account on its tab list and
receive the first player's chat message. They then stay for 20 seconds with
keep-alives, and each must disconnect cleanly. Reports include the announced
handshake, stage timings and any translator faults. This measures a gradual
join and idle workload on loopback. It does not measure capacity during
exploration, combat or world generation.

Each bot tracks parser errors on its own connection. The 1.8 dropped item stack
is at metadata index 10. For 1.13.1, the bot uses the block and item IDs from
1.13.2 while retaining the [1.13.1 packet format](../steps/notes/s401_404.md).
The block and item indexes are set on the individual bot.

The login probe tests pings and entry into configuration or play against the plugin.
For a shorter join check on 26.2 and 26.3, run `node plugin/check.mjs` from the root. It reads the
supplement packet IDs, completes a compressed login, answers configuration and teleport
packets and checks for a chunk batch. Use `--bot` to add Calcite's 26.4 session bot.

## Behind Velocity

Nobody needs a proxy to use Refract. For those who have a [Velocity](https://papermc.io/software/velocity) in
front of their server, this checks that players on older versions come through it, and that nobody comes in
without it:

```sh
node bin/velocity.js --task <name>
```

It downloads the pinned Velocity from PaperMC once and checks its checksum. Velocity needs Java 25 (`java`, or
`REFRACT_JAVA`). It starts three Velocity in offline mode, and for each version a new Calcite with Refract and
`velocity-forwarding=true`, all on 127.0.0.1 and the task's ports. Each client then tries four ways in:

| Way | 1.13 and newer | 1.8 to 1.12.2 |
|---|---|---|
| Velocity with the server's secret | Plays, and the server's log has the address Velocity forwarded | Velocity itself refuses it |
| Velocity with another secret | Refused: the data isn't signed with the server's secret | Velocity itself refuses it |
| Velocity in `legacy` mode, which signs nothing | Refused: only through the Velocity proxy | Refused: needs 1.13 or newer |
| Straight to the server | Refused: only through the Velocity proxy | Refused: needs 1.13 or newer |

Every refusal by the server must have its message and its line in the log. The player that is let in comes from
127.0.0.2 and the proxy from 127.0.0.1, so the address in the server's log can only be the one the proxy
forwarded. A client that is still sending as Velocity closes may lose the message to a reset connection. What
Velocity logged that the server answered counts then.

`--clients` and `--stages` choose the versions and what they do once in. `--online-mode` sets `online-mode=true` on
the server, which Calcite ignores behind Velocity. It needs a Calcite with
[#1436](https://github.com/ellipog/calcite/pull/1436): before it, the server closes every older client's
connection without a word.

**A visit through a Velocity in online mode, with two servers behind it:**

```sh
node bin/velocity-play.js --task <name>                  # every version from 1.13 on, about 90 seconds
node bin/velocity-play.js --task <name> --signed         # signed chat, on servers that kept online-mode=true
node bin/velocity-play.js --task <name> --no-pack-url    # without plugin-resource-pack-url
node bin/velocity-play.js --task <name> --own-pack       # both servers have a resource pack that everybody must take
```

A login service of ours stands in for Mojang's, and Velocity asks it (`-Dmojang.sessionserver`). Each player logs in, takes Refract's pack from the server's own address, gets an item whose look is in
the pack, walks and says something. Then `/server second`, where all of it has to work again and nothing may come along, and back, where their things have to be. Both servers must have the UUID of the account
and the address Velocity forwards, and the player the account's skin. A player the service doesn't know is refused by Velocity, and no server hears of them. The bots for 26.2 and newer
can't log in online, so they come through a second Velocity in offline mode.

*Verified end to end* on 23 December 2026 with Velocity 4.4.1 and Calcite 1fe34cec: all 41 versions from 1.13 to 26.4.1. With `--signed` the 37 from 1.13 to 26.1.2: 1.19.3 and newer sign and are heard on both servers,
older ones are told why nobody hears them. With `--own-pack` all 41, and one on 1.16.5 who says no to the pack is sent away.

Mojang's own client goes between two such servers too ([REAL_CLIENTS](REAL_CLIENTS.md#between-two-servers-behind-velocity)). *Verified end to end* on 23 December 2026 on 20 versions from 1.13.2 to 26.4.1
(runs 51199897553, 51202304243 and 51204687047): newer blocks and items had their own look on both servers, before and after each change, and nobody was asked about the pack twice. 1.20.2 loads it again at every
change, without a question. No real account has been behind a Velocity.

**One pack, asked for once.** Velocity remembers the pack a player has and answers for them when the next server offers the same one. So nobody is asked twice, but on 1.20.2, whose game forgets its pack when it changes
server: Velocity lets the server ask again. It then hands the player's answer to the new server and to the old one too, and [step 764_765](../../engine/steps/s764_765/packs.calx) lets that one end quietly.

## Through a restart

```sh
node tests/harness/bin/bots.js restart.js --github                     # every version at once, two restarts
node tests/harness/bin/bots.js restart.js --velocity --github          # the same behind a Velocity, from 1.13 on
node tests/harness/bin/bots.js restart.js --own-pack --github          # on a server that has a resource pack of its own, also with --velocity
node bin/restart.js --task <name> --times 0                            # on Windows: the check alone, without a restart
```

Everyone stands on one server, each with diamonds in their hand, a number of their own, and a pig beside them. Then
somebody types `restart`, and the server goes on in a new process, which knows nothing of what Refract knew. Each player must
be on still, stand where the server has them, on grass, hold their diamonds, and see the pig, their neighbour, and in the
tab list every name once and no other. They walk, say something, and a block changes before them. Then it all happens
once more. The one on 26.4.1 goes through it without a new login. Nobody may be offered a resource pack that their game has, and 1.20.2 must be
([why](ARCHITECTURE.md#the-plugin)). `calx test engine/kept_packs.calx` and `calx test engine/steps/looks_test.calx` have the same without a server, with
packs that change, are refused or are taken away as well.

It takes a Calcite that hands translated players on ([limits](CALCITE_LIMITS.md#what-the-host-controls)). With any other, everybody on an
older version is told to join again, and the check fails.

*Verified end to end* on 23 December 2026 on Linux (run 51236368304), with Calcite as [#1603](https://github.com/ellipog/calcite/pull/1603) has it: all 52 versions from 1.8 to
26.4.1 stayed through both restarts, and only 1.20.2 was offered a pack again. The new process had their connections 0.7 seconds after the command, and the last of
them was in the game again after 1.8.

Behind a Velocity all 41 stayed (run 51236396259). In the run before (51212569396) the one on 1.13.2 was thrown out after the first restart, for a call of 21.9 ms:
the list of recipes, which went out as soon as the game said that it had the pack. That list goes a few steps at a time now, and the dearest call of that moment has 0.5 million
loop turns instead of 1.7 ([the slowest call](#the-slowest-call)).

With `--own-pack` somebody of each version comes first, so that Refract makes one pack out of the server's own and its own for those after them. Nobody who has that
may be offered the server's alone. *Verified end to end* on 23 December 2026 (run 51242438734): all 52 stayed through both restarts, and so did all 41 from 1.13 on
behind a Velocity. Only 1.20.2 was offered a pack again.

## Proving the harness

`npm run selftest` (or `node bin/selftest.js --task <name>`) runs, in order:

| Step | Proves |
|---|---|
| recorded-fixtures | All 16 minecraft-packets versions' recordings pass `validate` (3,358 packets) |
| synth-reproducible | The same seed gives the same synthesized stream, another seed another |
| calcite-backend | Calcite starts with forwarding, holds a direct 26.4.1 client (Calcite's protocol bot) at the `velocity:player_info` query, stops, its process is gone and its folder removed |
| bot-vs-squid | The bot passes every stage but the console's against flying-squid 1.18.2, with a 3 s stay (flying-squid's keep-alives aren't vanilla's) |
| e2e-reports-failure | `e2e` fails, and tears down, when the client can't join: a 26.1 bot on Calcite 26.4.1 without Refract |

Steps that need `$REF` are skipped without it. On the build machine every step passes, in about
45 s.

flying-squid serves only some versions well enough for the whole scenario. 1.18.2 passes every
stage reliably. On 1.20.4, 1.21.1, 1.21.3 and 1.21.4 flying-squid sometimes sends a malformed
`sound_effect` (10 or 11 bytes left over), which the bot rightly reports. On 1.16.5 and older,
flying-squid never confirms window clicks, so `inventory` times out. These are flying-squid's
faults, not the bot's, and they show the bot catching a bad packet by name.

## Which versions the bot can drive

The bot is mineflayer 4.39.1 on minecraft-protocol 1.68.0. Both list the same tested versions,
and **the newest is 26.1 (protocol 775)**:

| Protocol | Game version | | Protocol | Game version |
|---|---|---|---|---|
| 47 | 1.8.8 | | 762 | 1.19.4 |
| 110 | 1.9.4 | | 763 | 1.20.1 |
| 210 | 1.10.2 | | 764 | 1.20.2 |
| 316 | 1.11.2 | | 765 | 1.20.4 |
| 340 | 1.12.2 | | 766 | 1.20.6 |
| 404 | 1.13.2 | | 767 | 1.21.1 |
| 498 | 1.14.4 | | 768 | 1.21.3 |
| 578 | 1.15.2 | | 769 | 1.21.4 |
| 754 | 1.16.5 | | 770 | 1.21.5 |
| 756 | 1.17.1 | | 771 | 1.21.6 |
| 758 | 1.18.2 | | 772 | 1.21.8 |
| 759 | 1.19 | | 773 | 1.21.9 |
| 760 | 1.19.2 | | 774 | 1.21.11 |
| 761 | 1.19.3 | | 775 | 26.1 |

That's 28 of Refract's 52 protocols. minecraft-protocol also lists 1.7, which is below Refract's
range. The bot accepts any protocol minecraft-data has (`--version 1.9`, `1.16.1`, ...), so the
other minor releases may well work, but mineflayer isn't tested on them upstream: a failure there
may be mineflayer's. For **26.2 through 26.4.1 (776 to 779)** the direct runner uses the
[modern protocol client](../../tests/harness/modern-gameplay.md). It runs the same 18 stages
and verifies the handshake on the wire. Calcite's own protocol bot still supplies captures.

## Interactions before movement

Run `node tests/harness/bin/refract-e2e.js --task first-action --clients 47,107,315,404,578,754,768 --dig-first --no-compression`.
This short test tries digging immediately after chunks arrive. It also places a block,
moves the stack, then opens a chest and verifies both player slots using the server's
window contents. An unconfirmed local inventory prediction fails the test. Movement
can still occur automatically, so the s768_769 unit test also checks the exact packet
order after login and respawn. Only full runs can update the chart.

## How long a dig takes

`node tests/harness/bin/dig-speed.js --task dig-speed` lets one bot of each of eleven versions dig at the speed its own game would, by
the block it is shown and what it has been told: a copper chest, which its game digs five times too slowly, a creaking heart, which it digs
five times too fast, and stone. The server's console says whether each block is gone when the bot's game says so. `--players 60`
puts more of them on the server, `--latency 100` makes them late. It prints the ticks with and without the help, how
many packets the help took, how long it took to come, and whether the bot has its own speed back.

On a server with 60 players who all start in the same tick the help came after 55 to 80 ms. It costs two packets a dig, or four with two
effects, and none for a block both sides dig alike. One dig keeps the translator busy for 2 to 11 microseconds in all, in calls that may each take 20 ms. The first dig at a kind of
block takes up to 90,000 loop turns more, to look the block up through the whole chain and in the pack. The player's next ones remember it.

What a player sees is in `tests/harness/scenes/dig-speed.json`, for [Mojang's own client](REAL_CLIENTS.md): the same digs with haste and
mining fatigue of the server's own, under water with and without Aqua Affinity, on a ladder, with another tool halfway, the first hit on a cow after a dig, and an
ordinary block after a dig that was broken off, ended by a change of world, or by death.

### Clicks on mobs

`calx test engine/mob_clicks_test.calx` sends a click on a mob with a stand-in in the hand, and on a mob shown as another, through the real steps, from
1.8 to 1.21.4, and looks for the stack, the sheep's color and the pig's saddle that have to come after it. What a player sees is in
`tests/harness/scenes/mobs.json`, for [Mojang's own client](REAL_CLIENTS.md): thirteen such clicks, each with a picture. Only the client itself shows
why the engine does this, since no bot changes a mob by itself. Seen before and after:

| Version | Run without | Run with | What the game did by itself |
|---|---|---|---|
| 1.8.9, 1.12.2 | 50976351040 | 50978713394 | Dyed the sheep, saddled and named the pig, took the item, made milk and stew, took the mooshroom away |
| 1.15.2 | 50976351040 | 50978713394 | The same, but for the horn and the mooshroom, and took the ingot for the golem |
| 1.16.5 | 50976351040 | 50978713394 | Took the item it fed, or the ingot for the golem, and made milk and stew |

Newer mobs are in `tests/harness/scenes/husbandry.json`: twenty clicks on ones that an older game shows as another. Without this (run 51197815160) wheat
went into a strider and a camel, cod into an armadillo and bones into a fox, a strider gave milk, and an orange dye colored a goat. With it (run 51199490102) all of that is gone on 1.8.9, 1.12.2, 1.15.2, 1.18.2 and 1.20.4, but for the
hearts over the strider on 1.8.9.
The same scene shows what a mob does that comes before its chunk. In runs 51199490102 and 51200592690 the armadillo wasn't there on 1.12.2, and the click went to the ground. The server had sent it before its chunk,
and the client had six mobs in its queue that were gone by then. With `engine/early.calx` (runs 51204926972 and 51204932244) seven mobs wait for their chunk in each game, the armadillo
is there on 1.12.2, and all twenty clicks are right on 1.12.2 and 1.13.2. `calx test engine/early_test.calx` tests who waits and for how long.

The name and the stew stayed even so, because nothing sent afterwards takes them back. Since a trial key is shown as leather and a shelf mushroom
as rabbit hide, both are gone too, with the packs and without (runs 50981907506 and 50982712896).

### Looking through a spyglass

`calx test engine/steps/spyglass_test.calx` has every version up to 1.16.5 look through one in either hand, while others use theirs, while the player flies and while the
server changes the player's speed, and looks at the walking speed the client gets. `holding` does it with bots.
`tests/harness/scenes/spyglass.json` shows what comes of it in [Mojang's own client](REAL_CLIENTS.md): a wall 24 blocks away before, through the spyglass, after it is let go,
with another item in the hand, and twice more in flight. In run 51213634754 the wall fills the view of 1.8.9, 1.12.2, 1.14.4 and 1.16.5 for as long as the
button is down, and at no other time.

### Clicks on a slow connection

`calx test engine/steady_test.calx` sends clicks and the server's answers through the real steps for eight clients from 1.8 to 1.16.5. An answer that says what
the client shows is kept back. One that differs, or crosses a change of the server's own, goes to the client. `calx test tools/datagen/stacksizes.calx` tests the table
of how many of an item go in a slot.

`steady-clicks` measures it with bots. The longest an older picture was seen in one kind of moves, 150 ms apart, in milliseconds:

| Moves | Without, 200 ms there and back: 1.8.9 / 1.12.2 / 1.16.5 | With |
|---|---:|---:|
| one click | 0 | 0 |
| pick up and put down | 527 / 551 / 547 | 0 |
| halves and single items | 741 / 698 / 702 | 0 |
| drag, of which one never began | 341 / 297 / 359 | 0 |
| shift click | 897 / 888 / 1144 | 0 |
| number keys | 898 / 930 / 896 | 0 |
| double click | 373 / 344 / 369 | 0 |
| sorting | 1086 / 1143 / 1045 | 0 |

With 100 ms there and back it was at most 176 ms, and most kinds never did it.

From 1.21.5 on only stand-ins did it, for which there is the kind "sorting stand-ins": six stacks of items these versions lack.
With 200 ms there and back an older picture stood for 1450 ms on 1.21.8 and 1252 ms on 1.21.11 (run 51065827532). With `engine/checksums.calx` none ever does (run 51065081087).
`calx test engine/checksums.calx` compares the checksums with 17 the 26.4.1 jar made, and `calx test engine/steps/stand_in_test.calx` clicks on every item a client
from 1.17.1 to 26.3 has a stand-in for. `tests/harness/scenes/quick-stand-ins.json` shows it in Mojang's own client.

From 1.17 on a filled bundle did it too. `quick-bundles.json` sorts four of them with eight clicks, with 100 ms each way. Without `engine/steps/s777_778/bundles.calx` (run 51073014974) none of 1.18.2,
1.21.1, 1.21.8 and 1.21.11 had all four where they were put: a click was left out, and the next one met a bundle still on the cursor. With it (run 51078332605) all of them do, and every picture
shows what was clicked, and of 1.17.1, 1.20.1, 1.21.4 and 26.3 too (run 51079266426). For bots there is the kind "sorting bundles" in `steady-clicks`: with 200 ms there and back an older picture
stood for 1956 ms on 1.21.8 and 1976 ms on 1.21.1 without it, and none ever does with it.

What a player sees is in `tests/harness/scenes/quick-clicks.json`, for [Mojang's own client](REAL_CLIENTS.md): four stacks sorted with eight clicks, a picture after each,
with 100 ms each way. Without (run 51014371823) the window of 1.8.9 jumped back between the clicks and the dirt ended in the wrong slot, and 1.16.5 swallowed the last click.
With (run 51020248875) every picture of 1.8.9, 1.12.2 and 1.16.5 shows what was clicked, and the server has all four stacks where they were put.

`every-click.json` does the same with shift, the right button, a drag, number keys, a double click and the key to throw, and opens the chest again at the end.
Every picture of 1.8.9, 1.12.2, 1.13.2 and 1.16.5 is right with 100 ms each way (run 51053763559), and of 1.14.4 too (run 51026132501), and the chest looks the same
when it is opened again.

The kind of fault to look for is a click after which the server has just what `guess.calx` says while the game shows something else, because no one tells then. A pumpkin
on 1.9 to 1.12.2 is one: a shift click in the player's own window puts it on their head, and the newest game leaves one without a face in the hotbar. So that click has no guess. `own-window.json`
shift clicks a stack, both pumpkins, a helmet and a shield there: with 100 ms each way every picture of 1.8.9, 1.12.2, 1.13.2 and 1.16.5 is right (run 51050868015).

## Translation audit

Run from `tests/harness` with the same host and bundle as the direct tests.

```sh
npm run e2e -- --task scan --translations --out scan.json
npm run e2e -- --task focus --translations --clients 1.21.10,1.21.1,1.20.4
```

The scan starts a fresh local Calcite server per protocol and checks login, spawn,
chunks, digging and placement, inventory, entities, a chest and logout. It cannot
update the chart. Full 18-stage runs include the same audit. A failed audit blocks
a green join even if the bot reached Play. Encrypted local-session clients through
26.3 also run the audit. Calcite's 26.4 and 26.4.1 session bots have separate
online checks. The direct tests audit both of those releases too.

Inspect `clients[].translations` in the summary or `translations` in each
`report.json`. Counts show what arrived. Issues identify the registry, entry,
field and unresolved value when available. The runner continues through the
matrix and exits nonzero on failure. For example, on the old bundle the 1.21.10
bot loaded chunks while the game rejected seven wolf variants. The audit flags
`minecraft:wolf_sound_variant` with missing fields including `whine_sound`.
Fix the first step where the target format changes and test both sides.

- From 1.16, inspect registry data at Play login. From 1.20.2, collect
  configuration through `finish_configuration` instead. Check registry membership,
  duplicates, missing data, required fields for selected codecs (dimension types
  among them, as the client jars list them), sound names, trim items and armor
  keys. Tests must decline known packs to see the data.
  Inline sound resources can be valid without a matching registry entry.
- Check configuration tag targets against synchronized and built-in registry IDs.
  In Play, check distinct block update states, slot and window items, and spawn
  types. Before 1.14, object and mob spawns use separate ID lists.
  Zero means no such ID was inspected. Valid IDs can still represent the wrong
  object. The gameplay stages check specific outcomes.
- Sound names come from minecraft-data or the supplement. For missing or stale
  lists, regenerate differences with `node bin/sound-deltas.js <root> ...`.
  Each root contains `<release>/generated/reports/registries.json` from vanilla
  data generation. Run `npm test` after regeneration.

This covers the default server data and exercised packets. Custom packs, all
possible item components, every chunk palette and every game interaction remain
outside its coverage.

## Survival gameplay

`refract-e2e` plays in creative on peaceful, where a block breaks on the first click and nothing is
used up. This suite plays in survival on easy and checks after every stage that the client and
the server agree on the whole inventory and on every block the stage touched.

```sh
bash plugin/build.sh
cd tests/harness
npm run survival -- --task <name> --clients 47                  # one client, about two minutes
npm run survival -- --task <name> --clients 1.8.9,26.1 --stages dig,drop
npm run survival -- --task <name> --jobs 4 --out survival.json  # every client the harness can drive
```

[`bots.js`](#a-round-of-bots) builds the plugin, plays a round of it here or on GitHub, and sums it up. Use that unless you want the program itself.

Each client gets its own server with the plugin installed as in "Direct plugin sessions".
`--jobs` runs several servers at once on neighbouring port slots, each with a process of its own, and shares the stages of a version out over them. `--part 2/6` plays one of six machines' share. Mineflayer plays 47 to 775, and the scripted
client of [modern-gameplay.md](../../tests/harness/modern-gameplay.md) plays 776 to 779. This suite is not
part of CI: it needs a Calcite executable and takes about two minutes per client, and six
with the thirteen stages from `storage` on.

### What each stage proves

| Stage | Passes when |
|---|---|
| `dig` | Every block breaks after the time the client itself needs, is gone on the server within 1.2 s and stays gone on the client for a second. Birch and oak logs and planks by hand and every other wood with an iron axe; leaves of every kind, soil, glass, wool and plants by hand; stone and ores with an iron pickaxe. |
| `new-blocks` | Nineteen blocks the client may be shown another for, such as a lantern and an amethyst cluster, are dug as long as the client thinks it takes, which can be one click. Each is gone on both sides within four seconds. So are three in a row, and a lantern the player clicks in passing. |
| `one-click` | The player clicks once on seven small blocks, such as a lantern by hand and with a pickaxe, amethyst, a rod, a candle and bamboo, and stands still. Each is gone on both sides when the server's own time for it is up, no more than 0.6 s later. One the client breaks at that click and the server needs over 1.5 s for is in sight again within 0.6 s. Then three lanterns with a pickaxe, three turtle eggs and three candles, a quarter of a second apart: all go, and none the client has broken is in sight again. Last the button is held at a copper chest, with a golden axe and so much haste that a chest breaks at one click: the client may break it three times at most, and digs at its own speed afterwards. Mojang's own client plays `tests/harness/scenes/one-click.json`, and `button-held.json` for that chest. |
| `block-looks` | Only with `--packs`, and on versions whose pack has blocks. Every state that has its own look, and every real one that lends its own, reaches the client in a chunk as the pack expects. One block for each kind of borrowed state is placed by the player, shows its look, and is gone on both sides within four seconds of the dig the client thinks it takes. Up to 1.18.2 a block the client changed by itself, beside one it placed, is put right. |
| `block-displays` | Only with `--packs`, on 1.14 and newer. One block of each kind that is shown by displays: as many displays as can be seen from the front, from above and from behind, none once it is dug, none from 100 blocks away, and all again after the way back and after a visit to the Nether. A floor of 2,304 such blocks gets at most 1,024 displays or 512 armor stands, and at least nine tenths of them. |
| `stand` | The player walks over fifteen blocks in the floor and into twenty-one in the way, each one a kind the client may have another shape for, with that client's own boxes, and climbs a ladder. The server never puts them back. |
| `walk-through` | The player walks, runs and jumps through what an older game has nothing small and solid for: a lantern, candles, amethyst, a rod, bamboo and a sign on a wall, alone, hanging, in a row, in a narrow passage and under a low ceiling. The server doesn't put them back, but for once under the ceiling, and has them where the client does afterwards. 1.8.9, 1.9.4, 1.12.2, 1.13.2, 1.14.4, 1.15.2, 1.16.5, 1.18.2, 1.19.4, 1.20.1 and 1.21.11 pass it and `stand` (run 51186063751), and six of them with 100 ms there and back (51186069182). The bot for 26.1 and newer knows no walls and skips both. Mojang's own 1.8.9, 1.12.2, 1.14.4 and 1.16.5 play `tests/harness/scenes/small-blocks.json`. |
| `steer-through` | The same on what the player steers, from 1.9 on: a horse, a camel and a pig go over a lantern, candles and amethyst and around what hangs or stands higher, and a boat goes around a lantern over the water. The server doesn't put them back, but for once where there is no room on top of the block, and has them where the client does afterwards. A game that has the block itself is left out, because the bot rides through everything. |
| `refused` | A dig outside the world border leaves the block where it was on both sides. |
| `pickup` | The drop reaches the client as the item the server dropped. The bot walks to it, the pickup animation names the bot, and the stack lands in the server's slot with the right count. A second log joins the first. |
| `drop` | One item and the whole stack with the drop key, the cursor's stack and one of it with a click outside the window, and a stack from outside the hotbar. The server loses exactly that many and the client sees them on the ground. |
| `names` | Fifteen items that shared an ID before 1.13 are the right variant. Custom names, lore and damage arrive in the form that version reads, in the server's colors and styles. A stand-in's name has the color of the real item's rarity. The same item given twice is one stack. |
| `place` | Six blocks are placed, stay for a second, and cost one item each. |
| `fire` | Fire and soul fire go out on both sides, by the click that version makes: up to 1.15.2 on the top face of the block below, from 1.16 on the fire itself. |
| `teleport` | A walking player is teleported six times and stays there. The server refuses none of the moves the client sent before it heard of the teleport. |
| `teleport-kinds` | Moved by a distance, three times at once, to where the player already stands, off a minecart and right after a respawn, on foot at the time where that can be. The server refuses no move, both sides have the player in the same place, and the next two blocks on foot arrive. |
| `newer-texts` | Texts with what came after 1.20.4 in them arrive and leave the player in the game: hovers with a spear and a mace, buttons for a dialog and a plugin, a picture, a head and a key, in chat, in a title, on a sign, as a name and in a dialog. So do four deaths, by a bogged, a parched, a breeze and a creaking, after which the player respawns. |
| `text` | An advancement and seven deaths, alone, by a mob and on the run from one, show no translation key the client's own language file lacks, and no key as plain text. |
| `question` | Up to 1.21.5 a dialog with a text to write, a choice and two buttons is asked in the chat. The bot writes, picks and clicks as a player would, the server hears both in the command the button runs, and words of an older question do nothing. |
| `commands` | The player, an operator by then, types about 95 commands: what one does on an ordinary evening, scoreboards, teams, boss bars, data and ticks, and a mistake in each. Every one is answered, and no answer shows a key as in `text`. |
| `kick` | A second player is kicked, banned while playing and refused at login, and each time told why, without a key as in `text`. |
| `substitute` | An item the client does not have looks the same in a slot, on the ground and after a pickup, merges, and can be placed. |
| `window` | A number key swaps two stacks, and a log becomes four planks in the 2x2 grid. |
| `guesses` | A client up to 1.16.5 shows three wrong stacks before a click, and nothing it sent has told. The answer to a click on one of them puts all of them right. After the other kinds of click, from the left button to a drag, they are right once the player closes the window, and the server has as many items as before. |
| `crossing` | The server changes a stack just as the player clicks it, and the bot hears of it only after the click. Five kinds of click leave client and server with the same stacks. |
| `fast-clicks` | Seven quick clicks, sent without waiting for the server's answers, leave no stack behind on the cursor. Nine tries each with a plain stack, a named one and an item that clients up to 1.21.8 show as another one. The report has how often the cursor changed on the way, and what into. |
| `steady-clicks` | Ten kinds of moves in a chest, 150 ms apart, as a player makes them who sorts it. The report has how often and for how long the client showed an older picture, and the client and the server have the same stacks in the end. Play it with `--latency`. |
| `use` | Bread fills the food bar and one is used up; an axe loses one point for one log. |
| `sneak` | The server and a second client see when the player sneaks and sprints, and when they stop. Sneaking places a block on a crafting table and a chest and opens neither; without it the table opens. The sneak key gets the player off a minecart, a boat and a horse, and they don't sneak afterwards. |
| `fight` | A charged iron sword does 6 damage to a cow and sweeps 1 off the chicken beside it, three times, and the client is told that the cow was hurt. After a zombie's blow both sides have the same health and the player is pushed. A wind charge that hangs in the air flies off when the player hits it, and one that bursts beside them adds the same push to their motion as in the newest game. |
| `blows` | An iron sword out of a jump does 9 damage to a cow, half as much again as from a stand, and a second player sees the stars. A hit at a run throws the animal further. A mace from five blocks up does far more than its own damage, and its owner isn't hurt by the fall. The second player hits the bot, which loses health, is pushed and is told so, and sees it die and come back. |
| `shield` | A shield in the main hand, and one in the off hand, stops a blow from the front while the button is down and none afterwards. A second player sees it raised. An axe knocks it aside for five seconds, and the client is told. On 1.8 the button of the sword does it. |
| `missiles` | An arrow from a drawn bow, one picked up again, a snowball, an egg, an ender pearl, a bottle of experience, a wind charge, a splash and a lingering potion fly for the client and a second player, do what they should and leave the hand. A fishing line hangs on the player, takes hold of a cow and pulls it. |
| `effects` | Every lasting effect, one at a time, shows under its own name with its strength and time and goes when it is cleared. An effect the client lacks doesn't become one that changes how it moves, sees or digs; Darkness as Blindness is meant. An effect without an end doesn't run out. |
| `mob-looks` | Thirteen boats and rafts have their own wood, and one of a wood the client lacks has the wood its boat item gets. 1.8 has only the oak boat. Each points the way it does on the server. On 1.20.6 and 1.21.1 a young dolphin, squid and glow squid and a small and a large salmon have their size, and the young ones grow up. What stands in for a copper golem (1.20.5 to 1.21.8), a shulker (1.8), a resting fox (up to 1.13.2) and a frog of each kind (up to 1.18.2) has its size, seat or colour. |
| `mannequin` | A mannequin with a name, a skin, a sword and a helmet is a player for a client before 1.21.9: with the skin, both things and the name, and a new name when it gets one. It crouches when it is told to. It is hit and loses health. It isn't in the list of players: from 1.19.3 on never, and before that not once the player has looked at it for some seconds. Nothing is left of it when it is gone, and one without a name shows none. What it looks like is in `tests/harness/scenes/mannequins.json`, for [Mojang's own client](REAL_CLIENTS.md). |
| `hidden` | Only when asked for, as it needs the test plugin `shown` on the server: `bash tests/harness/plugins/build.sh shown`, then `--stages hidden --beside build/plugin/shown.calcite`. The plugin leaves another player out of the player's list. They are gone from it, stay in the world, and are seen again after they were far away. Before 1.19.3 that takes an entry in the list for a moment, and the player's own never goes. |
| `lines` | Only when asked for, with the same plugin. It adds two lines to the player's list, each with a place, and then moves the first below the second. The client's own rules put them in that order, above all players. |
| `floating-text` | A text display of two lines reaches 1.19.4 and newer as itself. An older client has an invisible stand for each line, with the line as a name that always shows, at the height 1.19.4 draws it. Other text, text that is too wide, a move, a transformation, a ride and the end of it follow. |
| `displays` | Before 1.19.4 a block display is a stand that wears the block, with the middle where the display has it, also at half the size, moved and turned, and one display carries another. An item display is a dropped item that hovers there. From 1.19.4 on the client has them itself. |
| `click-areas` | An `interaction` takes both mouse buttons wherever the player aims at it: one block, around a barrier (which would take the click if nothing stood out from it), three by three, as big as a player, and the upper one of two flat buttons. Nothing of it is beside it or above it. An ender pearl in the hand stays there. On a display it goes along, and who sits on it is as high as for the server. Before 1.19.4 the bot aims as that game does, at the entities it has. |
| `cushion` | A right click on a cushion sits the player down, for the server and the client, the sneak key gets them up, and a hit breaks it. The bot aims at what its version has there: the cushion, an `interaction`, or before 1.19.4 a falling carpet. Sixteen versions from 1.8.9 to 26.3 pass it with 100 ms there and back too (run 51077940422). |
| `swing` | A second client sees the player's arm move once for a click into the air, a hit, a placed block and a dropped item, and again and again while the player digs. |
| `mob-names` | 21 mobs, from a cow to a frostbite. One the client lacks comes with its real name, and not as a name that always shows. One it has comes without. A name tag wins, before and after the client meets the mob, and the real name returns when it is taken away. A cow named after a zombie is called that on every version. |
| `riders` | A chicken on a pig and a cow in a boat sit where they should as they come into view, and again when they have been away. |
| `vitals` | Health, max health, extra hearts, food, experience, air, armor points and speed are the same on both sides when the player is hurt, fed, given levels, dressed or put under water. |
| `worlds` | Through a Nether portal, an End portal, the credits and a death. After each the client has the place, the bars, the attributes, the effects, the game mode and the items the server has, stands on loaded ground, and the server follows it again. |
| `modes` | Survival, creative, adventure and spectator: the client knows the mode and what it may do, flies where the server lets it, goes through walls as a spectator, and walks on the ground in survival afterwards. |
| `elytra` | From 1.9 on: the server hears that the player glides, lets them without taking a move back, tells the client so, has a rocket used on the way, and hears them land. |
| `bed` | A click on a bed at night lays the player down for both sides. They get up by the button and in the morning, stand where the server has them, and walk on from there. |
| `other-player` | A second player with a sword and a helmet walks, goes far away, dies, goes to the Nether, is a spectator, is invisible, rides a pig and sleeps in a bed, and is back each time. The client has them once, within 0.2 blocks of where the server does, with both things, sitting, lying or invisible while they are and not after, and not at all while they are away. The same after the client's own player was in the Nether and after they died. |
| `own-worlds` | On a server of its own, with two data packs of ours (`lib/data-pack.js`). One has something newer than every older game in each place where an entry can name something, and the player gets in all the same. The other has four worlds: one like the Overworld, one 1,024 blocks high from y -256, one with a roof and without light, and one with the End's sky. In each the player stands where the server has them, on grass, digs a block, places one and walks, and the server follows without a word. Seven items with something of the pack's own, such as a horn with its melody, are moved in creative mode and come back to the server as they were. |
| `scoreboard` | Objectives and teams whose names share their first 16 characters, and score owners that share 40, arrive short enough for a client up to 1.17.1 to read, stay apart, and match between the scores and the teams. A title and a team's prefix keep their colours, and a title that is the name of a block says so in words up to 1.12.2. Removing them works too. |
| `sidebar` | Scores with a name of their own, two of them the same, one of sixty letters and one with a fixed text for its number: the sidebar says so on every version (up to 1.12.2 the longest is cut). Twenty new names for a line change its team and nothing else, and no line is ever missing. The player's own team and the player list stay as they are, and nothing is left when the objective goes. |
| `boss-bar` | Two boss bars with title, fullness, colour and notches, a new title, hidden, shown again and removed. On 1.8 the title and a percentage stand above the hotbar and are still there after five seconds. |
| `protected` | Under spawn protection a block dug by hand, a flower, three flowers in a row and four blocks dug fast are all shown again. Next to the area the same digs go through, and no block comes back for a moment. Up to 1.18.2 both halves of a door are gone again as well, which the bot puts there first, as the game does. On 1.13 to 1.18.2 a fence is as the server has it again too, after a fence and after dirt beside it that the server refused to let the bot place and dig. In creative the dirt is there again within a second. |
| `buckets` | Up to 1.20.4: a water bucket and a boat used 4.75 blocks away, which those games allow and the server doesn't, a lava bucket under spawn protection and an empty one on water two deep there, and one of three bottles on water 4.75 blocks away. The bot changes its own block and stacks as the game does, and gets all of it back. Water poured near by stays without a flicker, and the bucket is empty. The scene `bucket-too-far.json` does the same in Mojang's own clients. |
| `stonecutter` | Eleven blocks are cut into everything their list offers, and each row makes what it shows. That covers blocks other blocks are shown as, and blocks the client lacks: those must make something, and it may look different from the row. The result can be taken. Before 1.14 the rows are stacks in a chest. |
| `storage` | Eleven blocks that store, from a chest to an ender chest, a hopper, a dropper and a copper chest, open in the right window with their items. In each a stack is taken, halved, shared out one by one, shift-clicked both ways, swapped with a number key, dragged and collected with a double click. After every click both sides have the same in every slot, and nothing is lost or doubled as it closes. |
| `crafting` | Eleven recipes in the 2x2 grid and a crafting table, by click and by shift click: the result shows and is what the server makes, also for one a client up to 1.11.2 doesn't know or knows from its own time only. Forty logs become 160 planks in one shift click. A grid that is full when the window closes comes back. |
| `recipe-book` | On 1.12 to 1.21.1: the player learns a recipe and forgets it again, with the note where vanilla shows one. A click on it, and one with shift, fills the 2x2 grid, a crafting table, a furnace, a blast furnace or a smoker with the right items, and the result can be taken. The same recipe again adds one to each slot, and another one puts the first back. The 1.12.0 bot works out the moves itself, as that client does. With too little the client shows what is missing. The server keeps that the book is open and that it shows only what can be made. |
| `furnaces` | A furnace, a blast furnace and a smoker take food and fuel by shift click, show fire and progress as the server has them, and give the result. |
| `brewing` | A stand takes blaze powder and wart, shows its fuel and time, and turns water into awkward potions. 1.8 has no fuel slot. |
| `anvil` | A sword is renamed and a pickaxe mended for the levels the window asks. An axe with a colored name that just lies in it is not offered as renamed. An item the client is shown as another one costs nothing as it is, takes a new name and loses it again, and stays the item it is. What lies in it comes back as it closes. |
| `enchanting` | With fifteen shelves the table makes three offers, the hint of the third is what the sword gets, and it costs three levels. |
| `beacon` | One iron pays for speed, and on four levels for regeneration or a stronger speed too, on the server and in the window when it is opened again. |
| `trading` | A villager's four offers show with the right items. Choosing one puts the payment in, and a click and a shift click on the result pay the right price. |
| `riding` | From the saddle, a horse's window takes its armor, and a donkey's, a mule's and a llama's chest give their stone. A camel's opens. A nautilus's opens with the sneak key held, and its saddle comes off and goes on again. Up to 1.13.2 the title is the mount's name. |
| `lectern` | The page turns and the book can be taken. A client before 1.14 gets the book to read, and can open a chest right after. |
| `workshop` | A grindstone, loom and cartography table do their work in the client's own window or a stand-in, or keep nothing. A crafter shows its preview and switches a slot off, and a stand-in switches it by the same clicks. A chest on a jukebox opens. |
| `smithing` | A sword becomes netherite by clicks, an iron chestplate gets a trim by shift clicks, number keys put things in and take them out, and what does not belong in the table comes back. Before 1.19.4 it is a hopper with a pane, and clicks on the pane do nothing. |
| `closing` | A window closed by the player, a chest or a full crafting table that breaks, a player taken far away, a second window straight after the first and a death: the stack on the cursor is never lost or doubled. 105 windows in a row open. |
| `holding` | Items used by holding the button and letting go, with a second client watching: a spyglass, goat horn, spear and shield are in use for as long as the button is down, and up to 1.16.5 the spyglass zooms for just as long, a trident flies when it is let go, a crossbow loads and shoots, a bundle empties by one or by all (`tests/harness/scenes/bundles-used.json` has Mojang's own 1.8.9, 1.12.2, 1.16.5 and 1.20.4 do it, run 51201075242), a brush uncovers a diamond. A stab with a spear does 3 damage, a charge at a run hurts, and the client is neither slowed for it nor told that it is hurt itself (1.9 to 1.21.10). The bot repeats a use as Mojang's client does for an item it doesn't know as held, every fourth of its ticks. |
| `operator` | A second player joins, is made an operator, loses it, and joins again as an operator. Each time the client can read the whole tree of commands: every argument is one its version has, and 1.19.3 to 26.3 know every registry the tree makes them look up. An advancement is completed and `/time` works. 1.8 to 1.12.2 have no tree and complete `/tim`. |
| `border` | The world border grows at 20 blocks a second for the client too, from where the server has it, and so it does for a second player who joins on the way. Both warn as many seconds ahead as the server is set to. |
| `map` | A map drawn over 29 kinds of ground, one for each color a map got since 1.12 and three older ones. Every pixel has a color the client's own game knows, and the server's where it does: an older client stops at an unknown one, and the map stays blank. |
| `explorer-map` | Maps to seven kinds of place, from a monument to an abandoned camp. The goal is marked where the server has it, with the client's own mark or a cross, and no item names a mark the client can't read. |
| `sounds` | A note block, a cherry door, an armadillo that eats and a vault, played by name, and a cow and a sniffer that are hurt: the client hears the sound itself if it has it, by number or by name, else the nearest, and nothing for the vault. A pressure plate under a cow is as loud and as high as on 26.4.1. Stopping a sound reaches it with the name and source it knows. |
| `own-sounds` | Lightning, silent and not, an item and experience that are picked up, and a helmet of the player's, one of another player's and the player's pickaxe that break; then the player puts down planks and glass, uses a comparator, a hoe, a shovel, an axe on a log, a stick on a block and a button, lights a campfire, shears a hive, puts on a helmet and eats an apple: an older client is told what its game doesn't play by itself, once, and a newer one isn't. |
| `pockets` | Armor and the off hand by click, shift click and the swap key; a shield, which 1.8 moves as the sword it shows, since it has no off hand; dragging, collecting and throwing in the player's own window; items picked up with a chest open and with a full inventory. |
| `stacks` | Sixteen stacks with all they carry: an enchanted, named and worn sword, a filled shulker box and bundle, potions, tipped arrows, books, trimmed armor, rockets, a loaded crossbow, netherite, a mace, wind charges and a goat horn. Each is taken, put down, shift-clicked, swapped with number keys and the off hand, split, dragged, collected with a double click, thrown out and picked up. The server's stack is the same afterwards to the last component. The report counts the clicks the server had to correct. |
| `wearing` | Copper and netherite armor, a turtle helmet, elytra, trimmed and dyed armor, heads and a shield go on with the use button, by hand and with a shift click, and come off again. A helmet used with another one on changes places with it. A second client sees each of them on the player as it should, and sees them gone. |
| `bundle` | A bundle in the player's own window takes in stone and logs with the button the client's version has for it, gives them back on a right click, also from the cursor, changes round with a stack from 1.17 on, and keeps what it holds as it is moved. |
| `shelves` | Books go into all six spots of a chiselled bookshelf and out again, six kinds of item into a decorated pot that is then broken, and stacks are swapped on the three spots of a shelf, one at a time and all at once with power. On a version without the block the bot uses the item in hand as well, as that game does. Nothing is lost, doubled, thrown or eaten. After each swap a client without shelves is shown what lies there now (`engine/steps/s777_778/shelves.calx`): each thing in its place from 1.19.4 on, as many as there are before, and none once the shelf is gone. |
| `used-once` | 28 blocks that an older client has as another one are clicked with a pearl, a lava or water bucket, a snowball, a bow or food in the hand: once as a click that ends there, and once as the older game does it, which goes on and uses the item too. The player and the block are the same afterwards. Where a block takes no click, the item works. The same with a pearl in the other hand, and with mobs that take an item: an allay, an axolotl, a tadpole, a goat and a happy ghast. |
| `creative` | A creative player moves stacks with a model, a stack size, colors, data of a plugin's own and more, and splits one. The server has them afterwards exactly as they were. Up to 1.20.4 the player also takes a sword with sharpness 1000 from a saved hotbar, and stays. |
| `pick-block` | Up to 1.21.3: a creative player middle clicks on eight newer blocks, among them a slab, a wall and a chest, which the game answers by putting the stand-in in the hotbar. The server has the real block there, and the client shows it as it shows any other of that kind. A second click on the same block takes the first one in hand and leaves the other slot empty. The stand-in itself, taken out of the creative window, stays what it is. Mojang's own client plays `tests/harness/scenes/pick-block.json`. |
| `hoard` | A double chest of full shulker boxes with 27 more in the inventory opens five times in a row with every box in it. The player takes one out by hand, one with a shift click and one with a number key, and moves one in creative mode there and back: each is the same box with the same things in it. Then an ender chest of full boxes, a full box opened with boxes in the inventory, a hopper that fills an open chest, and a full box picked up from the ground. |
| `signs` | A minecart with TNT on a powered rail is lit, and the client hears of it by the number its own game knows, so that the cart flashes. A nautilus is fed a pufferfish, and the client shows hearts or smoke, also where the nautilus is a squid. |
| `husbandry` | Twenty newer mobs are fed, caught in a bucket, milked, saddled, dressed, sheared and hit, on every version by the mob it shows for them, and the server does what it does for a player of its own version. Over each that falls in love the client shows hearts. What the game takes for food, such as wheat for a strider shown as a cow, is still in the hand. |
| `by-hand` | An armor stand is dressed with a helmet, a chestplate and a sword, loses the helmet to a click on its head, and falls after two hits. A compass goes into an item frame, is turned, and comes out before the frame does. A cow is put on a lead, tied to a fence and let go, and gets a name from a tag. Each click has the place on the thing it hit, as that version's own client sends it. |
| `there-and-back` | The player is teleported 400 blocks away and back, for 50 ms to 1.5 s each time, with six cows at both places. The cows are there again each time, and so is another player who goes away and comes back. Up to 1.13.2 no mob comes before the chunk it is in (`engine/early.calx`), and no chunk with a mob in it comes twice. The report has how many the server sent early on newer versions. |
| `mounts` | Horse, camel, pig, strider, boat, raft, minecart, happy ghast and nautilus: got on with a right click, ridden ahead by that version's own rules, and got off with the sneak key. The distance is the one the game's formulas give, and server and client have the mount in the same place. On 1.8 a horse and a camel also go where the player looks, the horse jumps as high as its jump strength says, and the camel dashes. Where the server moves the mount, the row says how long after the key the client sees it move. |
| `long-ride` | Only when asked for (`--stages long-ride`), as it takes over a minute. A player rides on with one key held for longer than the server's idle limit, on a mount the server moves: a horse on 1.8, a strider on newer games. They are still there after it. |

A stage fails with the exact difference, and every fault the plugin logged during it is a failure too.
Then the failed stages run once more with the plugin's [packet trace](DEBUG.md#the-trace) on, under
`traced` in the report. The verdict stays the first run's.

A stage in which one packet took Refract longer than Calcite's 20 ms fails too, also when all else was right. The player lost the
connection, and Calcite counts processor time, so a busy machine is no excuse. The run with the trace then has a second for
each packet, and the log names the largest packets of the stage (`overBudget` in the report). `xlate --times`
([README](../../tools/xlate/README.md)) says what each packet takes.

### Reading the report

`--out` gets one entry per client, and each client's folder under `--log-dir` has the same as
`report.json` beside the server log and the bot's packets.

| Status | Meaning |
|---|---|
| `pass` | No difference. |
| `fail` | `problems` lists each difference, with the last packets about it as `evidence` where they help. |
| `known` | Every difference is covered by an entry in [known.js](../../tests/harness/lib/survival/known.js). The run still succeeds, unless `--strict` is given. |
| `fixed` | The stage passed although `known.js` expects a fault. Remove the entry. |
| `unseen` | The stage passed, but it has a known race that only shows sometimes. This is not proof of a fix. |
| `skipped` | The stage has nothing to test for this version. |

The summary's `overview` turns this round: for each problem the protocols that have it, the translation
keys per protocol, how often `fast-clicks` lost, and the stale entries.

`advice` holds what is worth knowing and does not fail. If the server's console took over half a second
to answer, it says so: the machine was busy, and a failure in that stage counts only if it repeats when
the client runs alone.

`rejoined` says why a stage began on a new connection: the client had not come back to an empty start,
or had been kicked, during the stage before. `connections` has the plugin's debug summary of each
connection.

Add an entry to `known.js` only for a fault that is understood and reported. Its `matches` covers that
fault and nothing else, and `remove` says when to take it out. An entry whose fault did not show is
printed as `STALE`, also when the stage still fails for another reason. Never widen a check, or a
`matches`, to turn a failure green.

### Playing with the resource packs

`--packs` turns Refract's resource packs on for every version that has one. The player says yes, and
the stages start once the pack is loaded: the blocks and items with a look of their own are then
other ones to the game, so digging, placing and moving them is worth a second run. `block-looks` goes through the blocks.

### Playing with latency

`--budget <ms>` lowers the time the server lets the plugin take for one packet, which is 20 ms on a normal server. With 5
a packet that is slow here fails the run, before it throws out a player on a slower machine. A server built from a Calcite with
[#1465](https://github.com/ellipog/calcite/pull/1465) says which packet it was, for whom and how large, and the harness adds the name of an older client's.

`--latency <ms>` puts a relay with that round trip between the client and the server. It is for
`fast-clicks`, where a late answer can overtake the next click, and `teleport`, where moves are still on
their way:

```sh
npm run survival -- --task <name> --clients 754 --stages fast-clicks --latency 200 --click-gap 200
npm run survival -- --task <name> --clients 47 --stages teleport --latency 100
```

Until the fix of 2026-12-21 the first left a ghost stack on the cursor in six to nine tries out of nine
on 1.8.9 to 1.16.5, and the default (no latency, 30 ms between clicks) in three to seven.
`--click-tries` sets the number of tries. Judge a change to clicks by the first command, and by `steady-clicks` with 100 and 200 ms: no older picture may show at all.

### Commands of other plugins

`--beside` puts other plugins on the server. `tests/harness/plugins/commands` is one with a command for every argument Calcite lets
a plugin use, and for six registries, one of them its own. Every player gets those commands, not only an operator:

```sh
bash tests/harness/plugins/build.sh commands
npm run survival -- --task <name> --beside ../../build/plugin/shop.calcite --clients 754,774 --stages operator
```

### Adding a stage

1. Write `lib/survival/stages/<name>.js` with a default export and add it to `stages/index.js`:

   ```js
   export default {
     name: 'place',
     timeoutMs: 60000,
     async run (ctx) {
       const pos = at(2, 0, 0)
       ctx.touch(pos, 'dirt')
       await ctx.give(36, 'dirt', 5)
       await ctx.client.place({ ...pos, y: pos.y - 1 }, 1)
       if (!await ctx.until(() => ctx.server.hasBlock(pos, 'dirt'), 1000)) ctx.problem('the server never placed it')
       return { shown: ctx.client.block(pos)?.name }
     }
   }
   ```

2. It starts with the bot at `HOME` on clear grass, an empty inventory, no entities near and hotbar slot
   0 held. It may leave any mess.
3. `ctx.problem(text)` records a fault and goes on, so one run shows all of them. Throw only when the
   rest of the stage makes no sense. `ctx.advise(text)` records without failing.
   A stage that names `dataPacks` finds those on its server. Put it in `ALONE` in `lib/survival/parts.js` as well, so that no other stage plays there.
4. `ctx.server` ([server.js](../../tests/harness/lib/survival/server.js)) reads and changes the server
   through its console and never looks at the client. `ctx.client` is what the client has, in server
   coordinates. Both drivers have the same methods, so add a new one to both.
5. The comparison runs by itself afterwards, over the inventory and every block given to `ctx.touch`,
   `ctx.put` or `ctx.give`. Call `ctx.compare()` for one in the middle. Outside the suite, use `compareState` from
   [compare.js](../../tests/harness/lib/survival/compare.js).
6. Logic that needs no server gets a test in `test/survival.test.js`, which CI runs.

### Working on the suite from another branch

Several branches can add stages at once if each keeps to its own file:

- **A new stage** is one new file and one line in `stages/index.js`. The order there is the order they run in;
  put yours last unless it needs another place. Helpers only your stage uses stay in its file.
  [player.js](../../tests/harness/lib/survival/player.js) presses keys, rides, reads the server's flags of the player, brings a second client to watch and listens to what the client gets. A change to
  `context.js`, `server.js`, `run.js`, `compare.js` or a driver reaches every stage, so make it a commit
  of its own and run the whole suite on 47, 404, 754, 775 and 779.
- **A fault you find and don't fix** gets an entry in `known.js` with the exact protocol range you saw it in, and a
  few lines in [the suite's requests](requests/harness-survival.md) with the packets.
- **A fault you fix**: run its stage with the plugin you built, on every version in the entry's range. The report
  says `fixed` and prints the entry as `STALE`. Remove the entry and its request in the pull request that
  has the fix, and run the stage once more: it must say `pass`. An entry with `race: true` never
  says `fixed`; its `remove` names the command that decides. If the fix covers a part of the range,
  narrow `from` and `to` and leave the rest.
- **Try your stage on an unfixed plugin too.** `--plugin` takes any bundle. A stage that
  passes both with and without the fix proves nothing.
- **Watch the machine.** `--jobs 2` beside other work. A failure that only shows on a busy machine is
  a lead: run that client alone before you write it down.

### What it can't show

- **The client is a bot.** Digging, dropping and clicking send the packets that version's own client sends, in
  its order, but the timing is Node's. What the real client predicts is written out for the
  drop key, for window clicks (mineflayer shows a click of 1.16.5 and older only after the server has
  answered it) and for blocks dug by 1.19 and newer, which come back when the server acknowledges the
  dig without breaking the block. Everything else it might do on its own is not covered.
- **Dig times** are mineflayer's, from the block *this client shows*. A substitute that is softer than the
  real block is dug too fast, as a player would. For 776 to 779 the time comes from
  vanilla's formula and the block data in `data/supplement`.
- **Walking** is mineflayer's physics up to 775 and straight steps after that. Whether an item is picked up depends
  on it a little: the bot tries three times.
- **After a respawn** mineflayer answers the teleport late and moves twice in one tick, which the
  server kicks for from 1.21.2. The driver drops the second move, as a real client never sends it.
- **1.21.3's answer to a teleport** is the move and then the confirmation, the other way round from every other
  version. mineflayer does not know that, so the driver turns them.
- **Text** can be checked against a language file only up to 775. For 776 to 779 only a key sent as plain text is found.
- **Races.** A clean `fast-clicks` run without latency does not prove there is no race.
- **Mob spawning, random ticks, time and weather are off,** so the ground stays as each stage left it.
- One player, one flat world. Bows, looks, sounds and windows two players share are not covered.

## Drag and drop, and the resource packs

```sh
node tests/harness/bin/textures.js --task <name>
node tests/harness/bin/textures.js --task <name> --clients none --fetch none
```

The second command runs the first part alone, in about two minutes: a Calcite server nobody has set up starts once
and stops, `refract.calcite` goes into its `plugins/`, and it starts again. Then a bot of each of the 52
protocols joins. `server.properties` holds only what a test can't do without (the port, this machine alone, no
login with Mojang), and `calcite.properties` is Calcite's own and must be the same afterwards. A version that has a
pack must be offered it on the address the bot joined on and get the right file. The others must be asked
nothing. The server is stopped before it has run for three minutes, because Calcite then counts it as a live
one. It shows that the packs reach the players, not how they look: that takes the [real client](REAL_CLIENTS.md).

Two more players, on 1.16.5 and 1.20.1, never answer the offer. Refract holds the world back for 30 seconds and must then let them in without a
pack. All others answer as a game does, here and in the tests of a restart and an update.

```sh
gh workflow run real-client.yml -f versions=none -f bots='textures.js --restarts 1.8.9,1.16.5,1.21.4 --fresh none --clients none --fetch none'
```

`--restarts` joins one server five times with each version: as it starts, after a `restart` with nobody on, after one with
players on, after a `restart transfer` with older players on, and after a stop and a start in the same folder. Each time
each version must be offered its pack and get it, and the textures may be fetched only the first time. On Linux and macOS
all three restarts must be hot: a new process takes over the packs from the old one, which must not take them with it as
it ends. The players on 1.16.5 and 1.20.1 must be told to join again, or stay on with a Calcite that [hands them on](#through-a-restart),
and the one on 26.4.1 must stay on. Calcite doesn't
restart in place on Windows. It tells the players to join again and ends, and the test starts it again, as a host's start
script or service does. Hence the run on Linux, in the [real client workflow](REAL_CLIENTS.md).

`--sounds 1.12.2,1.16.5,1.20.4 --fresh none --clients none --fetch none --no-asked` is about [the newer sounds](LEGACY_TEXTURES.md#the-newer-sounds), in about a minute. A player of each version comes to a new server, which fetches the
recordings from Mojang and makes the pack while they are there, and then they come back: to take it, to say no, to lose it on the way, after the server was stopped and started, and with `newer_sounds` off.
Each time it looks at which packs they are offered, at the SHA-1 of every recording in them, and at the name by which they are told to play a sound their game lacks. The report says how long the pack took and how many
calls Calcite dropped. In every other test the newer sounds are off, unless the server is one nobody has set up: each version that joins costs Mojang up to 5 MB.

`--update-from <refract.calcite>` starts a server with an older Refract, waits until that one has made its packs, stops it, puts the new file in its place and starts it again. The bots must get
their packs, and the report says how many files were kept, made and deleted. A pack that is still right must be kept as it is, none may be missing, and none that nothing uses may be left. It does so a second time with
what the owner allowed the older version written down in `capabilities.toml`, and that time it doesn't wait for the older version's packs.
From 0.2.0 to `main` of 22 December, where #348 had changed every pack, 30 were made and the 30 old ones deleted. From a file to the same one all 30 were kept (both run 51075412340, on Linux).

`--slow-answer 1.8.9,1.12.2,1.16.5,1.20.1` gives the server a resource pack of its own, and the bots take 35 seconds to say yes to
it. The server waits for that before it lets them in, and a game leaves that hears nothing for 30 seconds, so the longest
silence each bot met is measured.

```sh
gh workflow run real-client.yml -f versions=none -f bots='own-pack.js --clients 1.20.4,1.21.1 --files 100,40000'
```

`own-pack.js` starts a server with a resource pack of its own, of so many files, and lets a player join. It prints how long Refract looked into that pack, in how many calls, and how long
the longest took. That one ran on a machine of GitHub's, so it says little about a slower one, but shows when a call grows with the owner's pack.
On 1.20.2 and older it waits until the two packs are one. `none` among the numbers of files is a server without a pack of its own, which shows what of it is the join itself.

```sh
gh workflow run real-client.yml -f versions=none -f bots='joined-load.js --sizes 1,5,10,15'
```

`joined-load.js` is about what one pack of the two costs a server, for packs of so many megabytes: how long making it takes, and what 48 players who fetch it at once do to the server's ticks,
to its memory and to somebody who joins meanwhile. Run it on GitHub's machines.

`--empty`, `--busy` and `--tight` are the first start as an owner may meet it. With the first, nobody joins until the server
has stood empty for a minute and paused, and then for 15 seconds more. With the second, the machine has eight times as many
programs as cores running from before the start until the packs are ready, which is when Calcite may drop calls of the plugin that
take too long. With the third, the plugin has 1 ms of a tick instead of 10, as if the server were ten times as slow. The report says how many calls Calcite dropped and how long the slowest took. Then the versions named join one after another, and each must be offered its pack and get it.
`--early` has the players named join at once while the packs are made, with Mojang's file handed out late on purpose: everyone must wait for
their pack and get it, and not wait where they can't be made. Where it takes half a minute they must be let in with the usual stand-ins after ten seconds, be offered the pack in the world once it is there, and then
see the block before them and the item in the hand change. The server gives the plugin 10 ms for a packet here, half the usual, so a slow one throws the player out and fails the run.
`--busy` loads every core, so run it in the workflow and never on a machine someone is using.

The other parts let the plugin fetch its textures from servers that get it wrong, join with bots that accept,
decline, lose or ignore the pack, try the message on 1.8 (`lib/textures-asked.js`), where five players click in it as a game
does, the server is started again, and they come back, and join a server that has a pack of its own: there Refract's must come beneath it from
1.20.3 on and not at all up to 1.20.2. The server's changes a stand-in and a block there, and only what
stands on those may lose its look. The same again with a pack that can't be read, which must leave every stand-in. [LEGACY_TEXTURES.md](LEGACY_TEXTURES.md) says what they showed.

## On a processor without AVX2

Calcite's Legacy build is for these, and Refract has to run on it ([why it does](BUILDING.md#build)). On Linux, qemu takes the place of such a processor. This starts the harness's
servers as a Nehalem of 2008, which has neither AVX nor AVX2:

```sh
sudo apt-get install -y qemu-user
cat > as-older.sh <<'END'
#!/usr/bin/env bash
echo 'crash-guard=false' >> calcite.properties
if [ -d plugins ]; then printf '[plugins.refract]\ntick-budget-ms = 2000\nframe-budget-ms = 2000\n' > plugins/capabilities.toml; fi
exec qemu-x86_64 -cpu Nehalem /path/to/legacy/calcite "$@"
END
chmod +x as-older.sh
REFRACT_CALCITE="$PWD/as-older.sh" node tests/harness/bin/refract-e2e.js --task older --plugin build/plugin/refract.calcite --clients 1.8.9,1.12.2,1.16.5,1.21.4 --at-once 4 --timeout 180000
```

The Legacy build is `calcite-linux-x64-v2.tar.gz` of a Calcite release. The crash guard is off because it runs the server as a second process, which would be on the machine's own processor. The
budgets are wide because everything takes longer in qemu. `textures.js --task fresh` works the same way, and then only says that `calcite.properties` changed, which the script does.

*Verified end to end* on `nightly-2026-12-22` (run 51193835073): 1.8.9, 1.12.2, 1.16.5 and 1.21.4 each played a whole session, the packs were made, and 1.16.5 and 1.21.4 wore them. The same source at Calx's
own level ended that server as it started. [A release](BUILDING.md#a-release) counts the AVX instructions in both libraries.

## World gallery

Run from the repo root with `REFRACT_CALCITE` set to a compatible development
server executable. The arguments are the packaged plugin, output directory,
port slot and optional list of protocols or release names.

```sh
node tests/harness/bin/gallery.js build/refract.calcite build/gallery 149
node tests/harness/bin/gallery.js build/refract.calcite build/gallery-focus 150 779 1.20.2 1.10.2 47
```

The runner starts a temporary flat Calcite world on loopback in offline mode.
Only this disposable world gets the placement commands and test game rules.
One client per selected protocol joins the same world in sequence. With no
filter the runner uses all 52 release protocols. Patch releases sharing a
protocol share a probe.

The landing pad is at 256, -41, 256. The upper level has 48 glass pens with
the passive mob registry plus bats, striders, villagers and wandering traders.
Below it, 1,311 block types sit in glass cases at Y -56 in registry order,
37 per row from west to east. The 68 biome swatches extend through the
legacy 2D sampling height. The coordinate lists are in
[gallery.js](../../tests/harness/lib/gallery.js).

`summary.json` records missing samples, distinct names, non-air samples seen as
air and server translation faults. Each `<protocol>.json` records the observed
names by source name in the gallery stage. A missing column, unrecognised ID,
absent resident, changed native name, failed bot stage or translator fault
fails the run. For 1.10, the reader supplies names for block IDs 213–217 and
living entity 102 absent from minecraft-data. The lookup uses the received ID.

A successful run proves delivery and decoding. Several old clients display
one substitute for many newer blocks or creatures. A change between air and
a non-air sample fails the gallery, including cave air and void air. This
samples one placement per block type, without exercising every property,
mob behaviour, item, rendering path or interaction. For inventory and block changes also run the translation
audit above. Online authentication is tested separately.

## Block state and inventory sweeps

From the repository root, build the release translator and send a distinct
block update for every state in the server registry.

```sh
calx build --release tools/xlate/xlate.calx -o build/xlate
node tests/harness/bin/block-states.js build/xlate
node tests/harness/bin/items.js build/xlate
node tests/harness/bin/texts.js build/xlate
```

On Windows use `build/xlate.exe` throughout. Append release names or
protocol IDs to limit the sweep. Each state has its own X coordinate so the
reader can detect dropped, duplicated and reordered updates. The test checks
packet framing, target registry membership and preservation of air versus
non-air. It also compares block names where available, stair and slab geometry,
door halves, beds, gate and trapdoor position, mounted controls, pillar axes,
spike orientation and waterlogging where the destination encodes it. Numeric
door halves are checked separately. The upper half holds hinge and power,
the lower half holds facing and open. The native protocol provides a control. Older clients can receive
extra block entity packets, which are excluded from the one-update count.
Use the world gallery to exercise actual chunk delivery and the translation
audit to check inventory and interactions. A valid state ID alone cannot
prove a matching shape, appearance or behaviour.

The inventory sweep sends a `set_slot` for each non-air server item. It checks
the decoded packet boundary, window, slot, count, target registry and shared
names, including numeric variants. It also checks selected substitutes such
as explorer maps, coloured cushions and spawn eggs. These are plain stacks.
"Every item" below sends them with components and back again. Use actions need
separate gameplay tests.

The text sweep sends every translation key of the newest version as a chat message with two arguments. It
reads what arrives against the client's own language file from minecraft-data, and fails if the client
would show a key or nothing at all. 26.x has no language file there, so for those it says so and checks no keys. It says nothing
about whether a sentence reads well.

Then it sends each text of `lib/text-cases.js`, with every kind of hover, click, picture and content a text can have, in each place of
`lib/text-places.js`, every packet field of 26.4.1 that holds a text. It fails if anything arrives that the client's game would refuse.
From 1.20.3 on a refused text costs the player the connection. No bot notices that by itself, so `lib/strict-text.js` knows
what each version reads. It was held to the games themselves: `tools/texts` asks thirteen of them about the same texts. The bots of every
other suite read all they are sent with it as well, and fail with "a text the game refuses".

Clients up to 1.15.2 make up an attribute their game doesn't have for that mob, fail on it, and lose the rest of the packet, such as
how many hearts a horse has. `lib/strict-attributes.js` knows which mob has which, and every bot fails with "an attribute the game
makes up".

```sh
node tests/harness/bin/texts.js build/xlate                      # every client, half a minute
node tests/harness/bin/texts.js build/xlate 1.20.6 1.21.10
node tests/harness/bin/texts.js build/xlate 767 --dump dumped     # and writes what arrived, for tools/texts/ask.mjs
```

What a player sees of it is in `tests/harness/scenes/newer-texts.json`, and of the answers to commands and of names from the language file in
`tests/harness/scenes/command-answers.json`, for [Mojang's own client](REAL_CLIENTS.md).

What a client is told its game has is unit-tested through the whole chain (`engine/steps/features_test.calx`). What becomes of a client that isn't
told is in `tests/harness/scenes/pale-garden.json`, for [Mojang's own client](REAL_CLIENTS.md) 1.21.3.

The tag sweep sends the tags of the committed 26.4.1 capture to every client from 1.13 on and
looks for what a real client needs of them. From 1.16.2 to 1.18.1 a client disconnects with
"Incomplete server tags" when a tag its own code names is missing. No packet schema knows those
names and no bot asks for them, so this went unseen until Mojang's own 1.16.5 client was run. They are in
`tests/harness/lib/required-tags.json`, read from the client jars. The sweep also checks
that tags hold IDs the client has, and the members of some that a newer version renamed, dropped or cut down.

Every tag of the server was compared with the client's own once, on all 43 versions (1.13 to 26.4). What a player
notices of the differences is in the sweep: `dirt`, which decides whether a flower is planted at once, the blocks that are heard
when walking through them, and the lamp that stands in for copper bulbs and was dug with their tools. The rest are the server's own newer
rules, which it goes by whatever the client believes, or tags only a server reads. What planting looks and sounds like is in
`tests/harness/scenes/planting.json`, for [Mojang's own client](REAL_CLIENTS.md).

```sh
node tests/harness/bin/tags.js build/xlate
node tests/harness/bin/tags.js build/xlate 754 1.17.1
```

The statistics sweep sends a count for everything 26.4.1 counts, 10,145 things and each count another number, to every client. A client
keeps one count for each thing, the last it gets, so the count of a newer block under its stand-in's name would hide the
stand-in's own. Until 22 December 2026 that happened from 1.13 to 1.21.10: a player with 5,000 oak planks and 3 of pale oak could read either.
The sweep fails when a client is told a count twice, under another thing's name, or not at all though it has the thing.
What the client lacks is left out (`engine/types/stats.calx`). Before 1.13 the variants of a block are one count, and the sweep sees
only that none comes twice; the sum is unit-tested in `engine/steps/s340_393/entry_test.calx`.

```sh
node tests/harness/bin/statistics.js build/xlate
node tests/harness/bin/statistics.js build/xlate 1.16.5 1.20.4
```

The command sweep sends every argument a command of 26.4.1 can have to every client from 1.13 on: all 63 parsers with each form
of what follows them, with and without suggestions, at the end of a command and before another word. It reads the result as
strictly as the game does (`lib/survival/command-tree.js`). A client that meets a parser it lacks, or from 1.19.3 to 26.3 a
registry it lacks, gives up on every command and may leave the server. A registry can be a plugin's own, so one that nobody
knows of is among them: it may cost that argument its help while typing, and nothing else. The sweep prints what each version
gets another parser for.

```sh
node tests/harness/bin/commands.js build/xlate
node tests/harness/bin/commands.js build/xlate 754 1.21.11
```

These sweeps run on Linux in CI, and so do the next two.

The gallery additionally checks the expected ghast model, spikes and pillars,
all dynamic biome names and selected substitutions in fixed biome registries.
These tests do not compare pixels or collision boxes.

#### What a game takes for granted

A packet can be read without a fault and still be about something the client doesn't have. Until December 2026 a brewing stand told clients of 26.2 and
older of a third and a fourth number, where their window has two: the game took them out of a list and failed. The bots took any number.
What a failure costs depends on the game. From 1.21.2 on it closes the connection. Up to 1.21.1 the packet is lost and the player stays: 1.20.5 to 1.21.1 would leave only if the
server's login asked for it (`strictErrorHandling`), and Refract says no. Read in the code of each game from 1.14 on, and *seen* on 26.2 and 1.21.1.

`lib/strict-state.js` remembers what a client was told, by the rules of Mojang's own, and every bot fails with "something the
game fails on" when

- a window gets a stack or a number for a place it lacks,
- an entity gets a value of another kind than it keeps there, or one past its last,
- something that isn't alive swings, picks something up or has attributes,
- a boss bar or a waypoint changes that isn't there,
- an objective is made twice, or a player leaves a team without being on it.

## Every item

`item-table.js` sends every item of 26.4.1 to every older client and back, through the whole chain in both
directions: as it is, and with each component that changes what it is or does (`lib/item-cases.js`), with the
values the game itself gives them. It runs two processes at a time, four in CI (`--jobs`), and takes about a
minute there. While you work, name the versions you changed and leave the rest to CI.

```sh
node tests/harness/bin/item-table.js build/xlate                                # every client, counts per version
node tests/harness/bin/item-table.js build/xlate 1.8.9 1.20.4 --variants "plain,in a box" --out build/items.json
node tests/harness/bin/item-table.js build/xlate 1.8.9 1.20.4 --check           # fails when docs/ITEMS.md says something else of these
node tests/harness/bin/item-table.js build/xlate --write                        # and docs/ITEMS.md
```

For each stack it reads the client's packet with that version's schema, and looks for:

- **broken**: `failed`, `unreadable`, `unknown` (air, or an ID the client lacks), `count`, `text`;
- **`unread`**: an attribute modifier that a game up to 1.15.2 passes over, or has no word for (the variant `each modifier` has
  every attribute);
- **a stand-in unlike the real item**: `kind`, `places` (a block for an item or the reverse), `held back` (up to 1.12.2,
  a block that game won't put down everywhere the real one can go: `NEEDS` in `lib/item-kinds.js`), `use`, `stack`,
  `wear`, `made of`, and `language` for a name the client has a word for but gets in English;
- **something else in a box than in the hand**: `inside`. The variant `in a box` sends every item once more, 27 to a closed
  shulker box. From 1.11 on each has to be there under an ID that game's own list has (`data/registries/item.txt`), and be the
  same item with the same name as the client gets for the plain stack. Boxes and bundles of the other variants are read too;
- **something changed on the way back**: the stack goes back in a creative slot, written as the game writes it,
  and has to be the one the server sent: `lost`, `changed`, `added`, `other item`, `other count`.

What the items are comes from `lib/item-facts.json`, read from the item reports and tags of the server jar with
`bin/item-facts.js <generated folder>`, and from the lists of kinds in `lib/item-kinds.js`.

[docs/ITEMS.md](../ITEMS.md) is the result, and CI fails when it no longer fits what the engine does. A change
that is meant to change stand-ins or components runs `--write` and commits the document, so the pull
request shows what players of each version get instead. A stand-in nothing can be done about gets its reason in
`lib/item-reasons.js`; the others say "Open".

`stand-ins.js` is shorter: what each block and item is shown as on each version, without a judgement. Before a
change to the [mapping rules](MAPPINGS.md) take the list, and after it compare. What it prints belongs in the
pull request, and every line of it needs a look: a rule for one material can move another.

```sh
node tests/harness/bin/stand-ins.js build/xlate --out build/before.json
node tests/harness/bin/stand-ins.js build/xlate-new --compare build/before.json
```

This is a schema check. It doesn't show what the game does with a stack, and only sends it back the creative
way: clicks, drops and books are the survival suite's.

## Every entity

`entities.js` sends the spawn of every entity type of 26.4.1, every value of all its data and what it can wear to every
older client, and reads what arrives as that client's own entity. It takes about 25 seconds.

```sh
node tests/harness/bin/entities.js build/xlate            # writes docs/ENTITIES.md
node tests/harness/bin/entities.js build/xlate --check    # what CI runs
node tests/harness/bin/entities.js build/xlate --json build/entities.json
```

[docs/ENTITIES.md](../ENTITIES.md) is the result: what each entity is shown as, whether the stand-in has its size, whether it gets
the real name, and which looks and behaviour are lost. The check fails when the page no longer fits what the engine does, and
when a client would get data at an index or of a type its own entity doesn't have. The game fails on both, and from 1.21.2 on
that ends the connection ([why](#what-a-game-takes-for-granted)). The few such cases that are right are in `KNOWN` in `lib/entity-looks.js`, each with its reason.

`lib/entity-looks.js` also says what each field shows a player. A new version's field in neither of its lists stops the
script until it gets a place. A change that is meant to change a stand-in runs the script and commits the page.

This is a schema check. It can't see whether a value that arrives means the same to the client: 1.10.2 has a horse's
flags in other bits, and the page says nothing about that. Nor does it know what anything looks like.

## Every sound

`sounds.js` sends each sound of 26.4.1 to every older client, once as to a player who took the pack with [the newer sounds](LEGACY_TEXTURES.md#the-newer-sounds) and once as to one who didn't, and
reads what arrives by that game's own list.

```sh
node tests/harness/bin/sounds.js build/xlate            # writes docs/SOUNDS.md
node tests/harness/bin/sounds.js build/xlate --check    # what CI runs
```

[docs/SOUNDS.md](../SOUNDS.md) is the result. The check fails when the page is out of date, when a client hears something else, or
nothing, for a sound whose recordings it has, when it is told a sound it doesn't know, and when it hears the click of a button for
anything else. It fails too when a client with the pack isn't told to play a sound the pack has by its name there. Which recordings are the same comes from the rules ([MAPPINGS.md](MAPPINGS.md#sounds)), not from the engine's tables.

It also fails if a client isn't told to play a sound as loud and as high as `engine/gen/loudness.calx` says. That table has what the games' own lists of sounds differ by (`tools/textures/loudness.js`),
and `packs.yml` compares it with Mojang's on `main` and every night. How loud a game really is nobody has measured: it says in its log what it plays, not how loud.

For much of what happens in the world the server only names an event, and the game does the rest. `engine/world_events.calx` tells an older game what it
doesn't know. Each such event goes to every client too, and the check fails unless it hears the same as for the sound by itself, and gets the particles or the older event that belong to it.
`tests/harness/lib/world-events.js` has the first version of every event, read in the games' own code, and why some are left out. `tests/harness/scenes/world-events.json` with `pack=sounds`
plays six of them in Mojang's own game.

A block that breaks is such an event too. The check breaks the first and the last state of each kind of block in `engine/gen/breaks.calx` for every client. Who has the pack must get the
block's own sound and pieces of the very block the event would have shown, and who doesn't must get the event. `tests/harness/scenes/broken-blocks.json` with `pack=sounds` breaks five of them
in Mojang's own game, the first one by the event, to compare the pieces.

Up to 1.20.2 a game shows one cloud for every explosion and plays one sound, or none up to 1.14.4, and up to 1.21.8 it doesn't know the smoke of the blocks. `engine/explosions.calx` tells it all three. The
check lets TNT, a small explosion, wind charges, a mace and a silent explosion go off for every client, with the pack and without. It fails unless each hears and sees what it does for that sound and that
particle alone, with as much smoke as there were blocks (`tests/harness/lib/explosions.js`). `tests/harness/scenes/explosions-heard.json` with `pack=sounds` has five of them in Mojang's own game.

Today's server leaves three things to the game that older games leave to the server: thunder, up to 1.16.5, the sound of gear that breaks, up to 1.13.2, and on 1.8 the pop of an item that is picked up and the ring of experience. `engine/unheard.calx` tells those games. The check
lets lightning strike, silent and not, and gives a cow every status there is for gear that breaks. It fails unless each client hears just what it hears when the sound comes by itself, and a newer
one nothing (`tests/harness/lib/unheard.js`). The stage `own-sounds` does the same with a server, and `tests/harness/scenes/lightning.json` and `picked-up.json` in Mojang's own game.

It also leaves a player's own hands to their game, which 1.8 leaves to the server: a block put down, a button, a comparator, a hoe, a shovel. `engine/own_hands.calx` sees in the server's answer to a use what the
hand did. That takes a server that answers, so the check only looks whether every state of those blocks is in the engine's table, and the stage `own-sounds` does the rest. `tests/harness/scenes/own-hands.json`
is for Mojang's own 1.8.9; of its steps only the axe on a log is for 1.12.2, whose game plays the others by itself.

A few sounds have changed sides the other way: today's server tells everybody of flint and steel, shears on a hive, armor that is put on and a saddle on a pig, which older games play by themselves, so their player heard each twice. And since
26.4 the player's own game burps after a meal, which up to 26.3 waits for the server. `engine/played.calx` keeps back the one and adds the other. The check here only compares its numbers with the newest game's lists of sounds, items and food;
the stage `own-sounds` and `tests/harness/scenes/own-items.json` do the rest. Where `"times": 1` stands in a scene, Mojang's own game must play that sound once and not twice.
1.9.4 fails there at the helmet: its own game plays that twice, and played it three times before.

This is a schema check. Nobody has listened to every stand-in.

What a game makes of it, the game says itself: `tests/harness/scenes/all-sounds.json` in [a real client's run](REAL_CLIENTS.md#scenes)
has the server play every sound and reads in the game's log which recording it played. It fails when the table has a sound as right
and the game says otherwise.

## The slowest call

Calcite ends a player's connection when the plugin takes more than 20 ms of processor time, or 20 million loop turns, for one
packet. `slowest.js` sends each client version what a large server has: a join with 120 biomes of a data pack, 200 players with
skins, 1,000 commands of plugins, a double chest and an inventory of full shulker boxes, a hall of signs, every statistic, and so
on (`lib/large-server.js`). Then the player clicks a full box and a full book, hands them back in creative mode and closes a book
with 100 pages, each in that version's own format (`lib/large-client.js`). First come the calls of the login itself, which
build the player's translator, on a server with compression and on one without. A player whose game takes the pack with the newer textures gets
the whole join after their answer. Last, a player with the pack from 1.19.4 on sprints
through a town in which one block in eight is a newer one with displays over it (`lib/town.js`). A tick of that has a limit too, 20,000 turns. It prints the slowest packet of each version and fails when one is over its limit.

```sh
calx build --release --fuel tools/xlate/xlate.calx -o build/xlate
node tests/harness/bin/slowest.js build/xlate               # every version, ten seconds
node tests/harness/bin/slowest.js build/xlate --all 1.8.9   # every case of one version
node tests/harness/bin/slowest.js build/xlate --ms 1.8.9    # in milliseconds, on a machine with nothing else to do
```

It goes by loop turns, which are the same on every machine, so it runs in `ci`. A million of them take 0.5 to 1.7 ms on the
machine the limits were set on, depending on the work. The limit is 4 million for a packet, a fifth of Calcite's own, and 1.6
million for one that comes many times a minute. A call of the login has 1.6 million: every player needs it, and nobody gets in without. What follows the answer about the
pack has 0.7, as after a restart many give it at once. What a player sends stays below 0.9 million. What is over it and known to be is in `KNOWN` with a limit of its own. Add a case when you find
something else that grows with a server's age, its players or its plugins.

On some versions it also watches the memory. A player's heap gives nothing back until the player leaves, so a buffer that grows bit by
bit leaves holes behind that nothing else fits in. The player gets 160 new chunks and a cow with each, and loses what lies 40 chunks behind, inside a heap like the one Calcite gives
(`xlate --memory`), and the heap may not take more than 1 MiB from the 40th chunk to the 160th. `KEEPS GROWING` means that something large is
made without the room it needs: use `Writer.room` for it.
The same walk says what a chunk takes: at most 234,000 turns up to 1.15.2 and 49,000 from 1.16 on, with a limit a little above. With many
players on a server most of the time goes there ([how to write such a loop](STEPS.md#what-comes-many-times)).

## An evening with many players

`evening.js` answers what many older players cost a server: its memory, its processor time and Refract's part of every tick. It starts a
server with a world the game made and a village in it. Players of the versions people use build and dig, open chests, fight a zombie, walk
and fly over new land, go to the Nether, leave and come back, all with ordinary packets. They look at little of what they are sent, so this
is no test of what a player sees: that is what the [survival suite](#survival-gameplay) is for.

```sh
node tests/harness/bin/evening.js --task <name> --players 7 --minutes 4 --stay 90 --rest 15             # does the tool itself still work
node tests/harness/bin/evening.js --task <name> --players 20 --minutes 4                                # what older players cost
node tests/harness/bin/evening.js --task <name> --players 20 --minutes 4 --clients 26.4.1 --no-plugin   # the same evening without Refract
```

**Numbers come from GitHub's machines**, never from a computer somebody works on. Several programs go in one run, each on a machine of its
own, and an evening of 4 minutes is done in ten:

```sh
evening="evening.js --players 20 --minutes 4"
gh workflow run real-client.yml --ref <branch> -f versions=none -f bots="$evening;$evening --perf 60;$evening --clients 26.4.1 --no-plugin"
node tests/harness/bin/wait.js <run>
```

The players run on the same machine as the server, which has 4 processors, so they slow it down as well. The report says how long each of
the server's threads ran and how long it waited for a processor, for each tick. Don't take the numbers for those of a server of your own.

**GitHub's machines are not alike**: the same code took a third more on one than on another. So whether a change helps is only seen on one
machine. `evening-pair.js` plays with two builds in turn, before, after, after, before. A build is a file, or the number of a run whose build it fetches:

```sh
gh workflow run real-client.yml --ref <branch> -f versions=none -f bots="evening-pair.js --before <run> --after <run>"
```

| Option | What it is for |
|---|---|
| `--perf 60` | Looks for so many seconds at what the server spends its time on, with Linux's `perf`: `perf.txt` in the run's file has the share of every function. |
| `--steady 8` | Fails with `KEEPS GROWING` if the server has over 8 MiB more for each player in the last quarter than in the second. Every night does it with 20 players and with `--town`. A server that kept growing had 12 MiB more and up, a sound one 3 at most. With fewer than 20 the usual evening is no use for it: the land they load is still 11 to 16 MiB a player in that time. [What makes a player's heap grow](CALCITE_LIMITS.md#what-the-host-controls). |
| `--town` | Not the usual evening: everybody takes the pack with the newer textures and runs through a town of newer blocks. From 1.14 on the nearest of them have displays or armor stands over their stand-ins. |
| `--at-once` | Everybody joins in the same second, as after a restart. |
| `--record` | Keeps what the server sent the first 26.4.1 player, for `weigh.js` and `xlate`. Such a file has the game's world in it: never put it in the repository or in an artifact. |
| `--weigh` | Sends that through the translator for each older version, in a heap like the one Calcite gives a player: what the heap holds, how long a packet takes, and which were the largest and the dearest. `weigh.js` does the same with a file you kept. |
| `--crowd 18` | With `--weigh`: among so many players who get each packet in turn, so that little is still in the processor's cache. With `--perf` also function by function. |
| `--count 1.8.9` | With `--weigh`: the instructions of each function, counted by valgrind, which are the same every time. |

### What older players cost

*Measured* on 23 December 2026 on GitHub's machines with 4 processors, the players on the same machine. Everybody builds, digs, fights and flies
over new land all the time, which is more than on most evenings.

| Who plays | The server's memory | A tick | Refract in it |
|---|---|---|---|
| 20 of seven versions, 1.8.9 to 26.4.1 (runs 51243068002 and 51252742885) | 1.03 to 1.08 GB, level from the second minute on | 47 to 85 ms | 8.6 to 18.5 ms |
| 20 on 26.4.1 without Refract (51211061129) | 0.84 GB, level | 34 ms | |
| 50 of seven versions (51252768981) | 1.5 GB | 124 ms | 29 ms |
| 50 on 26.4.1 without Refract (51252768981) | 1.1 GB | 96 ms | |
| 20 on 1.16.5 to 1.20.1 in a town of displays and armor stands (51252742885) | 0.54 GB, level | 18 ms | 5.7 ms |

- **Memory**: what Refract keeps of a player is 16 MiB on 1.8.9, 15 on 1.12.2, 12 on 1.16.5, 11 on 1.20.1, 9 on 1.21.1, 6 on 1.21.8 and 1 on 26.3
  (`--weigh`). It is given back when they leave.
- **Time**: 0.3 to 0.9 ms of each tick for a player, most of it for chunks. A machine like this one is full with 20 such players also without Refract.
- **More than 20 ms in one call** costs a player the connection. It happened 10 times in 63 evenings with 197 million calls, always with a chunk
  ([what is known](ROADMAP.md#remaining-work)).

## The meaning of every field

`semantics.js` sends every value of every field of every packet through one step at a time, both ways, and compares what each
side means by it with the tables in `data/semantics` ([tools/semantics](../../tools/semantics/README.md)). It finds enums and IDs that
are passed on by number, fields that don't arrive, and packets a step makes up.

```sh
node tests/harness/bin/semantics.js                        # all 51 steps, about a minute with four jobs
node tests/harness/bin/semantics.js 404 --packet boss_bar  # one step, by its lower protocol
```

It is a tool for the person who works on a step, not a check. Many of its lines are right: the values are made up, so handlers refuse
some, and a changed number is often the point of the step. Read the ones about your packet.

## What the games themselves read

`every-value.js` makes a packet for each value a server of 26.4.1 can send: every number of every registry and enum, in every packet, item
component, entity field, particle, recipe and block entity. With them goes every text of `text-cases.js` as a chat message, and one without a style, an empty one,
a list and all of them in one in every place a text can stand (`text-places.js`). It sends them through Refract, and then the code of each older game, taken from
Mojang's jar, reads what comes out. A client that refuses a packet closes the connection, so each complaint is a player thrown out.

```sh
node tests/harness/bin/every-value.js build/xlate                                    # all 51 games
node tests/harness/bin/every-value.js build/xlate 1.20.4 --packet '^sound' --games ~/games    # one game and some packets
```

It needs Java 25 and, for the packets of a login, Calcite. The games are fetched from Mojang into a folder that is deleted again, or kept in
`--games`; they may not go in the repository, a cache or an artifact. In a folder that is kept, a game that got the same packets before isn't asked again, and what it said then counts: after a change in one step only the
games that get something else are started. The join is kept there too, for the same Calcite, as no two are alike. Two games with all 66,000 packets took 71 seconds and then 16 (23 December). `--packet '^none$'` looks at the join alone. It runs every night and in the round before a release. To run it for a branch, on three machines:

```sh
gh workflow run reads.yml --ref <branch>
```

With `--shown build/plugin/shown.calcite` (`bash tests/harness/plugins/build.sh shown`) the player who joins is then shown everything that test plugin has:
holograms, figures, displays, sidebars, a team, lines in the player list, bars, blocks, a border, a dialog and a camera, as plugins
show them through Calcite. `/see alone` in it leaves everybody out of the player's list, for the stage `hidden`, and `/see below` moves a line, for `lines`. With `--packs mine,newer` the server has two data packs of ours (`lib/data-pack.js`): `mine` with worlds, biomes, enchantments,
paintings, songs and trims of its own, all of which the player sees, and `newer` with something no older game has in every place where an entry can name something. The nightly run does both. That part also fails when a client is given an entity ID it already has for another entity
(`lib/entity-ids.js`), as the new one takes the other's place.

A value counts when 26.4.1's own code reads it. One it takes for another value isn't something a server sends, and is left out, and so is what the rules in
`lib/every-value.js` say no server does, such as a recipe that makes air.

Mojang published no names for the code from before 1.14.4. `tools/texts/java/Unnamed.java` knows the few classes it takes by what is in them: the list of
the states of a connection, the two directions, and what starts the game's registries. It asks for a packet by its number, as the game does.

**What it doesn't show:** whether the value means the same after the way down, only that the game can read it; and
two values that only go wrong together. What Refract drops because it couldn't read it shows as a fault of its own.

### What the server reads of the older games

`--up` goes the other way: every value a player of an older game can send, in play and from 1.20.2 on while the server configures them, first read by that game's own
code, then sent up through Refract and read by 26.4.1's. A server that can't read a packet closes the connection, and one Refract drops is a click that never happened.

```sh
node tests/harness/bin/every-value.js build/xlate --up --games ~/games                             # all 51 games, 4 minutes
node tests/harness/bin/every-value.js build/xlate 1.12.2 --up --packet set_creative_slot --games ~/games
```

Most of it is what a player in creative mode has in hand, as the server takes such a stack as it is sent (`lib/creative-stacks.js`): every stack a server can send
back again, what the game's own list has, a picked block with what is in it, and what players make by command and keep in a saved hotbar, such as a sword with
sharpness 1000. Up to 1.12.2 a book, a name on the anvil or a command block goes through a plugin channel
(`lib/channels.js`), and every game says there who it is and which mods it has. A click in a dialog comes from there too. What a player writes is short, long and in letters of more than a byte. `NEVER` in `lib/every-value.js` has what the game's server reads and
no player sends, each with the reason.

It leaves out the login, which Calcite reads itself, and what only moves the connection on (`ONCE`).

### What the bots' schema has wrong

`--own` turns it round, and has each game read what is made from the schema the bots have of it. That is how the
[mistakes in minecraft-data](#known-faults-in-the-libraries) were found.

## Placing and using every block

The survival suite plays with chosen blocks. This one goes through all of them: players of an old version
place every item that places a block (on the ground, on two walls, under a ceiling, on itself and at their
feet) and click every block with an empty hand and with the items that do something to it. A 26.4.1 client
looks on and says what became of the blocks, and that is compared with the same clicks by a 26.4.1 player.

Each click goes where that version's own client would send it: along the line from the eye to the first outline
it meets, with the outlines of the blocks it is shown. Those come from Mojang's servers
([tools/blocks](../../tools/blocks/README.md)) and are not in the repository.

```sh
cd tests/harness
# What 26.4.1 does. Twice, so what depends on chance is known and left out.
node bin/block-use.js --task <name> --facts <folders> --reference <file> --clients 26.4.1
node bin/block-use.js --task <name> --facts <folders> --reference <file> --clients 26.4.1
node bin/block-use.js --task <name> --facts <folders> --reference <file> --clients 1.8.9,1.12.2,1.16.5
```

Thirty players (`--players 30`) take about twenty minutes for the first reference, and five to ten for each run after, which only
tries what did something. A state is told as if the player looked east, since the same block may stand on another side of the
player from run to run.

`--what place`, `water`, `hand` or `tools` plays one part, and `--only <regex>` some blocks. With `--trace` every
player's packets are in the log folder. The bots don't guess
ahead as a client does. Instead each click is checked for the server's word on the two places a client may have
changed by itself, and a click without it is a block that stays wrong.

A case that differs is played once more at the end, by at most eight players, and told only if it differs again: when the machine stands still
for some seconds, a hundred answers come too late. `<protocol>-once.json` in the log folder has those that differed only the first time. The same
case there in every run is worth a look.

What is left out, as it isn't a fault: a second click that meets another side of the block just placed, because the
stand-in has another form there (the log says how many), where a dragon egg jumps to, how old a fire is and where it goes on to, what lies around from the click before, the light a daylight
detector measures and the age a vine starts with. A block an old client can't point at at all, such as water, is
only told if a click does something to it on 26.4.1. Water plants before 1.13 and fire before 1.16 are not clicked: those clients have nothing there to aim at. TNT
doesn't go off in these runs, or it would take the blocks of the players beside it.

## Real-client checks

[Real clients in CI](REAL_CLIENTS.md) runs Mojang's own client for any version, unattended, and gives
you its log and screenshots. What follows is an older check by hand.

On 2026-12-21 a signed-in Modrinth account reached multiplayer on Vanilla 26.3
and Fabric 26.2, 1.21.10 and 1.21.1 against a local development Calcite 26.4.1
server using the earlier `plugins/+raw_packets/` layout. Online mode and secure profiles
were enabled. These were join checks. The 18 gameplay stages use bots.

To reproduce, launch one profile at a time against the loopback server, check
the game reaches multiplayer, inspect the client log for registry and decoder
errors and confirm continued presence with `list` before quitting. A server
login message alone can precede a client rejection. Keep account details and
client logs out of the repository.

The original bundle failed the audit on all five control protocols (777, 773,
767, 765 and 760) despite passing their eight bot stages. The corrected bundle
passed the scan on all 52 protocols. A concurrent encrypted run lost protocol
774 during configuration and recorded a host fault. The isolated runs passed all
318 checks each with compression enabled and disabled. Retain failed attempts when investigating intermittent timeouts.

## Online login

```sh
node tests/harness/bin/online.js --calcite <exe> --plugin refract.calcite
```

This joins one server in online mode with every version from 1.8 to 26.3, once with a session that isn't valid and once with one that is. A valid one has to reach play under the UUID the
session service gave, load ground, chat and leave. The other has to be turned away before it has a profile. The session service is a stand-in on the same machine, so no account is needed. 26.4 and 26.4.1
speak the server's own login: `upstream/check-online.mjs` alone tests those two as well, but it needs Calcite's sources (`--calcite-src`).

With `--secure-chat` the server asks for signed chat, as it does by default. Each version below 26.2 joins once and says something: from 1.19.3 on it has to come through, and through 1.19.2 the server has to
tell the player why it doesn't. With `--any-chat` the server doesn't ask for it, as the README tells an owner to set it. What each version says has to come through then, and the
server's log has to mark it `[Not Secure]` through 1.19.2 and no later.

`--every-way` does all three, one after the other, in two minutes and a half on GitHub. That is what runs every night and in the round before a release. For a branch: `node tests/harness/bin/bots.js online.js --every-way --github --machines 1`. The last line says how long Refract's slowest
call took. All versions join the same server, one after the other. With four servers side by side, each still making its packs, the first login on one took 20.8 ms where Calcite allows 20, and the
player was thrown out (run 51072922504).

## What can't be tested automatically

- **Real accounts.** `upstream/check-online.mjs` uses a local session service. Its
  responses do not establish that a real Mojang account can join. With `--secure-chat` it also has a chat key for each
  bot, made for the run, and the server asks for signed chat as it does by default.
- **What a real client does with a packet.** `validate` checks layout; the bot checks what
  mineflayer understands. Neither renders the world, plays sounds, runs the client's own
  prediction or checks that a translated block looks right. Rendering, particles, sounds,
  animations, the tab list's looks and the like need a person with the real client.
- **Packets the scenario never causes**: combat with mobs, vehicles, villagers, books, signs being
  edited, scoreboards, other players, portals walked through and most of the rest. They're covered by
  `validate` on fixtures only.
- **Semantics of synthesized packets.** They're structurally valid and semantically random.
- **mineflayer's own limits.** Its physics and movement are close to vanilla's, not identical; a
  movement check that depends on exact client physics may pass or fail for mineflayer's reasons.

## Known faults in the libraries

**minecraft-data gives these fields another form than the game does.** `CORRECTIONS` in `lib/versions.js` and the code above it put them right for the
harness and its bots. The supplement of 26.2 to 26.4.1 was made from minecraft-data and has the same ones. Another tool that
reads either has them wrong, and until 22 December 2026 the bots had most of them wrong too: what they said of these fields before that proves nothing.

| Versions | Field | minecraft-data | The game |
|---|---|---|---|
| 1.17 to 1.18.2 | `sculk_vibration_signal.destination` | For the names `block` and `entityId` | For `minecraft:block` and `minecraft:entity` |
| 1.19 to 1.20.2 | The vibration particle on its way to an entity | Three varints: the entity, its eye height, the destination | A varint and a float: the entity and the height |
| 1.19 | The variants of cats, frogs and paintings in entity metadata | Missing, so nothing after them can be read | A varint |
| 1.19 to 1.21.8 | `optional_global_pos` in entity metadata | A name | The dimension's name and a position |
| 1.20.3, 1.20.4 | A particle in entity metadata | Only its kind | The kind and what belongs to it, such as a block |
| 1.20.3, 1.20.4 | `explosion.sound` | A number | A name, and a range if it has one |
| 1.20.3, 1.20.4 | `positionType` of the vibration particle | A name | A number |
| 1.20.5 to 1.21.1 | `potion_contents.customName` | There | Came with 1.21.2 |
| 1.20.5 to 1.21.1 | `declare_recipes`, the type | Has `crafting_special_banneraddpattern`, so each type after it is one too high | Hasn't |
| 1.20.5, 1.20.6 | `wolf_variant` and `painting_variant` in entity metadata | The number and one, or the variant written out after 0 | The number |
| 1.20.5 to 1.21.1 | `food.effects[].effect` | The effect's number | The number, and then how strong and how long it is and how it shows |
| 1.20.5 to 1.21.1 | `food.usingConvertsTo` | A slot | Came with 1.21, with a flag in front |
| 1.20.5 to 1.21.1 | An instrument written out | `useDuration` is a float, with a description at the end | A varint, and no description |
| 1.20.5 to 1.21.3 | A trim material written out | No `itemModelIndex` | A float after `ingredientId` |
| 1.20.5 to 1.21.1 | The same, `overrideArmorAssets[].key` | A name | A number |
| 1.20.5 to 1.21.4 | `can_place_on` and `can_break`: the least and the most a property may be | Texts | Each has a flag in front |
| 1.21, 1.21.1 | `title` and `author` of a painting variant written out in entity metadata | There | Came with 1.21.2 |
| 1.21 to 26.4.1 | `width` and `height` of a painting variant written out in entity metadata | Four bytes | A varint |
| 1.21.2, 1.21.3 | `custom_model_data` | The lists of 1.21.4 | One number |
| 1.21.2, 1.21.3 | `explosion.playerKnockback` | Floats | Doubles |
| 1.21.2 to 26.4.1 | `move_minecart.steps[]`: the position and the movement | Floats | Doubles |
| 1.21.2 to 26.4.1 | `move_minecart.steps[]`: `yaw` and `pitch` | A float | A byte |
| 1.21.11 | `chat_command_signed.checksum`, from the client | A signed byte, so a bot that signs falls silent at the first one above 127 | An unsigned one, as in the versions around it |
| 1.21.6 to 26.4.1 | `custom_click_action.nbt`, from the client | A flag, and the NBT | Its length in bytes, and the NBT, or a 0 for none |
| 1.21.9 to 26.4.1 | `bees.bees[]` | Begins with the bee's NBT | The number of the entity type comes first |
| 26.1 | `instrument`, `jukebox_playable`, `provides_trim_material`, `damage_type` | A flag in front, and a name without it | No flag |
| 26.1 to 26.4.1 | `damage_resistant`, `provides_banner_patterns`, `blocks_attacks.bypassedBy` | The name of a tag | A set: a tag, or a list of numbers |
| 26.1 to 26.4.1 | `chicken/variant`, `chicken/sound_variant`, `zombie_nautilus/variant` | The number and one, or a name after 0 | The number |
| 26.3 to 26.4.1 | `teleport_randomly` of what eating does | Only the diameter | `directional_particles` after it |


- minecraft-protocol 1.68.0's writer for `registryEntryHolder` skips the 0 byte that marks an
  inline value instead of writing it, into a buffer from `Buffer.allocUnsafe`, so the byte is
  whatever was in memory. The harness serializes into zeroed buffers to stay deterministic. A
  mineflayer client sending such a field would send garbage; no serverbound packet the bot sends
  has one.
- minecraft-protocol gives an unsigned message the salt 1. The game leaves it 0 (1.19), and Velocity ends a 1.19 connection that has a salt and no signature. `correctPackets` in `lib/bot.js` mends it.
- minecraft-protocol opens one chat session for a connection. The game begins a new one on each server a proxy takes it to, and so does `signChat` in `lib/bot.js`.
- flying-squid 1.12.0: see "Proving the harness".
- Calcite's protocol bot says in its comment that its record numbers states as vanilla's
  `ConnectionProtocol` orders them; the records it writes use handshake 0, status 1, login 2,
  configuration 3, play 4. `capture` reads them that way, checked against what each state holds.

## Licences

The harness's direct dependencies are MIT except **minecraft-protocol (BSD-3-Clause)** and
**vec3 (BSD)**. Among indirect ones are Apache-2.0, ISC, BSD-2-Clause, 0BSD, CC0, BlueOak and one
with no licence field (`range`, a flying-squid dependency). All are test-only: none is shipped with
Refract, and none is copied into it. minecraft-packets (MIT) is downloaded into the cache, not
committed. The committed capture is Calcite's output (MIT) on a flat world, and holds no Mojang
assets.

## Recording compatibility

Use a server of the commit in [Building Refract](BUILDING.md), or a newer one.
With the plugin built, the harness dependencies installed, `REF` set and
`REFRACT_CALCITE` pointing to that executable, run the relevant probes.

```sh
node tests/harness/bin/refract-e2e.js --task direct --clients 1.15,1.15.1,1.15.2 --record
node plugin/check.mjs --bot --record
node upstream/check-online.mjs --calcite "$REFRACT_CALCITE" --calcite-src /path/to/calcite-source --record
```

The default direct matrix includes every enabled client through native 26.4.1.
The direct harness records each result, including failures. A join needs login, spawn
and chunks. Play also needs all 18 stages, a clean leave and no server error. The two
specialized suites record their positive results only on a complete successful run.
They cover 26.2 through 26.4.1 joins and 1.8 through 26.4.1 online login respectively.
The latter requires the host-owned legacy login exchange in Calcite #1350.
The online session service runs locally. Runs using `--trusted` or expecting a mismatch
do not certify support. For host debugging with only #1329, use `REFRACT_EXPLICIT_GRANT=1`
without recording results.

Each direct run logs the protocol actually sent in the handshake. A 1.9.1 bot uses
the library's protocol 108 data under `1.9.1-pre2`. A 1.14.2 bot uses the 1.14.1
codec and announces protocol 485. Repeating a client keeps a separate trace for
each attempt. Every attempt has to pass to earn a checkmark in that run.

To import existing direct reports, pass their JSON paths in chronological order to
`node tests/harness/bin/compatibility.js`. Use only runs for this server version.
Reports without a matching `announced` value for each client must be rerun.
New reports record their installation mode. The importer rejects `explicit-grant`
reports. For older reports, verify the install mode before importing.
The column "Mojang's own game" is Mojang's own client. Give the script the `report.json` of a [tour](REAL_CLIENTS.md),
`client-<version>/<version>/refract/report.json` in the run's artifact. Only a tour that passed whole counts, and one that
failed is written down as failed, so wait with a fault that is being mended.
A check mark comes from these records only, never from packet schema checks, a merged step or
the availability of a protocol number.

Commit `docs/compatibility.json`, `assets/compatibility.svg` and `docs/COMPATIBILITY.md`
together with the code. Running `node tests/harness/bin/compatibility.js` without
arguments rebuilds them all. PR and main CI check them against the recorded results
and publish the table in the run summary. CI does not launch a Minecraft server.

### The numbers on that page

Nobody types them. `tests/harness/lib/how-much.js` counts them from what Refract sends by, and reads the rest from the other generated pages. So a
pull request that changes one of these has to run `node tests/harness/bin/compatibility.js` as well, after its own generator, and `ci` says so if it
didn't:

| Column | Counted from |
|---|---|
| Blocks | `engine/mappings/mappings.bin`, and `blocks` in `tools/textures/made.json`: those the pack shows, and those that look right already. 1.8 without the pack, as it is off there |
| Items | "Not in that game" in [ITEMS](../ITEMS.md), and `items` in `made.json` |
| Mobs, sounds | "Itself" in [ENTITIES](../ENTITIES.md), "The same recordings" in [SOUNDS](../SOUNDS.md) |
| Use: blocks | [BLOCKS](../BLOCKS.md), which the same script writes: the shape and hardness of every version's blocks (`tools/blocks/shapes.bin`), what each block goes as (`mappings.bin` and `engine/textures/alike.calx`) and what the pack shows (`engine/gen/looks.bin`) |
| Use: items | "Used alike" in ITEMS |
| Use: windows | The two lists at the top of [WINDOWS](../WINDOWS.md), which are written by hand. ▸ comes from its table of what bots have played |

The same script writes the short table between its two marks in [README](../../README.md#compatibility) and [plugin/README](../../plugin/README.md#what-your-players-see).
A row there stands for a family of versions and has the number of the lowest of them. "Joins and plays" is a check mark only when the bots did all of it and Mojang's own
game was played on every protocol of the family. "Use" is blocks, items and windows together. The picture above it, `assets/compatibility.svg`, is drawn from
the same rows (`lib/compatibility-chart.js`). Look at it about 850 and 340 pixels wide after changing how it is drawn: that is GitHub on a computer and on a phone.

**What works differently** is `docs/what-differs.json`, one line for each thing a player notices: `up_to` is the newest version it goes for, `from` the oldest
if that isn't 1.8, `how` one of `measured`, `read in code` and `its own game`, and `readme` is for the few that the short table has room for. Write `what` as part of a sentence.
A sentence about blocks can name one and what it does, such as `"while": "touch candle"` (the words are in
`tests/harness/lib/block-acts.js`). The script then stops when the tables no longer say so for just those versions.
Who mends something changes or takes out its line in the same pull request and runs the script again. While the last release still has the fault, the line says so:
"with Refract 0.2.0 ...". It goes when the next one is out.
