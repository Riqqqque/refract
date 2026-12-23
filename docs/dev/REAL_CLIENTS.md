# Real clients in CI

The `real-client` workflow starts Mojang's own client on a hidden display, joins a disposable
Calcite server with Refract and plays a scenario or a scene. You get its log and screenshots back.
Use it to see what a player sees, which no bot can tell you.

It is not part of `ci`, and a red run does not block a merge. The [round before a release](#all-52-before-a-release) includes it.

## Ask for a run

From any machine with `gh`, on a branch or on `main`:

```sh
gh workflow run real-client.yml -f versions=1.8.9,1.16.5                      # join, then the survival actions
gh workflow run real-client.yml -f versions=1.8.9 -f ref=steps/my-branch      # with the plugin built from that branch
gh workflow run real-client.yml -f versions=eras -f scenario=tour -f control=false      # a whole visit, on one version of each kind
gh workflow run real-client.yml -f versions=1.8.9 -f control=false -f scene='{"blocks":["leaf_litter","dead_bush"]}'
gh run list -w real-client -L 3
gh run download <run id> -D out        # one folder per version
```

| Input | What it is |
|---|---|
| `versions` | Game versions, separated by commas. `eras` for twelve, one of each kind of client, `all` for the newest of each protocol, 52, `reached` for those [a branch can have changed](#only-what-a-change-reaches), or `none`. |
| `at_once` | How many machines play at the same time, 4 unless you say otherwise. `ci` waits for the same machines, so leave it there when others work: `all` then takes its time and holds up nobody. |
| `per_machine` | `2` lets two versions share a machine, an old and a new one, each with a server and a hidden display of its own. The nightly run and the round before a release do so, because it is quicker for many versions ([CI](CI.md#the-round-before-a-release)). To look at how fast Refract is, leave it at 1. |
| `budget` | With `tour`: a call of Refract that takes more milliseconds than this is a fault. Each report has the slowest call anyway (`profile`). |
| `ref` | The branch, tag or commit to build Refract from. Empty means the branch the workflow runs on. |
| `scenario` | `join`, `survival` or both, `tour` ([below](#the-tour)), `online-chat` or `online-chat-any` ([below](#on-a-server-in-online-mode)), `velocity` ([below](#between-two-servers-behind-velocity)), `restart` ([below](#through-a-restart)), or the path of a scene file on the workflow's branch, such as `tests/harness/scenes/textures.json`. |
| `scene` | A scene as JSON, played instead of the scenario. |
| `together` | `true` to have all of `versions`, two to five, on one server and one machine, in place of the scenario ([below](#several-at-once)). |
| `settings` | Refract's `config.toml`, with `\n` between lines. Empty means debug mode with the packet trace, and without `pack` also `newer_textures = false`, since nobody would answer the game's question then. |
| `latency` | How many milliseconds late each way is. Real players are not on the server's own machine, and some faults only show then. |
| `pack` | What the player does about resource packs. The run waits until Refract has made its packs, but not with `early`: there the client joins while they are made, waits for its pack, and says yes. With `late` that takes half a minute, so the client is let in without, and says yes in the world, at the step `question` of a scene such as `late-pack.json`. `yes` and `no` answer the game's question. `broken` says yes, and the download then fails with a 404. `own` gives the server a pack of its own, with pink diamonds, and says yes to it after 35 seconds, longer than a game stays that hears nothing. The check fails when the game asks more or fewer times than it should, or doesn't fetch what it should, so on a version without a pack it checks that nothing is asked, and with `own` from 1.20.3 on that it fetches Refract's too, without a question of its own. There is a picture of each question. `sounds` says yes on a server where a bot of the same version has been before, so the pack with the newer sounds is there too; in all the others `newer_sounds` is off. With the scene `all-sounds.json` the game's own log then says which of the 2,049 sounds it plays right. The pack for 1.8 is turned on for this, unless you give `settings` of your own: those then need `newer_textures_1_8 = true`. `asked` and `by-hand` are for scenes about the message on 1.8, with the settings as they come: with `asked` the folder isn't there until the step `question`, and with `by-hand` the game starts with the pack already among its own. |
| `control` | Also run the client on Mojang's own server of its version. Turn it off to save two minutes when you only want pictures. |
| `file_run` | The number of a run of `release-file.yml`: play the very file it made instead of building one. For a release ([BUILDING](BUILDING.md#a-release)). |
| `calcite` | A public release of Calcite to play on, such as `nightly-2026-12-23`, as a server owner has it. Empty means the commit in `plugin/get-sdk.sh`. |
| `bots` | A program of `tests/harness/bin` to run on Linux on the same server and plugin, with its options, such as `textures.js --restarts 1.16.5`. It needs `--log-dir` and `--out`, which the job gives it, and its report and logs are the artifact `bots-1`. With a semicolon between them, as in `online.js; refract-e2e.js --at-once 4`, each has a machine of its own, `at_once` at the same time, and an artifact with its number. [`bots.js`](TESTING.md#a-round-of-bots) fills this in and reads the answer. For what only Linux shows, and for when your own machine is busy. With `versions=none` nothing else runs. Its folder is uploaded for everybody to see, so only the reports in it are: `.log`, `.txt`, `.md`, `.json` and `.png`. A world, or a recording of what a server sent, never is |

### Only what a change reaches

`versions=reached` plays the versions that the difference between `main` and the branch can reach, and no others:

```sh
gh workflow run real-client.yml -f versions=reached -f scenario=tour -f control=false -f ref=steps/my-branch
node tests/harness/bin/reach.js --print versions      # which ones that would be
```

What is in `engine/steps/s107_108` serves 1.9 and everything older. But steps use each other's code, so the script follows the imports, and a step that a newer one uses counts for that one too.
A file that the plugin itself uses, a generated table, the packs' data and anything it can't judge reach every version. Docs and tests reach none. The same program says
which tests and sweeps a change reaches ([TESTING](TESTING.md#what-a-change-reaches)).
Most changes reach them all: of five branches that were open on 22 December four did, and one reached 40. All 52 play on `main` every night (`nightly.yml`), and before a release.

## The tour

`tour` is the visit every version has to manage, on a server as its owner has it: Calcite has run once by itself,
then `refract.calcite` was put in `plugins/` and it was started again. No setting is changed. Only the port, offline mode and
the world's seed are the harness's, and the world is an ordinary one. It takes no `settings` and no `pack`.

The player says yes to the pack where the game asks, looks around, walks, chats, runs `/give` as an operator, breaks a pale oak log,
sulfur and leaf litter with newer tools, places three newer blocks, empties a chest, crafts sticks from pale oak planks, opens every other kind of window, hits a
cow, dies and comes back, goes through a portal, leaves by the game's menu, joins again from the server list, and plays on.

The windows are the 22 in `WINDOWS` of `lib/real-client/tour.js`, from a furnace that is burning to a llama with a chest. A new kind of window goes there too. The game has to open each of them and still be there: from 1.21.2 on a game leaves the server
when it gets a number its window has no place for, and up to 26.2 a brewing stand did that, unseen, because the bots took any number. There is a picture of each, but only one that didn't open is on the sheets of pictures.

It waits for the thing itself wherever something shows it: the server's answer, the game's own log, which tells an operator what the console has done (`t.tell`), or the picture. The right edge of the
hotbar is the same in every version, so a picture that has it as it is has no window, menu or loading screen over the game (`t.seesGame`, `t.seesWindow`). A fixed wait is left only before a picture for a person to look at. Use these in a new scene too.

The server is asked what came of each part. The run also fails when the connection is lost, when Refract reports a packet it couldn't translate, and on any error
in the client's log but those a client without an account always has (`ITS_OWN` in `lib/real-client/logs.js`), and what the game's sound engine says by itself as the player changes worlds.
That is `Stop: Invalid name parameter.`, and up to 1.13.2 `Error in class 'Source'` with `Channel null in method 'stop'`: word for word, from the sound engine's own thread, within five seconds of a change of world, and only on the versions
that have said it on Mojang's own server without Refract (`SOUND_ENGINE` in the same file has them, with the runs). There it came 34 times in 8,600 changes. Each report counts these lines on every version, and the run's table says how often they came in all visits
together, so that one can see if it becomes more. On any other version the line is an error. When it is all that was wrong, the report says on how many versions it was seen without Refract, and the visit is played once more: the second one counts, and
the first is beside it in `refract-first`.
Up to 1.10.2 a game that draws a frame between the two packets a dropped item comes in says `Item entity <id> has no item?!`, and shows a block of stone for that frame. It does so on Mojang's own server too, for one item in 2,000
to 30,000 that come into sight (`LATE_ITEM` in the same file has the versions and the runs). So the line is let through on those versions when it is no more than one frame of an item, which is three lines, and no more than two items of a visit. The report counts
them. An item that waits longer, or never hears what it is, turns the visit red. What this can't see: a fault of ours that keeps one or two items waiting for a single frame.
A [scene](#scenes) is held to the game's log too, but for all the sound engine says, as a scene can play more sounds than it has room for, and for the
letters 1.16 can't draw while it loads its packs.
A visit says what went wrong, not why: with nothing set up there is no trace. Play the same part as a scene with the usual settings for that.

#### What the pictures are compared with

Blocks and items look the same in every visit of a version, to the pixel. So 22 places in nine of the pictures are compared with what somebody has seen there before and found right: the blocks that are
broken and placed, and the items in the hotbar, the chest and the crafting table. `tests/harness/looks.json` has them, nine colors a place, each the mean of a ninth of it. That is far too coarse to
see a texture in. The check fails when one of the nine is more than 7 of 255 away from what it was. Two visits of the same version were 5 apart at most in three runs of all 52, a copper axe and a copper pickaxe are 26 apart, and a block that wasn't placed more than 50.
A picture that doesn't fit is taken again for eight seconds, because a game on a busy machine draws late. Where nothing is recorded yet, it is taken until two in a row are alike. `lateMs` in the notes says how long the last one took.

**The rest a person has to look at**, because it moves or is never the same twice: mobs, the world, the Nether, the sky, chat, menus, and what the player holds. `summary.md` names those pictures, and `sheet-1.png` and `sheet-2.png`
in `shots/` hold them, nine on each.

When a look changes on purpose, or for a new version, look at the pictures in `shots/` and record them. Versions of which another part failed are left as they are:

```sh
gh run download <id> -D out
node tests/harness/bin/looks.js out/client-*/*/refract/report.json
```

### All 52 before a release

`release-file.yml` plays them all with the file it builds, on the public Calcite named there ([BUILDING](BUILDING.md#a-release)). To play them again, or without the rest:

```sh
gh workflow run real-client.yml -f versions=all -f scenario=tour -f control=false -f at_once=26 -f per_machine=2 -f file_run=<its run id> -f calcite=nightly-2026-12-23
gh workflow run real-client.yml -f versions=all -f scenario=tour -f control=false -f at_once=26 -f per_machine=2 -f ref=$(git rev-parse origin/main)      # built from main
```

- **A visit takes about a minute and three quarters** with a machine to itself, nearly three minutes on a slow one (runs 51194176035 and 51195473263). GitHub gives the account 40 machines, and `ci` needs some of them, so ask before you use 26. When others work, use `at_once=8`: that takes about 13 minutes.
  Calcite comes [from the cache](CI.md#caches). Only a branch that moves the commit in `plugin/get-sdk.sh` builds it itself, once, in about five minutes.
- **Read the table** on each run's page (`gh run view <id>`). Green means that every part of the visit was done, the connection held, no packet
  was lost and the client logged no error.
- **Look at the sheets.** One line downloads a run: `gh run download <id> -D out`. The pictures are `out/client-<version>/<version>/refract/shots/sheet-*.png`. What to look for: nothing purple and black,
  no hole in the world, the cow and the golem's stand-in, the inventory, and the world and the hotbar still there after death, the portal and the second join.
- **A red one**: its `summary.md` says which part, and `client.log` and `server.log` lie beside it. Play that version once more before you call it a fault, with `-f versions=<version>`.
  If it says the client never started or a download failed, it says nothing about Refract. A lost connection is a reason to hold the release back.
- **Record it**: `node tests/harness/bin/compatibility.js out/client-*/*/refract/report.json` writes the column "Mojang's own game" of [COMPATIBILITY](../COMPATIBILITY.md), passed and failed.
  Record a version when its sheets have been read.

The pack for 1.8 isn't in the visit, since a server offers it to nobody there by itself. `tests/harness/scenes/asked-on-1.8.json` with `pack=asked` plays that.

## Several at once

What Refract keeps for a player must stay that player's, also when it begins for several of them in the same moment. This plays that
with Mojang's own clients, each another version, on one server:

```sh
gh workflow run real-client.yml -f versions=1.8.9,1.16.5,1.21.1,26.3 -f control=false -f together=true
```

They start one after the other, as a start takes the machine all it has. Then they stand in a ring, each says something that all of them
have to hear, and each puts down wool of a color of its own, which the server has to have in the right place. They leave by the
game's menu, wait for each other at the server list, and click on the server at the same time. That and the ring come three times over.
`joinedMs` in the notes says how long after that moment the server let each of them in. The pictures show every player's view of the others,
with their names in the list, and of everybody's wool.

After the first ring the server gives them teams and scores: a color and a word before and after each name, a number under it, hearts in the
player list, and a sidebar that only the first one's team may see. The pictures of the first ring are without, those after it with, and in the last three
each player has got it all with the join. Seen so on 1.8.9, 1.9.4, 1.12.2, 1.13.2, 1.14.4, 1.16.5, 1.18.2, 1.20.1, 1.21.1 and 26.4.1 (runs 51211349105 and 51211353476).

It is a check of right and wrong. Four games drawn by one processor say nothing about how fast anything is. The artifact is `together`, with a
folder for each version and the server's log, and `--settings` can turn the trace on. Every night 1.8.9, 1.12.2, 1.16.5, 1.20.1 and 26.4.1 play it on one machine beside the tours (`nightly.yml`).

## On a server in online mode

`online-chat` plays on a server with `online-mode=true` and the settings Calcite comes with, so that it takes only signed chat. `online-chat-any` is the same with
`enforce-secure-profile=false`. The player writes a message, `/me` and `/help`, and joins again. Up to 1.19.2 the server has to refuse the first two while it
wants them signed, and its log has to say once what the owner can set. In every other case the message has to come through, signed from 1.19.3 on.

```sh
gh workflow run real-client.yml -f versions=1.16.5,1.19.2,1.21.1 -f control=false -f scenario=online-chat
```

There is no account in it. A login service of our own (`lib/real-client/account.js`) knows one made-up player, lets them join and certifies their chat key, as Mojang's
does for an account. The game and the server are started with its address, which both have a setting for. In games before 1.16 Mojang's address can't be
changed, and 26.1 and newer ignore the setting, so it goes from 1.16.5 to 1.21.11. 1.19.3 and 1.19.4 are left out: they check every chat key with Mojang's own key, which is in their files, and leave when the
key is one of ours. It says nothing about a real account.

## Between two servers behind Velocity

```sh
gh workflow run real-client.yml -f versions=1.13.2,1.20.2,26.3 -f control=false -f scenario=velocity
```

Two servers, each with Refract and `plugin-resource-pack-url`, stand behind one [Velocity](TESTING.md#behind-velocity). The player says yes to the pack, looks at three newer blocks and holds a newer item, walks and says something.
Then `/server second`, where the ground is sand and the pocket is empty, and the same again there. Then back to the first, where their things have to be, and 35 seconds more, longer than a game stays that hears nothing.
Both servers' logs are judged, and beside the pictures you get `server-second.log` and `server-velocity.log`. It goes from 1.13 on, since Velocity refuses anything older.

From 1.16.5 to 1.21.11 Velocity is in online mode, with the made-up player and the login service of the section above. From 1.19 to 1.19.4 that player gets no chat key, because Velocity (1.19 to 1.19.2) or the game (1.19.3
and 1.19.4) refuses one that Mojang hasn't signed. The other games can't be told of the service, so there Velocity is in offline mode.

## Through a restart

```sh
gh workflow run real-client.yml -f versions=eras -f control=false -f scenario=restart -f pack=yes
```

The player looks at three newer blocks, holds a newer item, walks and says something. Then the server restarts under them, on Linux in place, and they do it all again. Then once more, and 35 seconds of standing about. Nobody gives them the
item a second time. It needs a Calcite that [hands on players on older versions](CALCITE_LIMITS.md#what-the-host-controls), and [bots](TESTING.md#through-a-restart) do the same on all versions at once.

On 23 December 2026 (run 51236368304) all twelve passed every check, and the pictures show the same blocks and the same item before and after both restarts. Look at them too, since no check sees
what a block looks like. The world was back 0.8 to 3.6 seconds after the command.

That takes [a game that keeps its pack](ARCHITECTURE.md#the-plugin). In a run a few hours before (51212114022) each was offered it once more after a restart and loaded everything again, for 14 to 33 seconds up to
1.18.2 on these machines, which draw without a graphics card and run two games at once. 1.18.2 answered after 32 seconds, and as Refract waits for 30 it lost its newer textures. 1.15.2 got only 1.1 blocks far
in the time the others walk 5.

## Scenes

A scene is a JSON object. Every part is optional, and they are played in this order:

| Key | What it does |
|---|---|
| `world` | `natural` for a world the game makes itself, the same one each time, in place of the flat one. `tests/harness/scenes/natural.json` looks at the newer blocks of nine places in it, such as a lush cave, a cherry grove and a pale garden. Positions in `steps` and `shots` mean little there: use `tp` in a command. |
| `beside` | Test plugins on the server beside Refract, by their folder in `tests/harness/plugins`: `["song"]` has `/own-song` for the player to say, which puts a disc whose song is written out in the stack in the middle of the inventory's first row. The game's commands can't make one. `["header"]` has `/own-header`, which puts plain words over and under the player list (`tests/harness/scenes/plain-words.json`). `["shown"]` has `/see <what>`, for what plugins show one player through Calcite: `holograms`, `people`, `displays`, `sidebar`, `scores`, `team`, `players`, `bars`, `blocks`, `border`, `question` and `camera`; `/see less` changes them and `/see nothing` takes them away (`shown-by-plugins.json`). The run builds them. On your own machine `bash tests/harness/plugins/build.sh song` puts it beside `refract.calcite`. |
| `own` | With `pack` set to `own`: `{"items": ["saddle"], "blocks": ["tnt"]}` has the server's pack change these as well. They look like its pink diamond. With `"sounds": ["block.deepslate.step"]` the pack brings the newest game's recording of each as a sound of its own, `own:block.deepslate.step`. |
| `operator` | `true` for a player who is an operator from before they join. |
| `protected` | How many blocks around the world's spawn only operators may change, `spawn-protection` in `server.properties`. It holds as soon as the server has an operator, such as after the command `op Somebody`, and until the last is gone. |
| `subtitles` | `true` to have the client write the sounds it plays in the corner, as its own setting does (1.9 and newer). That is how to see on a picture what a player hears. `sounds` below reads it from the game's own log. |
| `max_fps` | How many pictures a second the game may draw, which is 30 unless you say otherwise. `260` lifts the limit, to read on the debug screen what something costs it. |
| `commands` | Server commands, in 26.4.1's syntax and without the slash. `{player}` is the player's name. |
| `gallery` | Versions, such as `["1.16.5", "1.21.1"]`: every block the pack for that version shows, 63 a picture, and then the real blocks that lent them a state. A game that is in the list shows its own pack's only, and any other shows them all, so with 26.4.1 beside them in `versions` you see what they should look like. `bin/compare-gallery.js` compares the two. |
| `pages` | `"coats"` to have of `gallery` only the blocks with [displays over a stand-in](LEGACY_TEXTURES.md#displays-over-a-stand-in). |
| `clicks` | Versions, as for `gallery`: every block the pack shows that isn't a whole one, up to four places of it on each kind of block it goes as. The player points at the middle of what the newest game has there and clicks once in creative mode, which breaks whatever the game takes that to be. Only that block may be gone after it, and none of the stone around it: a block falls too when the stone it hangs on is dug. The check names each block a click went past. With 26.4.1 beside them in `versions` you see that the test itself points right. |
| `entities` | `"all"` for every entity of the newest game, some 40 pictures: mobs from small to large, then boats and minecarts, then the rest. `"babies"` for every mob that has young ones. Or an entity, with data if you like: `"salmon{type:\"small\"}"`. What was asked for one by one shares its pictures. The names stand in `report.json`, from left to right, and the check fails if the server has one of them no longer. An entity the client's game lacks is seen as its stand-in, so put 26.4.1 beside the others in `versions`. `tests/harness/scenes/entities.json` asks for `all` and `babies`. `entity-looks.json` beside it has 64 colours, breeds, poses and things worn, and then a blow to a cow. |
| `blocks` | Block names, with states if you like (`oak_log[axis=x]`). Seven a picture, in a row on `on` (default `grass_block`). |
| `items` | Items, with components if you like. Put in a chest that the player opens, 27 a picture. `"newer"` stands for every item that version lacks, and `"newer 1.14.4"` for every item 1.14.4 lacks, which is how to see on the newest game what they should look like. With `"names": true` there is also a picture of each item's tooltip. |
| `sounds` | `"all"` for every sound of the newest game, or a list of them. The server plays each to the player, and the game's own log says which recording it played (its sound engine can write that, and such a scene turns it on). `report.json` has the recording for each sound and whether it's the one the newest game plays (`right`), the game's `own` of the same sound, `another`, or `nothing`. A recording counts as the same by its name or its bytes; `own` is one that Mojang has made anew and named otherwise since. The check fails if [SOUNDS.md](../SOUNDS.md)'s table has a sound as right and the game played another or nothing. The summary has the four numbers and the first forty that are neither right nor its own. |
| `steps` | Actions, below. |
| `shots` | `{ "name", "from", "look" }`: stand at `from`, look at the point `look`, take a picture. |

Positions in `steps` and `shots` are relative to the middle of the scene: x is east, z is south,
y 0 is the height of the player's feet on the grass. Commands take the server's coordinates,
where that is `0 -60 0`. The world is flat unless the scene says otherwise, and the player is in survival mode.

| Step | Does |
|---|---|
| `{"command": "summon cow 3 -60 3"}` | Types a server command. |
| `{"stand": [0.5, 0, 0.5], "look": [2.5, 0.5, 0.5]}` | Puts the player there, looking at that point. |
| `{"left": 3000}`, `{"right": 80}`, `{"middle": 80}` | Holds a mouse button for so many milliseconds. `"held": "shift"` holds a key meanwhile. With `"shot": "name"` there is a picture just before the button is let go. |
| `{"press": "left"}`, `{"release": "left"}` | Holds the left, middle or right mouse button, or a key, while the next steps run, and lets go of it. |
| `{"key": "e"}`, `{"hold": "w", "ms": 800}` | Presses or holds a key, by its X name (`Escape`, `F5`, `space`). |
| `{"click": "chest", "slot": {"chest": 0}}` | Clicks a slot of the open window: `chest` or `inventory`, and `chest`, `main` or `hotbar` with a number from 0. `"rows"` is how many rows the chest has, if not 3; a hopper is one of 1 row whose first slot is number 2. `"held"` holds a key here too, and `"button": 3` is the right one. `"times": 2` is a double click. |
| `{"quick": "chest", "slots": [{"chest": 0}, {"chest": 9}], "gap": 150, "shot": "sorting"}` | Left clicks one slot after another, `gap` ms apart, without waiting for the server. With `shot` it takes a picture before each next click. |
| `{"drag": "inventory", "slots": [{"main": 0}, {"main": 1}]}` | Holds the button while the pointer goes over the slots, which spreads what it carries. |
| `{"point": [-73, -40]}` | Clicks so many interface pixels right of and below the middle of the screen, for what is not a slot. |
| `{"say": "hello"}` | Says it in chat. |
| `{"type": "Dear diary"}` | Types it into the screen that is open, such as a book or a sign. |
| `{"chat": "[No thanks]"}` | Clicks on that text in the chat, with a picture before and after. The chat has to be open: `{"key": "t"}`. |
| `{"question": 1}` | Makes the folder 1.8 needs, says yes to the game's question about a pack and waits until the pack is loaded. |
| `{"rejoin": 12}` | Leaves by the game's menu and joins again from the server list, so many times. |
| `{"return": 3}` | After the game has thrown the player out: back to the server list and in again, at most so many times. The notes of the check say how each try ended. It fails if the player never gets in, or was not thrown out. For finding out what a fault does to a player. |
| `{"wait": 1000}`, `{"shot": "name"}` | Waits; takes a picture. |
| `{"hears": "entity.sniffer.hurt"}` | Fails unless the game's log says within five seconds (`"within"`: milliseconds) that it played what the newest game plays for that sound, since the last step that could make one. With `"times": 1` it listens for a second more and fails if the sound came twice: a game that plays something by itself must not be told as well. A list of sounds is for one that older games have another recording for: any of them will do. With `"own": true` the game's own recording of that sound will do too, where Mojang has made a new one since, as for a wolf that is hurt. `tests/harness/scenes/pack-sounds.json` with `pack=own` plays two sounds out of a server's pack. |
| `{"expect": "block 2 -60 0 minecraft:air"}` | Asks the server `execute if ...` and fails if it says no. |

## What comes back

The run's page ends with a table, one line a version: joined and stayed, refused, dropped, crashed, or not run
when the harness itself failed. The same table is the artifact `table`.

Each version's folder has `summary.md`, which is also on the run's page, and one folder per session:
`refract`, and `control` for Mojang's own server.

| File | What is in it |
|---|---|
| `shots/` | Screenshots, numbered in order |
| `client.log` | Everything the client printed |
| `server.log` | The server's log, with Refract's [debug summary and trace](DEBUG.md) |
| `report.json` | Checks, times, warnings, crash reports and translation faults. `stages` says how long the server, the display, the start of the game, the scenes and the end took, and `summary.md` has that as one line, with the five longest checks and how much of each was a fixed wait |
| `server-*.txt` | The server's crash reports, with the ones it writes when the plugin runs over its time budget |
| `windows.txt` | Only after a failure: the windows on the display |

With `pack`, the check `pack: ...` in `report.json` says how many questions there were and how many
milliseconds after each yes the game had loaded the pack (`loadedMs`). The scene starts after that.

The control joins, chats, walks and stays for 15 seconds on a server of the client's own version. If the
control did not get in either, the run says nothing about Refract. Warnings
in the Refract session that the control did not have are listed by themselves. Numbers and
addresses are ignored in that comparison. A warning can still be the client's own, because the
control does less, so read it before you call it a fault.

## Compare the items with the newest game

An item can look wrong without looking missing. `tests/harness/bin/item-looks.js` cuts every item out of the chest
pictures and compares it with the same item in the newest game's own pictures:

```sh
gh workflow run real-client.yml -f versions=26.4.1 -f control=false -f scene='{"items":"newer 1.14.4"}'
node tests/harness/bin/item-looks.js --with out/client-26.4.1/26.4.1/refract --out looks.png \
  out/client-1.16.5/1.16.5/refract out/client-1.20.1/1.20.1/refract
```

It prints how many items are the same and lists the ones that are far apart, and `looks.png` shows those, one row an
item: the newest game first, then each version. From 1.21.10 on, most are the same to the pixel. Older games light a
block in a slot a little differently, so there a number is only a reason to look.

## What a run covers

`join` stands in the world, opens the debug screen, chats, walks a few blocks and stays for 35 seconds, longer than a connection without keep-alives lasts. `survival` digs six
kinds of block by hand, picks up, drops, places, moves items in and out of a chest, puts out a fire
and opens the inventory. The server's console confirms each result, and after a pickup, a drop and
the chest, the slots that look full on the screen are compared with the server's.

A pass means those things worked in a flat world, for one player with no latency, with the picture
drawn by the processor. It does not mean the version works. Nobody has looked at the screenshots unless
somebody says so: look at them.

Known limits:

- There is no sound to hear. Sound is played to a device that throws it away, so missing sounds show
  only as warnings in the log.
- The player is made up and the server is in offline mode. Online login is not tested here.
- The screen is 1280x720 at interface scale 2, with a view of 4 chunks.

## How it works

`tests/harness/bin/real-client.js` runs one version, and only on Linux. The parts are in
`tests/harness/lib/real-client/`.

1. The `build` job takes Calcite [from the cache](CI.md#caches), at the commit `plugin/get-sdk.sh` pins or the public release you name,
   and builds Refract from `ref`.
2. Each client job reads Mojang's version manifest and downloads the client, its libraries, natives, assets
   and Java from Mojang's servers, as the launcher does. Every file is checked against its SHA-1.
   The server starts and makes its packs meanwhile, and so does the installation of the display.
3. Xvfb gives a display, Mesa draws on the processor and `xdotool` moves the mouse and presses keys.
4. The client joins by its own start arguments: `--server` and `--port`, or quick play from 1.20. It
   connects through a small gate that passes the bytes on. Clients from 1.14 to 1.19.4 connect while they
   still load their textures, and on a slow machine that crashes them on Mojang's server too, so the gate
   opens when they are done. Only the first connection waits: the game also fetches its resource packs
   through the gate. The gate also adds the latency you ask for. A game gives up on a silent server after
   30 seconds, so one that hasn't loaded after 25 is stopped at the gate and started again, without a server
   this time. It loads for as long as it takes and joins as 1.17 does. The log says so, and `starts` in the
   report is 2.
   1.17 crashes on any server when it is started that way, so it joins through Multiplayer, Direct Connection.

**Mojang's files stay on the runner.** They go in a folder outside the repository and outside what is
uploaded. Do not add a cache for them, and do not widen the upload patterns: the uploads take only
text files and our own screenshots. The harness refuses a download folder inside the output folder.

Calcite goes to the client jobs through [the cache](CI.md#caches) and is not uploaded either: a build of it may only be
passed on with its licence and notices.
