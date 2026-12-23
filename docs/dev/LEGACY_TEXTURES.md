# Newer textures on older clients

An older game has no picture of a newer block, so Refract sends it the closest old one: leaf litter
reaches 1.8.9 as a dead bush. This is about showing the newer look instead, with a resource pack
Refract offers when a player joins: what is possible on which versions, what it costs, and how
`newer_textures` works.

Checked on 2026-12-21 against Mojang's clients (decompiled, 1.8 to 26.4.1), Calcite at `2d096022` (`a72680fb` or `4a01b34d` where it says so), and
Mojang's terms as they stood that day. "Real client" means Mojang's own client in the `real-client`
workflow, with somebody looking at its screenshots.

**The owner's choice, 2026-12-21:** Minecraft's own textures, option B of section 5, done by the plugin
itself. It fetches them from Mojang the first time a server starts. Nothing of Mojang's goes in the
repository, the plugin file, a release, a CI cache or an artifact, screenshots with their textures included.

## The short answer

- **Every missing item has its own look on 1.14 and newer.** 809 items on 1.14.4, 28 on 26.3, with
  Minecraft's own models and textures.
- **On 1.9 to 1.13.2 nearly every one has too**: 880 of 896 on 1.13.2 and all but 16 or 17 of about 1,050 on the older ones. A block, food or anything
  else the game itself does something with is [its stand-in while the player holds it](#in-the-hand), because being usable goes before looks.
- **Blocks are harder.** A game has only so many states to spare. 1.13.2 shows 250 of the 713 blocks it lacks that way, 1.14.4 248 of 635, 1.16.5
  213 of 548, 1.18.2 164 of 413, 1.20.1 115 of 308, 1.21.1 72 of 251, 1.21.11 44 of 145 and 26.3 16 of 25: full cubes, leaves, plants, flat things, doors, trapdoors and fence gates.
- **On 1.8 to 1.12.2 there is room for few.** 1.8.9 shows 60 of the 948 blocks it lacks that way and 1.12.2 52 of 863, those that
  players meet most in the wild: deepslate and its ores, blackstone, basalt, mud, sculk, nylium.
- **From 1.9 on many of the others are drawn over their stand-ins** ([how](#displays-over-a-stand-in)): stairs, slabs, walls, fences and more, and before 1.14 whole blocks too. With
  them 1.9.4 shows 729 of 933, 1.12.2 675 of 863 and 1.13.2 606 of 713. That is for what is near the player. Of what a game draws in code
  only signs have their look. [BLOCK_LOOKS](../BLOCK_LOOKS.md) lists every block with the reason.
- **1.8 has a setting of its own, off.** 1.8.7 to 1.8.9 crash when a player says yes to a server's pack and
  their game folder has no `server-resource-packs`. That is a fault in Mojang's code. So each player on 1.8 chooses, in the chat.
- **The operator sets nothing.** The plugin makes the packs and Calcite serves them on the game's own port.

## 1. Getting a pack to the player

Refract writes the packets, so it can offer each version its own pack and take the answer out before the server sees
it. The file comes from Calcite, which serves the packs a plugin publishes (`resource_pack_publish`, plugin API 1.8)
on the port the game is played on, under the name `<sha1>.zip`. `resource_pack_url` gives the address for one
player: the host and port their game connected to, or an address under `plugin-resource-pack-url` when the operator has
set that.

Behind Velocity's forwarding Calcite can't know the address. By its code and its own unit test
(`an_address_is_the_operators_or_the_players` in `src/plugin/packs.calx`) it then answers `denied` until
`plugin-resource-pack-url` is set, and Refract offers nothing and says in the log what to set. With it set, every version from 1.13 to 26.3 got its pack in play, and kept it on the next server behind the same proxy ([Behind Velocity](TESTING.md#behind-velocity)).

A server with a pack of its own asks before `login`, which Velocity doesn't hand on to a game up to 1.20.1. Those are asked as soon as they are in the
world (`vouch` in `engine/steps/s777_778/packs.calx`). The plugin knows of a Velocity by the question Calcite asks it at the login.

The other way Calcite has, one pack for every plugin and every client (`assets/` in the bundle), can't be used: a plugin
can't choose by version there, the pack's `pack.mcmeta` lacks what older games need, and it would change the game
for players on 26.4.1, who need nothing.

## 2. Other packs, refusals and failures

A game before 1.20.3 holds **one** server pack. A second one replaces the first. From 1.20.3 each has a
UUID and they stack. So for older clients Refract offers nothing when the server or a plugin has a
pack, and gives up its own look if one comes later. Calcite sends the server's pack before `login`
and its plugins' right after it, so Refract knows when it has to choose.

On 1.20.3 and newer Refract's pack goes out with the server's. The one that comes last lies on top (read in the 26.3 jar, `DownloadedPackSource` and
`ServerPackManager`). After a yes to the first the game fetches the other without a question, and after a no it turns it down by itself (the same
jar). When the server takes all packs away, the engine names the server's one by one, so that Refract's stays.

Looks for blocks replace block states on every version, and the packs of 1.20.3 to 1.21.1 also the models of 176 to 255 stand-in items. Such a
pack goes out right before the server's and lies **beneath** it, so nothing the server's owner drew is ever hidden. The game asks once about both. What
that leaves of Refract's looks depends on the server's pack: where its model for paper has numbers from 1 to 50, Refract's 14000123 reaches the 50
there, and a newer item would look like the owner's number 50. So the plugin reads which files the server's pack has:

- An item keeps its usual stand-in if the server's pack has the model of that stand-in, or the newer item's own. Such a model may be written for
  a newer game than the player's. A block keeps it if the server's pack has the block states it is lent, or a model in them. The rule is `Search` in
  `engine/textures/theirs.calx`, which works it out from Refract's own pack, so it needs no table and no look in `tools/textures`.
- The real block that lends a state goes by the same file. Two cobblestone slabs on each other are sent as cobblestone, so that the slabs' own state is free, on 1.13.2 for basalt. If the server's
  pack changes the slabs' file, both stay as they were. Until 22 December the real one went by the file of what it is sent as, and one changed file, such as `note_block.json`, was enough to show
  two cobblestone slabs as basalt there, and some 50 kinds of blocks as others on 1.18.2.
- Refract knows a block by its name in 26.4, and an older game can have another for the file. For 1.8 to 1.12.2 it knows them: `oak_double_slab` for two slabs, `mossy_brick_monster_egg` for
  `infested_mossy_stone_bricks` (`name_before`). A few later ones have changed names too, such as `grass` for `short_grass`. Such a block keeps its usual stand-in if the server's pack changes the
  look of any block that Refract's pack changes too.
- Textures don't count. A newer item with the owner's own texture shows that one.
- The plugin fetches the end of the pack only, 64 KiB with an HTTP range, because a zip has the list of its files there. If the list is longer it fetches that in pieces of
  128 KiB.
  It does so when the first player of such a version joins, and keeps the answer while the server runs. A look that failed is taken again after a minute.
- An owner's pack can have tens of thousands of files, and a call has 10 ms. So the list is gone through a piece at a time and Refract's own pack in as many steps as it takes
  (`engine/textures/looking.calx`). A step that is lost is taken again, as [when the packs are made](#how-it-works).
- Every player on an older version asks about it, some more than once, and Calcite gives all those questions of a tick 10 ms together. A question reads and writes only which packs are looked into and who waits,
  under 1 KB. What the steps have found so far, 40 KB at most, is remembered apart. It used to be one, of 187 KB, and on a machine with four processors a few players at once took Refract over its time until Calcite
  switched it off (run 51237414340).
- All versions that share one of Refract's packs share the answer. Blocks are only looked at if the server's pack changes any, since no block's look stands on an item's file, and most owners change items alone. The names of the
  blocks have to be asked of Calcite, state by state, which took the longest of all: up to 10 ms a step on GitHub's machines (run 51250898765).
- The first chunks wait for it, as for the player's answer, 30 seconds at most. If the list can't be read the player gets the usual stand-ins and the log says why.
- Only the pack in the server's `resource-pack` is looked into, which comes before `login`. A plugin's comes after it, at the
  address the player joined on, which the server itself may not reach. After such a pack Refract takes its look back.

| Client | The question | A no | A failed download |
|---|---|---|---|
| 1.8 to 1.16.5 | The game's own words, yes or no. The answer is remembered per server | The player stays | The player stays |
| 1.17 to 1.20.2 | Refract's words can be added. A pack can be *required* | Stays, unless required: then the game leaves by itself | Stays, but has to say so: the game asks *Proceed* or *Disconnect* |
| 1.20.3 and newer | As above, one question per pack | As above | Stays, with a word in the corner |

- **Refract's offer never gets anyone kicked.** It is never required, and the server doesn't hear the answer.
- **It can cost the server's own pack later.** Up to 1.16.5 a remembered no is given to every later pack of
  that server without asking. With `require-resource-pack=true` Calcite then removes the player. This
  can only happen if the operator adds a pack after players have said no to Refract's.
- **1.8.7, 1.8.8 and 1.8.9 crash on their first pack.** Before it downloads, the game tidies
  `server-resource-packs`. If the folder isn't there it stops with `Parameter 'directory' is not a directory`.
  Seen in a real 1.8.9, with a crash report. By its code it does so on every try until the folder exists.
  1.8 to 1.8.6 don't tidy, and from 1.9 the game catches the error. The folder comes with the first pack
  downloaded into that game folder, also by another version up to 1.20.2. All of 1.8 speaks one protocol, so
  the server can't tell these three from the rest, nor whether a player has the folder. Any server with a
  pack has the same problem.

## 3. What can be told apart

A resource pack gives a look to a *block state*. A stand-in can only look different from the real thing if it
is sent as a state the real thing never uses. So the engine needs *carriers*: two states of the client
that look and act the same. Real blocks go out as the one, the stand-in as the other, and the pack restyles
that other. An oak sapling, for example, has a hidden growth stage that nobody can see.

**[BLOCK_LOOKS](../BLOCK_LOOKS.md) has the counts and the lists**, written by the tool that makes the packs: for each version what every missing block
gets, and if nothing, why; and what each kind of carrier gives.

### Which states are carriers

`tools/textures/carriers.js` has a short list of properties, by the class of the block, that change nothing a player notices, each read in the game's own code. The
tool then goes by the game, not by the list: two states are carriers only if the client's own files draw them the same, model for model, and
the client itself (`facts/BlockFacts.java`, which starts its registries) says that they are the same to bump into, aim at and dig, sound the same, and take and give as much
light. What the code was read for besides is what the client does by itself:

| | What it means for a carrier |
|---|---|
| **A click** on a note block, dispenser, dropper, crafter, hopper, lectern or daylight detector is the client's own | It sends the click and does nothing more: what the other hand holds isn't used. A block costs more on such a carrier |
| **Doors, trapdoors and gates open** before the server has answered | They carry only doors, trapdoors and gates, where that is right |
| **A change beside it**, up to 1.18.2: a note block takes its instrument from the block below, a tripwire ties itself to the next, vines and kelp grow a body, a sapling on stone is gone. The client does so when the player digs or builds, and keeps it | The server is asked what is there once it has done the action, and the client told again (`Ctx.ask_around`). For one round trip such a block can look wrong. Those that players meet most sit on the notes of the harp, which digging below doesn't change |
| **A dig**: from 1.19 on the client puts back what the server didn't grant, and says only once that it hit a block that breaks at a touch | The engine tells the server that such a dig is done, and the server goes on until its own time is up. Until then the block comes back, and a player who holds the button digs it with cracks from the second try on. None goes there that would come back for over a second by hand or with a tool meant for it. With another tool it may: a crafter on a note block, hit with the best axe |
| **Which tool digs it**: from 1.17 on the server's tags say so, not the client's own | The rules go by 26.4's tags there. To 1.19.4 by itself a cherry log is no block an axe is for |
| **What stands beside it**: a side that a carrier covers isn't drawn | The look has to cover it too, or there is a hole in the world |
| **How it is drawn**: with holes, without, or see-through, fixed for each block | A look with holes goes on a carrier drawn without in *pieces*: its faces cut along the holes in the picture. That also helps on tripwire up to 1.16.5, where the see-through dots of one face hide the faces behind |
| **Its color**: leaves, plants and a few more are colored by the biome | A look without that color loses the mark in the model that asks for it. One with it, on a carrier without, has its picture painted in the color of a forest |

Two slabs on each other are drawn as the whole block of their material. Where that one has a carrier, they go on the same (`doubled` in `tools/textures/match.js`), which
takes no state from anyone. One slab alone stays a stand-in, so such a slab isn't counted among the blocks that are shown.

What a real block loses by lending states: a note block's particle keeps its color, but up to 1.18.2 nothing else says what its instrument is. Leaves, honey,
signals and ages show nowhere. Carrots, potatoes and nether wart look the same at two to three ages in a row, so all but one of those can be lent. The outline of a young crop is a little lower or higher
than the picture then, as the game has it at the age it is sent as.

**Fire carries only fire.** A fire counts up to its end without showing it, so fire on the ground has 15 states to spare up to 26.3. Soul fire has one of them on 1.13 to 1.15.2, and is blue there. It gives fire's light,
15 and not 10, as its stand-in always did. Nothing else goes there, because the game has it crackle, smoke and glow.

### Which look goes where

A block gets its look only if all its states can have one, and if on no point it is worse than its stand-in of today in what a player bumps into, swims in, climbs, slides on or sees by.
**A click has to land on it.** The game goes by the carrier's outline, so where that is somewhere else than the picture, a click goes past the block and digs what is behind it.
`missed` in `facts.js` looks at both outlines from 64 places around the block and counts how often a player who aims at the one misses the other. A carrier that is
missed more than half the time is refused, also where the stand-in is further off: that one looks like what it is. Up to 0.2.0 this wasn't asked: leaf litter and torchflower crops went as a mangrove propagule that
hangs from above on 1.19 to 1.19.3, buds and ice crystals on a wall as a plate on the floor and spore blossoms as tripwire on 1.14 to 1.16.5, and resin clumps as tripwire on 1.19 to 1.21.3.

Of the carriers that pass, the tool takes the one that costs least (`match.js`): digging time and sound first, then what a click does, then what is aimed at. While the player digs, the engine gives the client the server's
speed for the block (`engine/dig_speed.calx`, which goes by the carrier once the client has the pack). So a carrier that by itself takes over three seconds
and four times as long to dig as the real block is not refused, but it goes last, to blocks nothing else can show. From 1.20.3 to 26.2 that is the straw bed,
on 1.21 and 1.21.1 also the stripped wood of pale oak and poplar, on 1.21.9 to 26.2 a few potted plants, and on 1.19.4 a
stripped pale oak log. On the others nothing is left for it to do.

The order is a rule too (`wanted.js`): first what the ground is made of, then what stands on it or lies in it, both by the newest game's own files for making worlds,
then what is crafted, then the rest. Within each, the more of those files name a block for each state it takes, the earlier it comes: a crystal that needs twelve states waits for twelve plants
that need one.

From 1.14 on there are three rules more:

- **A block moves over for another.** When there is nothing left that a block can go on, the tool looks whether one that already has a carrier would do as well, or nearly, on another kind,
  and moves it there (`squeezed` in `match.js`). It never takes a look away from a block that came earlier.
- **Moss, lichen and veins may show on fewer sides** (`fewer.js`). A glow lichen has 64 looks, one for each set of sides it is on. Where there is no room for all, it goes with two sides or one, and what is
  left over in the end is given back to those that began with fewer. The side that shows is always one it is on, and BLOCK_LOOKS says for each version which blocks this is about.
- **A block no higher than a carpet may go on something without a body.** The player's game then has them stand a pixel lower than the server does, and the engine tells the server the height it expects
  (`engine/gen/obstacles.calx`).

### Displays over a stand-in

From 1.19.4 on a game has items on display, and a display can lie over a block. So a block that no state is left for keeps its stand-in, and Refract lays its *coat* over that:
displays of items that draw the newer block (`tools/textures/coats.js`, `engine/steps/s777_778/laid.calx`). On 1.9 to 1.19.3 each display is an armor stand that nobody sees or can touch, with the
item on its head (`engine/steps/s777_778/coats.calx`). Nothing can touch a display. What the player bumps into, aims at, clicks and digs is
the stand-in under it, and light falls on both alike.

An item says by a number which coat it is. The games before 1.14 have no such number, but they do pick a tool's or a piece of armor's model by how
worn it is, and an unbreakable one can be worn as much as we like without anybody seeing it. That is how newer items get their look there already
([How it works](#how-it-works)), and the coats take the wear those leave over: 6,092 models on 34 items on 1.12.2. Helmets stay out of it, as a stand
would put them on, and so do the two swords whose wear is full.

| | What Refract does about it |
|---|---|
| **The stand-in may not stick out.** A display can't hide what is beside it | Only a block that covers its stand-in gets one: stairs on stairs, a wall on a wall, a lantern on a torch. `coats.js` compares them dot for dot, in every state |
| **What has holes** lets the stand-in through | Up to a third of the stand-in's dots may show that way: a little oak in the windows of a cherry door, the leaves of an oak behind those of an azalea. That is nearer to the block than a door of the wrong wood. Flames get none, as their holes move |
| **A stand-in that lies another way** in some states, as a button on the floor does up to 1.12.2 | Those states go without, if they are at most half of them. BLOCK_LOOKS names the blocks, and they don't count as shown |
| **Two faces in one place flicker** | A coat is a five-thousandth of a block larger on each side, which is too little to hide the frame around the block or the cracks in it. Beyond the player's reach a game can't tell so little apart, and the whole coat moves up to a four-hundredth of a block toward the player |
| **A display is as bright as the place it is in.** The lower side of stairs fills its block's, so it's dark on one side and light on the other | A side that fills the block's is a model of its own, shown from the place beside it, and only while the player can come to see that side |
| **Each display is an entity**, and a city of them is slow | At most 1,024 are out, for the nearest blocks within 32 blocks. That is a house, not a city. On a machine without a graphics card, where all pictures are made by the processor, 512 took 1 to 3 ms of each picture and 1,024 about 5 (run 51194894196: 1.16.5, 1.21.1 and 26.3). A block takes one to seven. They are looked for anew each time the player has gone a block. In a dense town that changes 75 displays for each tick of a sprint. They go past the steps between (`engine/alike.calx`), or it would take a millisecond of each tick for one player on 1.19.4. An armor stand costs a game several times as much, so there are 512 at most: see the runs below. `newer_textures_displays` in the settings allows fewer, half as many stands as displays, and with 0 none: then nothing is remembered of these blocks either |
| **An armor stand** is a block and a half under what it wears, and draws it at 0.4375 of its size. From 1.16 on it is as bright as the brightest place it reaches into, and a stand is two blocks high | The model says for a head how large it is and where, so the stand is in the display's own place. It is a small one, which is just under a block high |
| **An armor stand on 1.14.4** stays where it is when a teleport moves it by less than a thirty-second of a block (`ClientPacketListener`, jar), so coats some way off flickered | It is moved by steps of 1/4096 block, which every version takes. The distances a coat is moved by are whole ones of those |
| **Up to 1.16.1** Refract sets every marker stand on fire, unseen, because the heads and blocks servers build things of were black there ([s736_751](../steps/notes/s736_751.md)). A stand on fire is as bright by night as by day | Not those that wear a coat. Each is in the place whose light it has to have |
| **Whole blocks** let no light in, so a display in one is black | From 1.14 on they get none, and most of them have a state to go on anyway. On 1.9 to 1.13.2, where states are few, each of the six sides is a model shown from the place beside it, and so is each book in a chiseled bookshelf |
| **What lies in the ground** can't be seen, and an ore behind stone would take a display from a wall in the sun | A side against a solid block gets none (`engine/gen/solid.calx`), and a block that is buried has none at all. What lies in the next section or chunk isn't known when a chunk arrives, so a side there counts as seen until that block changes |
| **Walls up to 1.12.2** have a post wherever something lies on them, because those games look for themselves. In 26.4 a straight wall has high sides there and no post | A wall with a high side wears the coat with a post on 1.9 to 1.12.2 |
| **Signs** are drawn by code up to 26.3 | 26.4 has models for them, in the same shape, so a sign of a newer wood has a coat of those over the sign it goes as. The game still writes the text, which lies in front of it |
| **What else the game draws by code**: copper chests, golem statues, a straw bed | There is no model to lay over it |

A coat is for the eye only. The sound, the crumbs of a broken block and the map's color are those of the stand-in, as before.

### 1.8 to 1.12.2

These games have no spare states, only spare *lines*. The client's code says which line of a blockstates file draws a state, and leaves out what it
finds doesn't show. So a pack can't give one state a look of its own, and all states of a line have to lend themselves together. `facts/OldLooks.java`
asks each client for its lines and `old.js` finds the spare ones by the same measure as above: 106 on 1.8.9, 102 on 1.12.2. Only 25 or 26 of them are
full cubes:

| Lines | The real block then goes as |
|---|---|
| Two slabs on each other: wood, cobblestone, brick, stone brick, nether brick, and purpur from 1.9 | The whole block, which looks the same |
| Stone with a silverfish in it | The stone |
| The oak slab from before 1.3, which only a command gives | The oak slab. It sounds like stone, and shows as one that sounds like wood |
| Mushroom blocks with pores or stem on all sides, and the numbers that mean nothing | A mushroom block that looks the same |
| Plates with a signal, farmland that is a little wet, saplings about to grow, crops between two pictures (1.8), the age of a chorus flower (1.9 and newer) | The same without |
| Daylight detectors with a signal | One without. Only the straw bed lies as low |

They are full. What is free on 1.8 to 1.12.2 is 22 lines of a daylight detector, one of a plate or three of farmland, and nothing newer that
players meet is as low as those. 1.13.2 still has 218 states of a note block, 30 of a daylight detector and a few that show in water, but what waits there
isn't a whole block: stairs, slabs, walls, fences, candles, chains, pots, what gives light, and what the game draws by code. As a whole block a player
would bump into air. So on 1.9 to 1.13.2 the rest [lie over their stand-in](#displays-over-a-stand-in). 1.8 can't pick a model by an item's wear, and
its armor stands wear only what the game itself has.

Because there are so few, three rules are other than on 1.13 and newer:

- **The wild goes first.** What only a village or a trial chamber has waits for what the world itself is made of (`wanted.js`).
- **Stone that lies on its side stands up.** Basalt, deepslate and their like take one line and not three. They are the same on every side but
  two, and hardly anyone lays them down. A trunk keeps all three or gets none, because its rings would be on the wrong side.
- **What has a stand-in of its own kind waits**: a jungle button that shows as another button, a flower that shows as a flower. So does what fits badly.

**What grows in water stays water.** Before 1.13 a block can't be a plant and water at once. Seagrass and kelp on a spare line would be holes of
air in the sea, so they go as the water they stand in. Corals are too much of a reef to be left out, and go as flowers in such a hole. A coral fan has its own look there.

A line has room for one model. Where the newest game puts several together, such as the parts of a sculk shrieker, the plugin joins them if they
lie alike and don't mean two pictures by one name. 1.8 to 1.8.9 take a model's parent or its elements but not both, so the pack has them joined there.

Real blocks lose nothing that can be seen. Stone with a silverfish in it goes as plain stone, which the game digs more slowly, and the engine makes
up for that (`engine/dig_speed.calx`).

**Six items.** Before 1.14 nothing tells two stacks of one item apart but its number and its damage, so only an item nobody has can be lent. Those are
the six stones with a silverfish in them. Leaf litter and moss, which players pick up a lot of, take two. The other four go to the blocks that borrow
the look of the same stone, so that the game's guess at what the player puts down is right. The stones themselves go as the plain ones, under their own names.

Items are easier:

| Client | How a stand-in item is told apart | How many |
|---|---|---|
| 1.8 to 1.12.2 | By item and damage value | The six infested blocks. Only good for items that are blocks |
| 1.9 to 1.13.2 | Also by how worn it is, but only items that wear out | **All but 16 or 17, done.** [How](#how-it-works) |
| 1.14 and newer | `custom_model_data`, a number on the item | **Every missing item, done** |
| 1.21.2 and newer | Also `item_model`, a name | **Every missing item, done** |

| Client | Items with a look | Pack | | Client | Items with a look | Pack |
|---|---|---|---|---|---|---|
| 1.14.4 | 809 of 809 | 1015 KB | | 1.20.6 | 356 of 356 | 348 KB |
| 1.15.2 | 802 of 802 | 990 KB | | 1.21.1 | 353 of 353 | 347 KB |
| 1.16.1 | 711 of 711 | 923 KB | | 1.21.3 | 311 of 311 | 281 KB |
| 1.16.5 | 710 of 710 | 922 KB | | 1.21.4 | 301 of 301 | 322 KB |
| 1.17.1 | 586 of 586 | 658 KB | | 1.21.5 | 290 of 290 | 286 KB |
| 1.18.2 | 585 of 585 | 657 KB | | 1.21.6 | 271 of 271 | 257 KB |
| 1.19.2 | 534 of 534 | 540 KB | | 1.21.8 | 270 of 270 | 256 KB |
| 1.19.3 | 500 of 500 | 506 KB | | 1.21.10 | 198 of 198 | 182 KB |
| 1.19.4 | 458 of 458 | 471 KB | | 1.21.11 | 181 of 181 | 160 KB |
| 1.20.1 | 431 of 431 | 421 KB | | 26.1.2 | 180 of 180 | 157 KB |
| 1.20.2 | 431 of 431 | 421 KB | | 26.2 | 149 of 149 | 134 KB |
| 1.20.4 | 374 of 374 | 365 KB | | 26.3 | 28 of 28 | 31 KB |

| Client | Items with a look | Pack | | Client | Items with a look | Pack |
|---|---|---|---|---|---|---|
| 1.9.4 | 1074 of 1090 | 1253 KB | | 1.12.2 | 983 of 1000 | 1187 KB |
| 1.10.2 | 1067 of 1083 | 1267 KB | | 1.13 | 885 of 901 | 1164 KB |
| 1.11.2 | 1033 of 1050 | 1222 KB | | 1.13.2 | 880 of 896 | 1082 KB |

Two kinds keep their stand-in there everywhere (`staysFor` in [`items.js`](../../tools/textures/items.js)), because the game shows more of it than a picture:
**maps**, which it draws in the hand and in a frame, and from 1.11 on the **shulker box without a color**, whose tooltip says what is in it.

### In the hand

An item that wears out does nothing by itself when it is used. That suits an ingot, but not a block, which the game puts down at once. So whatever
the game itself does something with (`restsFor`; [ITEMS](../ITEMS.md) counts them) goes in two forms. In the slot of the hotbar that is chosen, and in the other hand, it is
its usual stand-in, and everywhere else itself: in the rest of the hotbar, the inventory, every window, a frame, on the ground and in the hands of others. That is for:

- **Blocks that go as a block.** One that goes as something else anyway loses nothing, such as a lantern (glowstone dust), a candle (a bone or a
  dye), leaf litter (cocoa beans) or, up to 1.12.2, a coral (a dye). Those have their look in the hand too.
- **Food and drink**, which the player's own game holds to the mouth, and suspicious stew.
- **Wind charges**, which rest after each throw. The game shows that on every item of a kind, so on every stack that goes as that tool.
- **Dyes and banner patterns.** These games have no loom, so Refract shows it in a chest with the patterns to choose from (`steps/s767_768/choices.calx`), and
  that step has to know what lies in it. A tool comes from the step above and would hide it, so they are their stand-ins in there as well, and
  so is what lies in a stonecutter, which is a chest in the same way.
- **Boats and rafts, and buckets with something in them**, and up to 1.10.2 shulker boxes.

[`hand.calx`](../../engine/steps/s777_778/hand.calx) keeps what the server has said is in the player's 46 slots, and which one is chosen. When the player or the server chooses another, both slots
are sent once more, each in the form it has now, and so is a slot after a throw and the two of a loom. It keeps nothing for a game without a pack, or with one from 1.14 on.
What that costs a player:

| | |
|---|---|
| Choosing a slot | It takes a round trip until the item there is its stand-in. A click on a block before that shows nothing by itself, but reaches the server, which puts the block down |
| A click on the item in the chosen slot, or one put there | The picture on the cursor or in the slot is the other form until the server has answered, as after any click there |
| Putting more on the same | As for every item here that stacks ([further down](#in-the-hand)): the count is wrong until the server has answered |
| In creative | The game moves items by itself there. What went to or from the hand gets its form when the inventory is closed |
| The recipe book of 1.12 to 1.13.2 | It counts what the game sees, so newer planks and the like in the inventory don't light up a recipe. Clicking it works all the same |

A game goes through all the lines of a model each time it draws the item. So these aren't all on one: the diamond pickaxe, axe, shovel and hoe
have a share each (`SHARES`), some 150 to 190. Items without a stand-in in the hand go as a stone or a diamond sword.

Up to 1.21.3 a stand-in has one look, whatever state the item is in: a recovery compass points one way, and a
bundle doesn't show whether there is something in it. From 1.21.4 the pack has the newest game's own item
definitions, which say what changes the look.

**A stack of an item that wears out.** Most missing items stack, and 1.9 to 1.13.2 only tell items apart that wear out
and so don't stack themselves. What these games do with such a stack was tried in Mojang's own 1.12.2 and 1.13.2 on 22 December 2026
(run 50959157353, 500 ms late each way, each picture of the swords read): ten stone swords that can't break, beside the same clicks with cobblestone.

| | What the player sees |
|---|---|
| The count, picking up all or half, putting in an empty slot, number keys, throwing one | As with cobblestone |
| Putting on more of the same, one or all, shift click onto the same | Wrong until the server has answered, such as 9 for 10, then right. Refract has the server answer every click there with the whole window |
| Spreading by dragging | The same: one in each slot until the answer, then the right numbers |
| Use on a block, with an empty other hand | Nothing by itself, and the server hears of it |
| Use on a block, with a torch in the other hand | The game goes on to the other hand, because the first one's item did nothing. Calcite leaves that out where the real item took the click ([CALCITE_LIMITS](CALCITE_LIMITS.md)) |

### No clouds up to 1.16.5

These games see the world 64 blocks too high and draw their clouds at a height of their own, which comes to one block above the sea
([the step's notes](../steps/notes/s754_755.md#clouds-horizon-and-void-fog)). On a beach, in a swamp and on a boat a player stood among white boxes. No packet moves the clouds, but what
they look like is a picture, `textures/environment/clouds.png`, and the game leaves out whatever is see-through in it. So the packs have a picture there with nothing in it, one of Minecraft's own
(`redstone_dust_overlay.png`; `clearSky` in `tools/textures/files.js`). The sky is then as with the game's own setting *Clouds: Off*.

With [`true_heights`](../../plugin/README.md#true-heights) the clouds would hang where they should, and are gone all the same: a pack is known by its SHA-1, so one with clouds would be another pack for each of these versions, for a
setting few servers have.

## 4. Shape and behaviour

The game takes everything but the picture from the carrier: what you bump into, the outline, how long it
takes to dig, the sound, and what a click does before the server has answered. This rules out:

- **another shape:** a stair on a note block would look like a stair and stop you like a cube;
- **a carrier that opens or does something** in the game's own prediction, such as a trapdoor for a flat thing;
- **see-through blocks on solid carriers**, above.

A plant can stand anywhere, though: the game leaves it to the server to break one on the wrong ground.
An item's carrier has to be one the game lets be put down where the real one goes. A 1.8.9 game takes no dead
bush on grass and refuses by itself, which is why leaf litter is a brown dye there without the pack
([MAPPINGS.md](MAPPINGS.md)). The pack's carrier can be put down as well.

It also shows in small ways. Moss on a note block digs at a note block's speed (hardness 0.8, not 0.1)
and sounds like wood. Leaf litter on a pressure plate has a thin outline where the real one has a slightly
taller one, and it can be walked through, as it should.

## 5. Whose textures

This is a reading of the terms by a program, not legal advice. The repository and the published plugin have no
Mojang assets today, and neither option below puts any there.

What Mojang writes, in the [EULA](https://www.minecraft.net/en-us/eula):

> you must not distribute anything we've made unless we specifically agree to it. By "distribute
> anything we've made" what we mean is: give copies of our game software or content to anyone else

> By "Mods," we mean something original that you or someone else created that doesn't contain a substantial
> part of our copyrightable code or content.

and in the [usage guidelines](https://www.minecraft.net/en-us/usage-guidelines):

> Our assets, we mean the code, software, graphics, textures, images, models, sounds and other audio
> from any of our games

> Do not redistribute our games or any alterations of our games or game files

| | A. We draw them | B. The operator's server builds the pack from Mojang's client |
|---|---|---|
| Look | Close, never the same. As good as the time spent | Exactly the newer game's |
| Work for us | Two parts: the engine's list of carriers, the same for both, and the drawings. 1.16.5 needs some 180 blocks and 700 items, many of them variants of one another | The list of carriers and a tool that fetches the client from Mojang, takes the pictures out and turns newer model files into older ones |
| Work for the operator | The setting | Runs the tool, agrees to the terms, hosts the result |
| What is clear | We may distribute something original | Fetching the client from Mojang is what the terms ask for: downloads must "come from a source that we authorize" |
| What isn't | The EULA also claims the "look and feel" of a single block. A lookalike drawn from scratch is common in resource packs, but not named as allowed | **The server then gives copies of Mojang's textures to its players.** The text above forbids that without a "specifically agree", and has no exception for players who own the game. Not clearly allowed, and the operator carries it |

A third way, a pack the *player* builds from their own game, avoids the question. It needs the player to
install something, which is what Refract is there to avoid.

## 6. Size and time

| | |
|---|---|
| A pack | 1.1 to 1.3 MB on 1.9 to 1.13.2, and with items alone 20 to 615 KB on 1.14 and newer. 1.8.9 has 516 KB, nearly all of it blocks. The blocks take 1.14.4 from 615 to 1,015, 1.16.1 from 538 to 923, 1.18.2 from 444 to 657, 1.20.1 from 315 to 421 and 1.21.11 from 128 to 160. 1.21.1 has 347 |
| Fetched on the first start | 2.1 MB in eleven parts, out of a client of 42.6 MB |
| On the server's disk | 18.4 MB, every version's pack |
| In the plugin | 1,038 KB: the recipe for the packs and the table of what to send as what |
| From the server's start to finished packs | 2.3 s on GitHub's machines, some fifty ticks, and 2.8 s with eight times as many programs running as the machine has cores (run 51060302527). Since 1.9 to 1.13.2 have the newer blocks and food too it is some seventy ticks, 3 to 4 s in run 51193965111. The models of displays over stand-ins made it 88, smaller steps 117, the models for armor stands 138, and those of 1.9 to 1.13.2 179, which is about five and a half seconds more in all (counted in `making.calx`, not measured on a server). It was 18 s up to 0.2.0. Starting and joining don't wait |
| What a step of making them takes on the tick | 1.8 ms at most (run 51060297444), of the 10 ms Calcite gives a plugin. After five faults in a minute Calcite turns a plugin off, and [a step that is lost](#how-it-works) is taken again in smaller ones |
| Looking into a server's own pack, on 1.20.4 and 1.21.1 (`own-pack.js`, run 51072477745) | 0.7 seconds after the player joined for a pack with 100 to 2,000 files, 1 second with 10,000 and 2 with 40,000. The longest call took 4.4 ms. In one call, as it was before, it took 5.2 to 6.6 ms with up to 10,000 files, and with 40,000 it was dropped and the player waited 30 seconds for nothing (run 51068821391) |
| Making one pack of the server's own and ours, on 1.8.9, 1.12.2, 1.13.2, 1.16.5 and 1.20.1 (`own-pack.js`, runs 51073023857, 51073682085, 51075857844 and 51081175096) | 0.9 to 1.3 seconds after the first player joined for a small pack, 5 to 6 seconds for 7.5 to 10 MB with 30,000 to 40,000 files. The longest call took 4.3 ms, and 5.3 on 1.13.2. Since 1.9 to 1.13.2 have nearly every newer item in its own look it is 6.2 to 6.9 ms there and as before on the others (run 51197459529), at a join on a server without a pack of its own too: when the client says it has the pack, the first of what was held for it goes out in the same call, the stonecutter's recipes with it. A player's packet may take 20 |
| Handing it out, on a server with players on 1.16.5, 1.20.1 or 1.8.9 (`joined-load.js`, runs 51076634910, 51079443914 and 51205492553) | A pack of 1 MB is made in 0.7 seconds, 10 MB in 2.4, 25 in 5.3 and 50 in 10. Of 48 players who fetch it at once from the server's own port all get it, the last after 0.8, 5.9, 14 and 29 seconds, because Calcite sends 80 MiB a second at most, to all together. Meanwhile the ticks take as long as before and somebody else joins in the same 0.4 seconds. The server has 118 MB of memory in use before anybody has joined and 168 with all of that going on, with 50 MB as with 10 |
| Putting many files into one pack, for players on 1.8.9, 1.12.2, 1.13.2 and 1.20.1 (`own-pack.js`, runs 51207719565 and 51208205265) | A pack of 40,000 files and 10 MB takes six to seven seconds from the first player on, one of 64,000 files seven to ten. The longest call of the plugin is as long as on a server without a pack, 3 to 8 ms, whatever the number of files. A zip has room for 65,534 files, the newer textures included: with 64,000 of the server's own there is no room left on 1.12.2 and 1.13.2, so those players get the server's own alone |
| Limit in the game | 50 MB on 1.8.9, 100 MB on 1.16.5 |
| Joining, no pack offered | No change |
| Joining, answered at once | 25 to 90 ms from the offer to the first chunk, with a bot on the same machine |
| Loading in a real 1.16.5 | 3 s from yes to loaded, on a CI runner without a graphics card, most of it the game reloading its own resources. That grows with the player's own packs |
| Later joins | The file is kept under its hash or address and not downloaded again. The game still reloads |

Refract holds back what the server sends between the offer and the answer, 30 seconds at most. A chunk
that left before the answer would keep the old look until it is loaded again, or sent once more ([below](#how-it-works)).

## How it works

**Items.** Every item of 26.4 an older game lacks goes to it as today's stand-in, with a mark that tells the game which
model to draw. Up to 1.21.1 that is the number 14000000 + the item's 26.4 ID in `custom_model_data`, and the pack
has the stand-in's own model again with one line more for each number. From 1.21.2 it is the item's name in
`item_model`. The mark comes off again when the client sends the item back.

From 1.9 to 1.13.2 a model can only go by how worn a stack is, and only for an item that wears out. So an item
goes as another that does wear out, its *base*, with a number of its own
([`worn.js`](../../tools/textures/worn.js), [`worn.calx`](../../engine/textures/worn.calx)):

- **It has no wear:** the stack can't break, so the game shows no bar, and its wear is the item's number. "Unbreakable" is
  kept out of the tooltip. The base is a stone sword, which does nothing by itself when it is used, or for an item that
  stacks a diamond sword: there are 182 to 234 of those, and a stone one lasts 131 uses. For one that is [its stand-in in the hand](#in-the-hand) it is
  a diamond tool. An empty list of attributes takes a sword's strength and speed away.
- **It is worn:** the base is the stand-in it has without the pack, such as an iron pickaxe for a copper one. The base's
  uses are cut in up to 24 stretches, more than the bar has pixels. Which stretch says how worn the item is, and where
  in the stretch says which item it is. Each has three uses there, because the game itself takes up to two off before the server
  says so.
- **It is a real one of that base:** it goes as it is, but for a wear that would show it as another item. That is moved
  by a few uses, for this client only.

The stack's own wear, and what was put on it, is noted in the stack and undone when the client sends it back.

What else a sword is, for the items that aren't one (read in the 1.12.2 jar, and played in Mojang's own 1.9.4, 1.11.2, 1.12.2 and
1.13.2 but for the crafting grid and the cooldown):

| | In that game | What is done |
|---|---|---|
| Hitting | 5 or 7 damage, slower than a hand | An empty list of attributes: a hand's |
| Wear bar, breaking | Wears by one or two at each hit or dig | Can't break, so neither |
| Tooltip | "Unbreakable", its damage and speed | Hidden, and none |
| Digging | Cobwebs 15 times faster, leaves and plants 1.5 times | Nothing. The server decides, and the block comes back: a cobweb after one to two seconds |
| Creative | A sword breaks no block | Nothing. The click reaches the server, which breaks it, so it goes one round trip later |
| Two in a crafting grid | Up to 1.11.2 the game shows a repaired sword by itself | Nothing. The server says at once what the grid gives |
| Right click | Nothing, on a block, on an animal or in the air | The game goes on to the other hand, as with any stand-in that does nothing. Calcite leaves that out where the real item took the click |
| Cooldown | A goat horn's is the horn's, not the sword's | Not shown. The server keeps it |

Up to 1.12.2 the game reads its pictures with Java's own reader. That makes a gray one too bright, and one that names a single
color as see-through black there. The pack has those anew, with the same pixels in full color (`readable` in
[`files.js`](../../tools/textures/files.js)). Iron nautilus armor is one.

The game colors some items by itself, such as leaves and spawn eggs, and draws others by code, such as
shields. Where the stand-in is one of those, the item goes as another one, under its own name.

What armor looks like on a player or a horse is another matter: the game goes by the item, so copper armor is iron armor as
soon as the player puts it on. From 1.21.2 a stack can say it itself, in `equippable`, by the name of a file that lists a
picture for each layer. The pack has the newest game's files for copper (up to 1.21.8) and for the horse's layer of
netherite (up to 1.21.10), with only the layers the game knows, because it drops a file with one it doesn't. The stand-in
says `minecraft:copper`, and that comes off again too. Whatever else a server gives that look by name gets it as well. The
game has a `minecraft:netherite` of its own, for armor, and that stays: the horse's is `refract:netherite`.

Up to 1.21.1 the look goes with the item and nothing in the stack changes it, except an armor trim, from 1.20 on. So there copper
armor is iron armor with a trim, `refract:worn`, whose picture is the whole of the copper armor and hides the iron
([`trims.calx`](../../engine/textures/trims.calx)). The pattern isn't in the game's registry: 1.20.5 to 1.21.1 get it written out in
the stack, and 1.20 to 1.20.4 in its NBT. It comes off again when a creative player sends the stack back. Three things stay iron:

- a piece with a trim of its own, because a stack has room for one. It keeps that one.
- a horse's armor, which has no trims
- on 1.20 to 1.20.2, with a pack of the server's own that has trims too. The game has one list of their pictures
  (`atlases/armor_trims.json`), two packs in one have one, and that is the server's.

Others are easier, because `set_equipment` is for their picture alone. Wherever the pack doesn't show copper armor on them, or there is no pack, they wear leather armor dyed
like copper ([`armor.calx`](../../engine/steps/s777_778/armor.calx)): it has the same shape, and only its straps stay brown. That is so on every version up to 1.19.4, for the
first two of those three on 1.20 to 1.21.1, and for a horse from 1.14 on, which had no leather armor before. Netherite armor up to 1.15.2, a horse's from 1.14 to 1.21.1 and
a turtle shell up to 1.12.2 go the same way, each in its own color.

Up to 1.13.2 a horse's armor is a number that only iron, gold and diamond armor have. So newer armor on a horse is sent as its usual stand-in there, whatever the pack has for the
item: copper and leather are iron, netherite is diamond.

What the player has on is in their inventory, where the game goes by the stack. So up to 1.19.4 a stack of copper armor is a stack of that dyed leather armor, wherever it lies, with
the pack or without it (`own_leather`), and netherite armor is from 1.9 to 1.15.2. It has the armor's name and a mark, is as worn as the armor, and comes back as itself. With
the pack it has the armor's own picture too: the game puts the dye on the first layer of whatever model leather armor has, so the picture is there twice, and the second layer covers
the first. What stays as it was:

- copper boots on 1.17 to 1.19.4 are iron boots, because the game lets who wears leather ones walk on powder snow, and the server doesn't
- netherite armor on 1.8 is diamond armor, because that game counts the armor bar from the items, and leather would empty most of it. Later ones are told
- a turtle shell up to 1.12.2 is its stand-in
- up to 1.16.1 the game says "Dyed" below the name

**Blocks.** A tool finds which block goes on which carrier (section 3).

**Where it comes from.** [`tools/textures`](../../tools/textures/README.md) reads the missing items from the engine's
mappings and their models from the newest client, and works out for every version which files a pack needs and
what to change in them. It writes two files for the engine: `engine/gen/looks.bin`, what to send as what, and
`engine/gen/textures.bin`, the recipe for the packs. Then it makes every pack and reads each as its game would.

**Fetching.** Mojang's client is a zip of 42.6 MB, and a plugin gets 16 MB an answer. The recipe names the
stretches of it that hold the textures, and the plugin asks for those with a `Range`. It is a chain
of asynchronous steps, one a call, because a call has 10 ms and keeps nothing in memory for the next. What comes after what is
`engine/textures/making.calx`, which knows nothing of Calcite, so a test can play the server. `plugin/textures.calx` is its hands:

1. Look in `plugins/refract/files/textures`, have every pack there served, and delete what an older Refract left. If none is missing, that is all.
2. Fetch each part, compare its SHA-256 and take the textures out.
3. Change the files that need it.
4. Make the packs that are missing (`engine/textures/recipe.calx`), all side by side, as many files a step as there is room for. The
   recipe is fixed, so every server makes the same bytes, and the SHA-1 can be in the engine.
5. Have each pack served as soon as it is whole. Calcite takes a copy and its SHA-1, which has to be the engine's. One that is damaged is deleted and made again, by itself. If
   the server stops while they are made, the next start sees it by what is left beside them, and makes them all again.

Calcite does what a call asks for one after the other, and hands over the answers at the next tick. So a step asks for everything at once, to add to the packs and to read
what the next step needs, and each step takes one tick. All packs take 179 steps, nine seconds. Up to 0.2.0 it was 368, which is where the 18 seconds came from.

Whatever can't be mended ends the chain with one line in the log, and the next start begins again. That
includes a server that ignores the `Range` and answers 200 with the whole file: it is not read. A fetch that gets no answer, or a 429 or 5xx, is tried
again after 1, 2, 4 and 8 seconds first.

**A step that is lost.** Calcite drops a call that takes more than 10 ms of the processor or 50 ms by the clock, and skips one when the tick has no time left. The last two
can happen on a busy machine, however little the call does. Nothing the call did has happened then: not what it asked for, and not what it remembered
(`remember` in the plugin kit). So what is remembered always fits what is on the disk, and has the number of the answer that comes next. A task looks in every second. If nothing has moved
for 3 looks, or 10 while something is fetched or served, it asks for that answer again, and the same step is taken again with a quarter of the work. Everything
made before stays. An answer that comes twice is used once, because its number is no longer the one that is waited for.

**That can't switch Refract off.** Calcite does it after five faults within 60 seconds. There are at most two new tries in 60 looks, so three faults. A step that is lost six more times in a row
ends the chain with a line in the log, and the next start of the server tries again. A server nobody has joined stops its tasks after a minute (`pause-when-empty-seconds`), the one that looks
too. Then a lost step waits until somebody joins.

**What fills a step.** What the packs are made of, 1400 KB, is in 19 pieces of at most 86 KB, each a file. In every pack the files lie in the same order as in the pieces, so a step
reads one piece and adds what is in it to all of the packs. The changed files are made from 45 KB of their own. So nothing is read over and over, and no step reads more than 86 KB.
Until 22 December each step read everything, which took a millisecond of the processor on GitHub's machines before any work was done, and up to 0.2.0, when the plugin kit still went through the bytes one at a time, 1.8 to 6.1
([Calcite #1491](https://github.com/ellipog/calcite/pull/1491) mended that). The work itself is counted in loop turns (`ROOM` in `making.calx`), some 130,000 a step. It was half as much again until the night of 23 December, when three of 52 servers
that shared a machine with Mojang's game had one step each that took 10.2 to 13.2 ms (run 51240426147). 963 starts on full machines without a game beside them had none (run 51244831689).

**Making a pack.** Most files are copied as they lie in Mojang's file, still packed. The rest need work:

- **Models and item definitions** newer than the game have forms it can't read. The recipe has the edits: where in the
  file, how much to drop and what to put there.
- **Items a game draws by code** have no model to copy: copper chests, golem statues, the piglin head, the
  decorated pot. Refract has its own models for those, made of boxes, which show Mojang's textures.
- **Pictures** (`engine/textures/picture.calx`): leaf litter is grey in the file and coloured by the biome, so it gets the
  colour of a forest's dry leaves, and because plates are drawn without transparency its model is cut out along
  the picture's edges.

- **Models in pieces** (`engine/textures/cutout.calx`): the plugin reads the model and its pictures and cuts each face along the holes. The recipe says only which files. The most any block gets
  is 110 faces. Where a blockstates file turns a model and keeps its picture upright (`uvlock`), the recipe has the picture turned
  before it is cut. The game would turn the picture alone and leave the holes where they were: the sculk veins of 1.18.2 were half black on top before that.

**Offering it.** The plugin asks Calcite for the address as the connection's translator is made and hands it over with
the settings (`Settings.pack_url`). `engine/steps/s777_778/packs.calx` makes the offer and reads the answer, and `looks.calx` changes what is
sent. All of it is in the top step, in 26.4's IDs. The steps below pass the carriers on like any other
block. `ctx.hold` and `ctx.release` (`engine/hold.calx`) keep packets back until the answer is there. The
marks and names of stand-in items are those of `engine/types/patch.calx`.

**Who comes while the packs are made** waits for theirs. Asked for the address, Calcite says then that there is no such pack. The step in the engine holds
the world back all the same (`ctx.await_pack()`), and the connection asks the plugin's global part, which knows how far the chain is (`stands` in
`making.calx`). As soon as that player's pack is served it sends them the address, and the offer goes out as usual. After ten seconds, or if the chain has ended, it sends
an empty one, and they are let in with the usual stand-ins. Who was let in for the time it took is sent the address later, in the world. It is the same on every version:

| Who | Gets the pack |
|---|---|
| Joins while the packs are made, and theirs is there within ten seconds | At once, before the world |
| Joins while the packs are made, and it takes longer | In the world, as soon as theirs is there. After a yes the blocks around them and the items they have change (below). |
| Joins on 1.8, where the chat tells of the pack | The message comes when the pack is there, and the offer after a yes |
| Joins a server with a pack of its own, on 1.20.3 or newer, while the packs are made | At the next join. The two have to go out together, and the server's own isn't kept waiting |
| Joins a server with a pack of its own, on 1.20.2 or older | The first player of a version at the next join, everyone after them at once: the two are [made into one](#one-pack-out-of-the-servers-and-ours) then |

**A pack that comes in the world.** What the game has by then was sent with the usual stand-ins, and would keep them. So once the game has the pack, Refract calls `connection_resend`
([Calcite #1517](https://github.com/ellipog/calcite/pull/1517), plugin API 1.16), and Calcite sends the chunks around the player and the items they have once more, the nearest chunks first, at most 64 a tick and at
the pace the game takes them. They go through every step as they did the first time (`ctx.resend()`). The same happens after a yes in 1.8's chat, and when another plugin's pack takes the place of Refract's.

**The message on 1.8** (`engine/steps/s777_778/invite.calx`). With `newer_textures_1_8` off, which is the default, the
offer waits for the player's own word:

1. After `login` the step holds the world back as usual, and at the first `chunk_batch_start` asks the host what it remembers
   about the player (`ctx.recall()`). The answer takes a tick or two.
2. Nothing remembered: the message. `yes`, which is a game that had the pack last time: the offer. `no`: nothing. A SHA-1, for a
   pack the player put in by hand: its look at once, or a word about the new version if the pack is another by now.
3. The offer itself is remembered as `trying` until the game says that it has the pack. So a game that crashes leaves
   `trying` behind, and its player gets the message at the next join and not the offer.

A click in 1.8's chat can run a command, put text in the chat line or open a web address. It can't open a folder, but the game
has a button that opens the one beside it, and both ways start there. The command is `/refract textures <word>`. It
is taken out of the stream in the top step, for these players only, so the server never sees it.

**In strict mode** (`require-trusted-plugins=true`) a trusted plugin gets every capability it declares, so there is
nothing more to allow. A plugin that is denied `net_http`, `files` or `persistence` still loads and translates. Without
the last one the packs are made as usual, but nothing starts the chain over.

What was looked at:

| | |
|---|---|
| Every missing item in chests in Mojang's own client | The table below, version by version |
| **Drag and drop**: a server nobody has set up, started once, then `refract.calcite` in its `plugins/` and a restart (`tests/harness/bin/textures.js --clients none --fetch none`, on Windows, Calcite `57cfa37cb`) | Verified end to end with bots on all 52 protocols: `calcite.properties` as Calcite wrote it, no setting of Refract's changed, packs ready 10 seconds after the restart. 1.14 to 26.3 are each offered their own pack on the address they joined on, and download it. 1.8 to 1.13.2, 26.4 and 26.4.1 are asked nothing. That was before 1.9 to 1.13.2 had packs |
| Every item of every pack, there and back through the engine | Unit-tested |
| **In the hand** in Mojang's own 1.9.4, 1.11.2, 1.12.2 and 1.13.2 (run 51193965111, scene `item-looks.json`, each picture read) | Right on all four. In the chosen slot and the other hand moss, a pale oak log, berries and a conduit are their stand-ins, and themselves in the rest of the hotbar, after a move in the inventory, on the ground, in a frame and in an armor stand's hand. Moss and the log are put down at once, a berry is eaten, the loom gives its patterns for a blue dye and the stonecutter its cuts of deepslate |
| Every pack read back as its game would, for names that lead nowhere and forms it doesn't know | Checked by `tools/textures/build.js`, which GitHub runs from nothing on `main`, every night and for each change that reaches the packs (`packs.yml`) |
| Fetching from Mojang, a second start, a damaged pack, nine ways to fail or be denied, and strict mode (`tests/harness/bin/textures.js`) | Run against Calcite `a72680fb` on Windows, with a look at what Calcite hands out each time |
| Calcite serving the packs to Mojang's own client (run 50929079972, each picture read) | 1.16.5 and 1.21.4: the pack loaded, and each missing item shows its own look in a chest |
| The same with Calcite `4a01b34d` (run 50933843575, each picture read) | 1.8.9 and 1.16.5: the game asked, downloaded the pack from Calcite and loaded it. On 1.16.5 all 710 missing items show a look of their own, and six were right in the hand. On 1.8.9 leaf litter and the moss block show theirs, and the rest their stand-ins. Two faults, neither in how the pack gets there: `dirt_path` on 1.8.9 becomes an item the game has no picture for, and `cherry_leaves` and `pale_oak_leaves` on 1.16.5 look tinted green |
| The message on 1.8 (`tests/harness/bin/textures.js`, Calcite `9a5fc47c`, on Windows) | Verified end to end with bots: five players make the folder, download by hand, say no, say nothing and crash, and come back after the server was started again |
| The message in Mojang's own 1.8.9, each picture read | Making the folder (run 50945576655): the message, the steps, the folder's name put in the chat line, the game's own question after the last click, and the pack loaded in 1.7 s. By hand (run 50946656297): the game asks before it opens the pack's address. The harness put the file among the game's packs itself, as a player would after the download. Leaf litter and moss then showed as themselves, as blocks and as items |
| **Every look of every block** beside the same block in 26.4.1, in Mojang's own client (run 50963510619, scene `new-blocks.json`, each picture read and compared with `compare-gallery.js`) | Right on both: 1,199 looks on 1.16.5 and 669 on 1.21.1. What differs is where in its place a plant stands, the sparks of a vault, and water: some looks sit on a state that can't stand in it, so they show dry. A big dripleaf on 1.16.5 is one of them. It sits on leaves, so that players can stand on it. The kinds of blocks that lend a state look as they always did |
| **The same on 1.14.4, 1.15.2 and 1.18.2**, which has 1.17.1's looks (run 50964423485, each picture read; compared: 1,121, 1,117 and 1,399 looks) | Right but for the sculk vein on 1.18.2, whose top was half black. That is put right and was looked at again in Mojang's 1.17.1 and 1.18.2 (run 50972336605, the two pages with veins read beside 26.4.1; nothing else had changed). What the pictures of 1.14.4 and 1.15.2 had shown before is put right: one petal of the spore blossom was black where there is a block below, because up to 1.16.5 the game works out the soft shadow too far on a model that reaches out of its place. Such a model goes without that shadow now, as the game's own pitcher plant does |
| **What flies off a block on 1.14.4**, from the logs of the runs and the games' code | It was purple and black for powder snow, mangrove roots and the crafter, and for items such as the copper chests and golem statues. Up to 1.14.4 the game can't follow a picture that is named through another one of the same model. The pack names each one itself for those games now, and the build refuses a pack that doesn't. Unit-tested |
| **The same on 1.19.2, 1.19.3 and 1.19.4** (run 50975193319, each picture read; compared: 1,295, 1,282 and 1,177 looks) | Right. What differs is what differed before: where in its place a plant stands, water on states that can't stand in it, and trial spawners, which the server changes by itself |
| **The same on 1.20.1, 1.20.4 and 1.20.6** (runs 50976759046 and 50978706017, each picture read; compared: 797, 681 and 680 looks) | Right, with the same differences. In the first run a mangrove tree had grown over the pictures of 26.4.1, so 1.20.4 and 1.20.6 were taken again |
| **The same on 1.21.1, 1.21.3 and 1.21.4** (run 50977841812, each picture read; compared: 687, 558 and 456 looks) | Right, with the same differences. While the packs were made at the start, one step took 10.05 ms of the 10 a plugin has, on a test machine that ran a game as well. Nothing was lost |
| **The same on 1.21.5, 1.21.8 and 1.21.11**, whose looks 1.21.6 and 1.21.10 have too (run 50979904997, each picture read; compared: 409, 392 and 400 looks) | Right, with the same differences. Prismarine changes its color all the time, so it is never the same in two pictures |
| **The same on 26.1.2, 26.2 and 26.3** (run 50980898110, each picture read; compared: 396, 378 and 242 looks) | Right |
| **The same on 1.13 and 1.13.2** (run 50982233808, each picture read, and since a click has to land, run 51069300566: every block once and the 77 pairs that differ most of each read, the others compared) | Right but for one thing: a lectern with a book in it shows none. The game draws the book by code, which 1.13 doesn't have, and the blocks' own file says nothing of it. Without a look it is a bookshelf |
| **The same on 1.8.9, 1.9.4, 1.10.2, 1.11.2 and 1.12.2** (runs 51006729392, 51007778052 and 51014083373, each picture read, and since a click has to land, runs 51076878183 and 51081581816: every block in the two of its states that differ most, and the items in a chest) | Right, after one repair: seagrass, and kelp on 1.8, stood in a hole of air in the water, because these games' plants aren't wet. They keep their stand-in now. Coral fans stand in such a hole. A warped wart block shows as itself where it is placed, and from 1.10 on as the red one in a chest. On 1.12.2 a spore blossom is a little darker than in 26.4.1. The colors differ most on 1.8.9 to 1.11.2, where the wall behind the blocks is itself a stand-in |
| **Natural terrain** in Mojang's own client, beside 26.4.1 (run 50959347616, scene `natural.json`, all 14 pictures of each read): lush, dripstone and sulfur caves, the deep dark, a cherry grove, a pale garden, a poplar forest and a mangrove swamp | Right on 1.16.5 and 1.21.1: stone, ores, trees, leaves, moss, roots, petals and cave vines look as in 26.4.1. What stands out are the blocks without a look, for which the game has no spare state: moss carpets as wool ones on both (pale moss only on 1.21.1), and on 1.16.5 sculk veins and glow lichen as green vines and pointed dripstone as a wall |
| **The same terrain on 1.14.4, 1.15.2, 1.16.1 and 1.18.2** (run 50974297879, all 14 pictures of each read beside each other) | Right: what has a look has it everywhere, on 1.14.4 too, where some solid blocks have to sit on leaves. A spectator inside the rock sees the dark back of such blocks. A player in the cave doesn't. Without a look are, up to 1.16.1, moss carpets, sculk veins, glow lichen and pointed dripstone as on 1.16.5, and on 1.14.4 and 1.15.2 also cave vines, which are ferns there. 1.18.2 has all of these but the carpet of pale moss. The grass has another color on each version: that is the biome the game is told, not the pack |
| **The same terrain on 1.21.3, 1.21.5, 1.21.11 and 26.2** (run 51017298202, all 14 pictures of each read beside 26.4.1) | Right: trees, stone, ores, moss, vines, sculk and sulfur look as they do there. Leaf litter on 1.21.3 has a forest's brown in every biome, where 26.4.1 gives it the biome's own: the game doesn't color the block whose place it takes |
| **The same terrain on 1.13.2** (run 51015900388, all 14 pictures read beside 26.4.1) | Right, with what 1.14.4 has too: glow lichen, sculk veins and cave vines are vines and ferns, pointed dripstone is a wall, and some of the pale moss carpets are white wool. A geode seen from inside the rock is black, because its blocks sit on leaves |
| **The same terrain on 1.8.9 and 1.12.2** (the same run, all 14 pictures of each read beside 26.4.1) | Right for what has a look: deepslate, ores, sculk, dripstone, moss, mud, sulfur, cinnabar and leaf litter. Trees, moss carpets, vines and nearly all plants are stand-ins, so a cherry grove is a birch forest. White boxes in the mangrove swamp were the game's clouds, which the packs [have taken away since](#no-clouds-up-to-1165) |
| **Playing with the pack**: bots on 1.14.4, 1.15.2, 1.16.5, 1.17.1, 1.18.2 and 1.21.1, on Calcite `9a5fc47c` with the packed plugin (`survival --packs`, stages `dig`, `new-blocks`, `block-looks`, `refused`, `place`, `substitute` and `use`, and on 1.16.5 `stand`, `pickup`, `drop` and `guesses`) | Verified end to end. Every state with a look and every real one that lends its own arrives as it should in a chunk: 3,906 on 1.14.4, 3,831 on 1.15.2, 3,944 on 1.16.5, 4,640 on 1.17.1 and 1.18.2, and 1,679 on 1.21.1. One block for each kind of carrier was dug, 17 to 29 on each, and placed where it has an item. `stand` has the differences on 1.16.5 it had before: the client takes some blocks for smaller than they are, such as a candle, an amethyst cluster and a pitcher crop, and the server puts a player back who walks into one |
| **The same on 1.19.2, 1.19.3, 1.19.4, 1.20.1, 1.20.4 and 1.20.6** (the first seven stages) | Verified end to end, with 4,117, 3,943, 3,648, 3,185, 1,717 and 1,714 states in the chunks. On 1.19.2 the bot first let go of cherry planks too early, because it didn't go by the slowness Refract gives while it digs. It does now, as the game does |
| **The same on 1.13, 1.13.1 and 1.13.2** (run 51069300566) | Verified end to end, with 4,057, 4,041 and 4,041 states in the chunks |
| **The same on 1.8.9, 1.9.4, 1.10.2, 1.11.2 and 1.12.2** (run 51076878183) | Verified end to end, with 573 states in the chunks on 1.8.9 and 578 on the others. Right after a teleport a dig is slow for up to a second on 1.12.2: that game says only once a second that it stands on the ground, and the server counts it as in the air until then. That is vanilla's own |
| **The same on 1.21.3 to 26.3** (ten clients, on Calcite `40bfc3f8`) | Verified end to end, with 1,377 states in the chunks on 1.21.3, 1,146 on 1.21.4, 1,060 on 1.21.5, 1,012 on 1.21.6 and 1.21.8, 1,020 on 1.21.10 and 1.21.11, 1,016 on 26.1.2, 990 on 26.2 and 578 on 26.3. On 1.21.3 and 1.21.10 one step of making the packs was held up while the machine was busy, which the harness counts as a fault. All seven stages passed there too |
| **Two slabs on each other**, and the oak slab only a command gives, in Mojang's own 1.8.9, 1.13.2, 1.16.5, 1.18.2 and 1.21.1 beside 26.4.1 (scene `double-slabs.json`, run 51187092574, all 28 blocks read on each) | From 1.13.2 on all as in 26.4.1, but for mud bricks up to 1.16.5, which are bricks, and on 1.13.2 a single blackstone slab, which is cobblestone: smooth sandstone, which is met more often, has the one look there is for it. On 1.8.9 each is its whole block, with its look where that has one: blackstone, tuff, sulfur and calcite |
| **Playing with those packs**: bots on 1.8.9, 1.12.2, 1.13.2, 1.14.4, 1.16.5, 1.18.2, 1.19.3, 1.21.1 and 1.21.11 (run 51187092574, six stages) | Verified end to end, with 118 to 3,310 states of newer blocks in the chunks and 346 to 1,970 of real ones, none wrong. Of each kind of borrowed state one block was placed and dug |
| **Soul fire** in Mojang's own 1.13.2, 1.14.4 and 1.15.2 beside 1.16.5 and 26.4.1 (scene `soul-fire.json`, run 51189332319, all five pictures of each read) | Blue, on soul sand and on soul soil, and it stays so when the player puts a stone beside it. One lit with flint and steel is blue too, and a click puts it out. Real fire is orange, on the ground at ages 0 and 1 and on a wall. The light around it is fire's, a little brighter than in 26.4.1 |
| **A chiseled bookshelf** in Mojang's own 1.14.4, 1.16.5 and 1.18.2 beside 26.4.1 (scene `chiseled-bookshelf.json`, run 51180011067, all 16 pictures of each read) | The same on all four: each of the six books alone, several and all of them, the four sides it can face, its back, and the item. A click on a spot puts a book in there or takes it out, one on an empty spot with an empty hand does nothing. It cracks while it is dug, comes loose with its books, and one the player puts down faces them |
| **Playing with it**: bots on the same three (the same run, the first seven stages and `shelves`) | Verified end to end, with 4,398, 4,458 and 5,045 states in the chunks, none wrong. `shelves` puts a book in each of the six spots and takes it out again |
| **A middle click in creative** in Mojang's own 1.8.9, 1.12.2, 1.13.2, 1.16.5, 1.19.2, 1.20.4, 1.21.3 and 26.4.1 with the pack, and 1.8.9, 1.12.2, 1.16.5 and 1.21.1 without (scene `pick-block.json`, runs 51206008287 and 51206012433, each picture read, and the server asked what is in the hotbar) | Right on all: poplar planks, stairs and a slab, sulfur bricks, deepslate, a copper chest, a lantern and a cherry log come to the hotbar as themselves, and dirt as dirt. A second click on sulfur bricks takes the ones that are there, also when the hotbar is full, and they are put down as sulfur bricks |
| **Blocks the best axe breaks at a touch** in Mojang's own 1.19.2, 1.19.4 and 1.20.1 beside 26.4.1 (scene `one-touch.json`, run 51195532594, all 19 pictures of each read) | They look the same, but for the poplar button, which stays a stand-in. A stripped log, wood, a bookshelf and three logs behind each other break at the touch, and a sniffer egg cracks and breaks, all as in 26.4.1, and so do sand, a plate and the button by hand. A crafter, which an axe isn't meant for, flickered until its time was up. Since the second try goes at the server's speed (run 51202341182, 1.19.2, 1.20.1 and 1.20.4) it cracks and comes loose |
| **A click on every block that isn't a whole one**, up to four places of it on each kind of block it goes as, in Mojang's own client with stone around it, which has to be whole afterwards (scene `clicks-on-looks.json`, runs 51073581908, 51074564254, 51075546029, 51076878183 and 51081581816) | Every click landed on it and on nothing else: 32 blocks on 1.8.9, 24 on 1.9.4, 1.10.2, 1.11.2 and 1.12.2, 89 on 1.13, 86 on 1.13.2, 75 on 1.14.4, 71 on 1.16.5, 76 on 1.18.2, 61 on 1.19.2 and 1.19.3, 53 on 1.19.4, 57 on 1.20.4, 56 on 1.21.1 and 31 on 1.21.11 |
| **Moss, lichens, veins and what moved to make room for them**, in Mojang's own client | Pictures of 1.14.4 and 1.16.5 (run 51204836874, scene `new-blocks.json`, the pages with moss carpet, pale moss, glow lichen, sculk veins, resin, trapdoors and planks read): right. Clicks (scene `clicks-on-looks.json`) on 1.14.4, 1.16.5, 1.18.2 and 1.19.2 (run 51204836896), 1.20.1 and 1.21.1 (run 51203785055): each landed on the block and on nothing else |
| **Displays over a stand-in**, in Mojang's own 1.19.4, 1.20.1, 1.21.1, 1.21.4, 1.21.11, 26.2 and 26.3 beside 26.4.1 (scene `displays-over-blocks.json`, run 51210279695; run 51211802288 on 1.19.4, 1.21.4 and 26.2 with 1,024 displays) | Read: the page of all of them on 1.19.4, the least alike pairs of 1.19.4, 1.21.4 and 26.2, and a house of newer blocks from outside, from inside, from 20 blocks away and by night. Each is itself. What differs is the shade: a display is evenly lit, so the soft shadow in a corner is missing. In the first run fine dark dots showed between two displays some way off, in the second none. A stone put against such stairs, fence and wall in creative went where it does in 26.4.1 |
| **Armor stands over a stand-in**, in Mojang's own 1.14.4, 1.15.2, 1.16.5, 1.18.2 and 1.19.3 beside 26.4.1 (scene `displays-over-blocks.json`, run 51236476520), and 1.14.4, 1.16.5 and 1.19.3 once more as the stands are sent now (run 51246096813) | Read: the house from outside, from above, from inside, from 20 blocks away and by night, a block of stairs and one of a fence before and after they were dug, a wall aimed at, and the 30 least alike pairs of 1.14.4, 1.16.5 and 1.18.2 of 255 to 368. Each that has a stand is itself but one, dug where it was aimed at, and as bright as its place. The house takes 664 models where these games get at most 512, so the far part of its walls' inner sides was the stand-in. The one was a step of the wool stairs on 1.14.4, seen from 16 blocks: its stand-in came through in stripes, in both runs. That far away the stand was nearer to the eye than the stand-in by only two or three of the smallest steps the client's depth has, and the program that draws in these runs rounds by as much. Since then it is three to four, in nine distances instead of five (`RINGS` in `laid.calx`): that step is whole by day and by night (run 51251553162), and so are walls of stairs, fences and slabs from 7 to 29 blocks away on 1.14.4, 1.16.5, 1.19.3 and 1.20.1 (scene `displays-from-afar.json`, run 51250157080, all twelve pictures of each read) but for single dots. The light goes from block to block in steps where 26.4.1 blends it, and a chain on 1.14 and 1.15 is a fence |
| **What armor stands cost those games** (scene `coats-cost.json`: a floor of 1,024 stairs, all in view, drawn by the processor; run 51240594230) | With 509 stands 1.14.4 went from 36 to 19 pictures a second, 1.16.5 from 33 to 23 and 1.19.3 from 14 to 9, so 24, 13 and 44 ms of each picture. With 791, while the limit was still 1,024, it was 47, 19 and 52 ms (run 51236625088), so the limit is 512. Not seen on a machine with a graphics card |
| **The same on 1.9 to 1.13.2**, by how worn an item is, in Mojang's own 1.9.4, 1.12.2 and 1.13.2 beside 26.4.1 (scene `stand-in-colors.json`, run 51242494855) | Read: 56 stairs, slabs and whole blocks of wool, concrete, copper, wood, coral and stone. Each is itself |
| **Newer blocks in the ground**, in Mojang's own 1.9.4, 1.10.2, 1.12.2, 1.13.2 and 1.18.2 beside 26.4.1 (scene `blocks-in-the-ground.json`, run 51246654460, all seven pictures of each read) | Ore, raw gold, copper, mud, bricks and a bookshelf in a wall, what lies behind glass and over a slab, and a road. When a block is dug, the ones behind and beside it show their sides, and no others do. Planks at the end of a hole are brighter than in 26.4.1 up to 1.12.2, because a coat has no soft shadow |
| **A house of newer blocks, by day and by night, and every block once**, in Mojang's own 1.9.4, 1.10.2, 1.11.2, 1.12.2 and 1.13.2 beside 26.4.1 (scene `displays-over-blocks.json`, run 51246658697; the house and the 60 least alike pairs of 1.9.4, 1.12.2 and 1.13.2 read) | The house is itself, and digging and aiming work through its displays. Beyond 512 stands the stand-ins show. Two sides of mud bricks were black, those with the picture mirrored, and each side has been a model of its own since |
| **What armor stands cost 1.9 to 1.13.2** (scene `coats-cost.json`, the same floor, drawn by the processor; run 51243303886) | With 509 stands 1.9.4 went from 26 to 13 to 16 pictures a second, 1.12.2 from 41 to 24 and 1.13.2 from 36 to 19, so 16 to 38 ms of each picture, and back when they were gone. So the limit of 512 is theirs too |
| **How long a call of the plugin takes** that hands them out (bots on 1.14.4 to 1.20.4, `/profile plugins`) | Up to 20.3 ms on GitHub's machines while each went through all the steps, 170 packets in one call (run 51237152831), and Calcite ends a connection at 20. Since then the steps see one of each kind (`engine/alike.calx`) |
| **The same on 0.2.0's packs**, to see that the test finds a miss (run 51071200542) | It names three of four places of leaf litter and both ages of a torchflower crop on 1.19.2, and the spore blossom on 1.16.5. The same places in 26.4.1 all land, so the test points right |
| **What that changed in the packs**, beside 26.4.1 (runs 51057747923, 51060544250 and 51064670278, each block that changed read in up to four of its states, and the 60 least alike looks of each game; compared: 1,090 looks on 1.14.4, 1,173 on 1.16.5, 1,321 on 1.18.2, 1,190 on 1.19.2, 1,177 on 1.19.3, 1,086 on 1.19.4, 679 on 1.20.4, 685 on 1.21.1 and 396 on 1.21.11) | Right, with the same differences as before |
| **Playing with those packs**: bots on 1.14.4, 1.16.5, 1.18.2, 1.19.2 and 1.19.3 (run 51055620235, the first seven stages) | Verified end to end, with 3,798, 3,858, 4,445, 3,886 and 3,712 states in the chunks, none wrong. So are 1.14.4, 1.15.2, 1.19.4, 1.20.4, 1.21.1 and 1.21.11 with the packs in the recipe's new form (run 51064670278), with 3,798, 3,724, 3,431, 1,716, 1,714 and 1,016 |
| **A server with a pack of its own**, bots on 1.20.4 and 1.20.6 now that their packs have blocks (`textures.js`) | Verified end to end: the server's pack on top, the block it changes as its stand-in, everything else as itself, and only stand-ins where the server's pack can't be read |
| **The same on 1.21.4 and 1.21.11**, whose packs have blocks too now | Verified end to end. The block the server's pack changes stays its stand-in. A copper nugget on 1.21.4 stays itself although that pack changes the iron nugget it goes as: from 1.21.2 on it names a model of its own |
| **Chunks of deepslate** through the engine: 1,000 of them, each with eight sections of deepslate, its ores, tuff and what else lies there (five runs each, the median) | Not slower. 1.8.9: 250 ms before the blocks, 251 with them. 1.16.5 with the pack: 133 and 127 |
| A chain that loses a step | Seen once for real, on a busy machine: a call of 1.3 ms took 184 ms by the clock and was dropped, and the chain stood still for the two and a half minutes the test waited, because the empty server had stopped the task that looks in on it. Run since with a build that drops a fetch's result on purpose, the longest wait there is: it started over by itself, and the packs were ready 50 seconds after the start. On 22 December, with several test servers and builds on one machine, 6 of 24 starts had a step like that while the packs were made: 55 to 330 ms by the clock and under 4 ms of the processor, one or two a start. Since then only that step is taken again and not all of them, three seconds later. A test drops every single step in turn, and every two in a row, and the packs are finished each time (`making.calx`) |
| A server ten times as slow: the plugin has 1 ms of a tick instead of 10 (`textures.js --tight`, run 51060297444) | Verified end to end. One step was lost, a fetch of 1.02 ms, and taken again. The packs were ready after 8.4 seconds, and bots on 1.16.5 and 1.21.4 got theirs |
| An empty server that pauses after 1 second | The chain went on, and the packs were ready after 10 seconds |
| **A pack that comes in the world**, from a server that fetches it slowly: bots on 1.8.9, 1.12.2, 1.16.5, 1.18.2, 1.20.1, 1.21.1, 1.21.4 and 26.3 (`textures.js --early`, run 51178939265, with 10 ms for a packet and not the usual 20), and Mojang's own 1.8.9, 1.16.5, 1.20.1 and 1.21.1 (`pack=late`, run 51177587986, each picture read) | Verified end to end on Calcite `326e10a2`, the first with #1517. The bots were let in after 11 seconds, and the pack came about 21 seconds later. The game asked in the world. After a yes the blocks that stood there and the items in the hand and the bar changed from their stand-ins to their own look, with nobody moving or joining again |
| Bots that say yes, late, no, that it failed, or nothing, and a server with its own pack (the same command) | Verified end to end on 1.8.9, 1.14.4, 1.16.5, 1.20.1, 1.21.1, 1.21.4 and 1.21.11, with Calcite `4a01b34d` serving the packs |
| **Beneath the server's own pack**: bots on 1.20.4, 1.20.6 and 1.21.1, on Calcite `3947633f`, with a pack that changes the model a copper nugget goes as, and on 1.21.1 the block states leaf litter is lent, and with one that can't be fetched | Verified end to end. Those keep their usual stand-ins. All other items go out as themselves, 352 of 353 on 1.21.1, and the chunks come after 0.3 seconds. With the pack that can't be fetched players get the usual stand-ins after 2 seconds, and the log says why |

**Worn items and what a sword does otherwise**, in Mojang's own 1.9.4, 1.11.2, 1.12.2 and 1.13.2 (scene `worn-items.json`, runs 50973038349 and
50974927028, the pictures of the hands and the chest read on each, and the tooltips on 1.9.4 and 1.13.2):

- New, a little worn, half worn and nearly broken, 27 kinds and states show the right item with a bar as long as it should be, also the real
  tools beside them. A copper pickaxe that digs a stone is worn by one on the server and stays a copper pickaxe all the while.
- A harness has no sword's lines in its tooltip. A harness and a mace hit a pig, and a disc used on grass does nothing.
- In creative a disc in the hand breaks a block. In survival it breaks a cobweb for the player alone, and the server puts it back after one to two seconds.

The items in Mojang's own client, version by version. Each run's scene is `tests/harness/scenes/newer-items.json`: the
pack is accepted, everything the version lacks lies in chests, and six things are held in the hand. "Compared" is
`tests/harness/bin/item-looks.js` against the same items in 26.4.1 (run 50937453409); "read" means that somebody looked at
the pictures. How a pack is shared is in `tools/textures/made.json`.

| Version | Run | Seen |
|---|---|---|
| 1.8.9 | 50933843575 | Read. Leaf litter and moss show their own look, the rest their stand-ins; `dirt_path` has no picture |
| 1.9.4, 1.12.2 | 50971665624, 50975597760 | 99 and 97 items with a look, read. Right. In the first run iron nautilus armor was too bright and black behind |
| 1.11.2, 1.13.2 | 50971665624 | 98 and 94 with a look, read. Right on 1.13.2, and on 1.11.2 but for the same armor, which has the same file as on 1.12.2 now |
| 1.9.4, 1.11.2, 1.12.2, 1.13.2 | 51025774916 | With the items that stack: 319, 302, 300 and 262 with a look. Every chest read. Right |
| The same four | 51192230845 | With the newer blocks and food as well: 1074, 1033, 983 and 880 with a look. Every chest read. Right |
| 1.14, 1.14.1, 1.14.2, 1.14.3 | 50942480813 | 809 items compared on each, the four the same but for what shimmers. The first twelve chests of 1.14 and all hands read. Off: 1, 2, 3, 4, 5 and 6 below |
| 1.14.4 | 50925712830, 50927885574 | Read, before there was a comparison |
| 1.15, 1.15.1 | 50943336720 | 802 compared on each. 25 of 30 chests are the same to the pixel as on 1.15.2, and the other five, eight chests of 1.15 and the hands were read. Off: 1, 2, 3, 4 |
| 1.15.2 | 50936673484 | 802 compared, read. Off: 1, 2, 3, 4 |
| 1.16 | 50943336720 | 711 compared. 24 of 27 chests the same as on 1.16.1, the other three and the hands read. Off: 1, 2, 3, 4 |
| 1.16.1 | 50936673484 | 711 compared, read. Off: 1, 2, 3, 4 |
| 1.16.2 | 50943336720 | 710 compared. 24 of 27 chests the same as on 1.16.5, the other three, eight more and the hands read. Off: 1, 2, 3, 4 |
| 1.16.3 | 50947127195 | 710 compared. 24 of 27 chests the same as on 1.16.2, the other three, the first six and the hands read. Off: 1, 2, 3, 4 |
| 1.16.5 | 50933843575 | 710 compared, read. Off: 1, 2, 3, 4 |
| 1.17 | 50947127195 | 586 compared. 19 of 22 chests the same as on 1.17.1, the other three, the first six and the hands read. Off: 1, 2, 3, 4 |
| 1.17.1 | 50936673484 | 586 compared, read. Off: 1, 2, 3, 4 |
| 1.18 | 50947127195 | 585 compared. 19 of 22 chests the same as on 1.18.2, the other three, the first six and the hands read. Off: 1, 2, 3, 4 |
| 1.18.2 | 50941889389 | 585 compared, read. Off: 1, 2, 3, 4 |
| 1.19 | 50947127195 | 534 compared. 18 of 20 chests the same as on 1.19.2, the other two, the first six and the hands read. Off: 1, 3, 4 |
| 1.19.2 | 50936673484 | 534 compared, read. Off: 1, 3, 4 |
| 1.19.3 | 50936673484 | 500 compared, read. Off: 1, 3, 4 |
| 1.19.4 | 50925712830, 50927885574 | Read, before there was a comparison |
| 1.20.1 | 50936673484 | 431 compared, read. Off: 1, 4 |
| 1.20.2, 1.20.4, 1.20.6 | 50941255941 | 431, 374 and 356 compared, read. Off: 1, and 4 on 1.20.2 and 1.20.4 |
| 1.21.1, 1.21.3, 1.21.4 | 50925712830, 50927885574 | Read, before there was a comparison |
| 1.21.5 | 50941255941 | 290 compared, read. Right |
| 1.21.6, 1.21.8 | 50941889389 | 271 and 270 compared, read. Right |
| 1.21.10 | 50939973582 | 198 compared, read. Right |
| 1.21.11 | 50941889389 | 181 compared, read. Right |
| 26.1.2, 26.2, 26.3 | 50939973582 | 180, 149 and 28 compared, each the same to the pixel. Hands read |
| 26.4, 26.4.1 | 50937453409 | Offered nothing, joined as before |

What was off in those runs, all of it in the items and none in how a pack gets there:

1. As items, `cherry_leaves` (up to 1.19.3), `pale_oak_leaves` (up to 1.20.6) and `mangrove_leaves` (up to 1.18.2) were tinted green:
   the game colors a model by the item it is sent. *Right since.*
2. The light falls on `calibrated_sculk_sensor` (up to 1.16.5) and `shelf_mushroom` (1.15 to 1.16.5) from another side. 26.4.1 lights
   them from the front. 1.14 to 1.15.1 don't know that, and 1.15.2 to 1.16.5 light the wrong sides then, so up to
   1.16.5 the packs leave it out. *A little darker on one side.*
3. `piglin_head` (up to 1.19.2) is Refract's own model and had its ears closer to the head and sat a pixel too high;
   `decorated_pot` (up to 1.19.3) was darker. *Right since*, but for the pot up to 1.16.5, for the same reason as 2.
4. `ominous_bottle` shimmered as if enchanted, up to 1.20.4. *Right since.*
5. `honey_bottle` was red and purple. *Right since.*
6. `honey_block` was paler. *Right since.*

The copper golem statues, which have Refract's own model, lacked the tip of the antenna up to 1.21.8, and the straw bed its
loose straws. `wind_charge` shines a little purple up to 1.20.4, as the experience bottle it is there always does.

Seen again the same way since. The number is how many items are 6 or more apart from 26.4.1, where 0 is the same picture and 255 is
black against white. Most of those are blocks such as calcite, which 1.15 to 1.16.5 light a shade darker on every side.

| Version | Run | Compared | 6 or more apart | Seen |
|---|---|---|---|---|
| 1.9.4 | 51192230845 | 1117, of which 439 are the same to the pixel | 48 | The 16 maps, and what the game has itself: older spawn eggs, the structure block. Stone stairs were cobblestone and a pumpkin had a face, because these games have other things by those names. That is put right (`named` in [`files.js`](../../tools/textures/files.js)) |
| 1.11.2 | 51192230845 | 1091, of which 421 are the same to the pixel | 61 | The same |
| 1.12.2 | 51192230845 | 1042, of which 419 are the same to the pixel | 62 | The same |
| 1.13.2 | 51192230845 | 896, of which 376 are the same to the pixel | 34 | The 16 maps, and stairs, slabs and walls of diorite, granite and the like, which have the stone of 1.13.2 as the blocks beside them do |
| 1.14.4 | 50971830103 | 809, of which 328 are the same to the pixel | 4 | Leaves, honey and the bottles as in 26.4.1 |
| 1.15.2 | 50974390117 | 802 | 13 | Leaves, the ominous bottle and the piglin head as in 26.4.1. The pot and the sculk sensor are darker on one side |
| 1.16.5 | 50974390117 | 710 | 11 | The same |
| 1.19.2 | 50974390117 | 534 | 1, the wind charge | The same, and the pot as in 26.4.1 |
| 1.20.4 | 50971830103 | 374 | 0 | Leaves and the ominous bottle as in 26.4.1 |
| 1.21.3 | 50979986993 | 311 | 0 | The statues have their antenna and the straw bed its straws, as in 26.4.1 |
| 1.21.4 | 50979986993 | 301 | 0 | The same |
| 1.21.8 | 50979986993 | 270 | 0 | The same |
| 1.21.10 | 50979986993 | 198 | 0 | The same |

Worn armor in Mojang's own 1.21.3, 1.21.4, 1.21.8 and 1.21.10 (run 50979986993, scene `worn.json`, each picture read): copper is
copper on the player, in the player's own window, on armor stands, with a trim, and on a horse. Netherite is netherite on a horse. Iron, gold,
chain, turtle, elytra and netherite on a stand look as they always did.

The same scene on 1.20.1, 1.20.4, 1.20.6 and 1.21.1 (run 51211208467, the pictures of the player from the front, the player's own window, the stands and the
horse read on each): copper is copper on the player, in the window and on a stand, with none of the iron to be seen. With a trim of its own it is iron with
that trim, and on a horse it is iron.

The first three blocks, leaf litter, moss and torchflower, before there was a tool that finds them:

| | 1.8.9 | 1.16.5 |
|---|---|---|
| Mojang's own client, yes to the pack (run 50917225513, every screenshot read) | Drawn right: all four amounts of leaf litter, a patch with every facing, moss, torchflower, the items in a chest and in the hand. Real dead bushes, plates, saplings, infested bricks and note blocks look as they should. Leaf litter and moss placed by the player stay, and leaf litter dug by the player is gone on the server | The same, and the torchflower and amethyst shard as items |
| Mojang's own client with 1.8's setting left alone (run 50917919337) | Asked nothing, joined and stayed for 60 seconds | |
| Yes without a `server-resource-packs` folder (the same run) | **The game crashed** | Logs an error and goes on |
| No, in a real client (run 50903433349, with an earlier pack) | Plays on with today's stand-ins | The same |
| Real terrain, view of 10 chunks, answer after 3 s | 473 chunks, all within 0.8 s of the answer, no time-budget fault | The same |

The other answers, in Mojang's own 1.14.4, 1.16.5, 1.20.1 and 1.21.4, one for each way the game asks. The game was asked once
in every run and stayed in, and the first chest, the mace's lines and the mace in the hand were read:

| | 1.14.4 | 1.16.5 | 1.20.1 | 1.21.4 |
|---|---|---|---|---|
| No (run 50947963794) | Plays on with the stand-ins | The same | The same | The same |
| Yes, and the download fails (run 50964652772) | Says nothing and plays on with the stand-ins | The same | Asks "Server resource pack couldn't be applied": *Proceed* or *Disconnect*. After *Proceed* the player plays on with the stand-ins | Says "1 out of 1 pack(s) failed to download" in the corner and plays on with the stand-ins |

**A server with a pack of its own** (`resource-pack` in `server.properties`, here with a pink diamond) asks before the player is in the
world. Before the two were [made into one](#one-pack-out-of-the-servers-and-ours) players up to 1.20.2 got the server's alone. In Mojang's own 1.8.9, 1.12.2, 1.16.5 and 1.20.1 (run 50968969409), 1.14.4 and
1.18.2 (run 50969586583) and 1.20.2 (run 50970973162), the player took 35 seconds to say yes and then joined. The diamond was pink and the newer items
were stand-ins, in the chest and in the hand. 1.8.9, 1.12.2, 1.16.5 and 1.20.1 were also left at the question for almost five minutes, and
stayed (run 50967698805). Up to 1.20.1 the game used to leave after 30 seconds, see [the step's notes](../steps/notes/s763_764.md).

From 1.20.3 on the player gets both, with the server's on top. In Mojang's own 1.20.4, 1.20.6 and 1.21.1 (scene `beneath-own.json`, run 50980829723, the question, the blocks, the chest
and both hands read on each) the game asked once about both packs. The server's pack there makes the diamond, the saddle, the poppy and the TNT block pink:

- The two harnesses are pink like the saddle, and the red shrub and the open eyeblossom like the poppy, each under its own name. The other 18 newer items show their own look.
- On 1.21.1 a resin block, which is lent a state of TNT, stands as red terracotta, as it does without a pack. Sulfur, pale moss, resin bricks and poplar planks show their own look.

The same on 1.21.3, 1.21.4, 1.21.11 and 26.3 (scene `beneath-own-newer.json`, run 50989240954, all 28 pictures read), where the server's pack changes the saddle, the TNT block and two slabs:

- The diamond and the saddle are pink in the chest, in the hand and in the toast, and every newer item shows its own look, the harnesses too: from 1.21.2 on an item has a model of its own name.
- Poplar planks and either sulfur (1.21.3) or cinnabar (1.21.4 and 1.21.11) are lent a state of those slabs and stand as spruce planks and terracotta, and on 26.3 chiseled packed ice stands as packed ice. The other newer blocks show their own look.
- The TNT block is pink up to 1.21.4 and checkered on 1.21.11 and 26.3. That was our test pack: those games don't give a block an item's picture. It has a picture for blocks now.

Not tested yet: 1.16.2, 1.16.3 and 1.21 with blocks (they share a pack with 1.16.5 and 1.21.1), a player's own packs on top, clients with mods such as OptiFine,
and a server in online mode.

Known gaps:

- On 1.8.9 the item is a full block to the game: it won't place it in the space the player stands in, and
  a full block flashes up for one round trip. Torchflower and amethyst shard items keep their old look.
- A game puts a server's pack above the player's own, and takes an item's model from one pack only. So on 1.14 to
  1.21.1 a player whose own pack changes the *model* of a stand-in item sees Minecraft's own model for it. Own
  textures stay.

## One pack out of the server's and ours

Many servers have a resource pack of their own, and a game up to 1.20.2 holds only one server pack. From 1.20.3 on that needs no joining (section 2). For the older ones the
plugin makes one pack out of the two (`engine/textures/joined.calx` and `joining.calx`, `plugin/joined.calx`), and changes the address and the checksum in the server's own question on its way to the
player (`engine/steps/s777_778/packs.calx`). The player is asked once, and the answer goes to the server as the answer about its own pack, so a pack that is required stays required.

**What is in it.** The server's zip byte for byte up to its list of files, then those of Refract's files whose path the server's pack doesn't have, then one list for both. No file is
unpacked, changed or mixed: on the same path the server's stands. So a newer item or block keeps its stand-in where the server's pack has a file it needs, by the same rule as
beneath a server's pack (`Search`). On 1.9 to 1.13.2, where how worn an item is tells its look, that is every look on an item whose model the server's pack has.
The one exception is a `pack.mcmeta` written for newer games only, which an older one can't read: Refract's goes in its place.
Only a plain zip is taken. One that is encrypted, in several parts or in the 64-bit form, or has no `pack.mcmeta` or two, goes out alone as it is.

**When.** The first player of a version gets the server's pack alone and starts the work, and the next one gets both. What it was made of is kept in `textures/joined`: `known.txt` has the address, and for each version
the SHA-1 of the server's list and of the joined pack. At the next start the plugin [looks into the server's pack](#2-other-packs-refusals-and-failures) again and puts last time's joined one up if nothing has changed, before anybody has joined.
If the server's pack has changed, the joined one is made again and the old one deleted.

**How.** `joining.calx` takes the server's pack in pieces, one a call, and never has a word for each of its files, which can be tens of thousands:

1. The list at the end of the pack goes through 128 KB at a time, for the files that Refract's has too and for the place of `pack.mcmeta`.
2. The files before it are added to the new pack 256 KB at a time, as they are.
3. Behind them go those of Refract's files that the server's pack doesn't have, then the server's list, a piece at a time and as it is, then the lines of Refract's files.

A piece is asked of the server's web server as that part of the file and stays in the folder, so each byte of the files is fetched once, for all versions together and across restarts. A step that gets no answer, because Calcite dropped a call that took too long or the web server didn't
reply, is taken again, as with Refract's own packs ([how it works](#how-it-works)): two of them within a minute at most, because Calcite turns a plugin off after five faults in that time. If one stays without an answer
after four more tries, the players get the server's pack alone until the next start.
A web server that can't hand out part of a file gives all of it to each piece, so there only a pack up to 1 MB is taken.

**What can go wrong is the owner's pack**, so any failure leads back to the server's question as it was, with a line in the log. A player whose download of the joined one fails is offered the server's own.

- **The server's own port hands out the whole pack**, which is why there is a limit, `newer_textures_joined_mb`: 25 as it comes, 50 at most. A game keeps the file, so each player costs that once. A server in a data center doesn't
  notice, but at home with 20 Mbit/s up 25 MB takes ten seconds, in which everyone else's game may lag. 1.8.9 takes no pack over 50 MB (52,428,800 bytes), and Calcite publishes none over 64 MiB.
- **Disk.** There are 16 packs of Refract's up to 1.20.2, and Calcite keeps a copy of each that is up. So with every version seen a pack of 10 MB takes 320 MB, one of 25 MB 800, and once more its own size for its pieces. Each is made only when its first
  player comes. A plugin may have 512 MiB up at a time, which a pack of 50 MB reaches with ten versions: players on the eleventh get the server's own alone.
- **A plugin's pack**, sent in play, comes after the server's and takes its place up to 1.20.2. Those players see stand-ins.
- **1.8** follows `newer_textures_1_8`: the question that crashes a game without the folder is the server's own there, and Refract's changes nothing in it.
- The file is the owner's work. It stays in the server's folder and goes to its players only.

What was looked at, all on Calcite's nightly of 2026-12-22:

| What | Result |
|---|---|
| **Bots** on 1.8.9, 1.12.2, 1.13.2, 1.16.5, 1.18.2 and 1.20.2 (`textures.js`, runs 51080892643 and 51080902238), on a server whose pack changes an item that lends its look and from 1.13 on the block leaf litter borrows: the first player, then a yes, a no and a download that fails, then a restart | Verified end to end. The first gets the server's pack alone, a yes shows both, a no and a failed download the stand-ins, and after the failed one the server's own is offered. The server's files are in the joined pack as they were. Its web server is asked for each byte once, but for the 22 at the end, and for the end again after the restart |
| **Mojang's own client** on 1.8.9, 1.12.2, 1.16.5, 1.20.1 (run 51079436496), 1.20.2 (run 51080371582) and 1.13.2 (run 51081175096), on a server whose pack paints a diamond, the saddle, the poppy and TNT pink (scene `beneath-own.json`, each picture of the blocks, the chest and the hand read) | Verified end to end. One question, one download, and nothing said twice. What the server painted is pink. What stands on it is a stand-in: from 1.14 on harnesses on the saddle, everywhere red shrubs on the poppy, resin on 1.20.1 and pale moss on 1.16.5 on the TNT. The rest shows its own look |
| **A real block that lends its state**, in Mojang's own 1.12.2, 1.13.2, 1.18.2 and 1.20.4, on a server whose pack changes `note_block.json` and `tripwire.json` (scene `own-block-file.json`, before the search went by the lender's file in run 51183994466 and after in run 51184000031, all 21 blocks read on each) | Before, on all but 1.12.2, each of the 14 real blocks showed as a newer one: two cobblestone slabs on each other as basalt, a creaking heart or polished cinnabar. After, each shows as itself, the newer blocks beside them keep their looks, and the note block is what the server's pack makes of it. 1.12.2 shares neither file with Refract's pack and was right before |
| **A player who takes 35 seconds to say yes** on 1.12.2, 1.20.1, 1.20.2 and 1.21.1 (`textures.js --slow-answer`, run 51080371582) | Let in, and never without a word for longer than 15 seconds |

## The newer sounds

From 1.9 on a server can have a game play a sound by its name, and a pack can bring recordings under names of its own. So Refract has a second table
beside the looks: `engine/gen/sounds.bin`, written by `tools/textures/sounds.js` from Mojang's own lists. It says for each group of versions which of 26.4.1's sounds
they lack, which recordings those need, and under which SHA-1 Mojang hands each one out. Names, sizes and sums are all that is in Refract.

**Which ones.** A player downloads 5 MB at most. What a recording is worth is how often its sound is heard (`tools/textures/sounds.txt`: steps, digging and a mob's own
noise first, a disc last), and a second recording of the same sound is worth less than the first. What a game has itself is named in the list and not brought. Nothing else of
`sounds.json` is changed: the pack has a namespace of its own, `refract`, so it stands in the way of no game's sound and no other pack's.

| From | A player gets | How |
|---|---|---|
| 1.20.3 | two packs, asked about in one question | The sounds are a pack of their own with a UUID of their own. Two packs offered in the same tick are one question, one download and one reload (*read in 26.4.1's own classes*, and played on 1.20.4, 1.21.4 and 26.2) |
| 1.9 to 1.20.2 | one pack | Such a game holds one. Refract's, with the sounds behind the textures. If its download fails, the one without the sounds is offered |

**Making one** (`engine/textures/gathering.calx`, and `plugin/sounds.calx` for what it needs of Calcite). The first player who could use a pack has it made: 40 to 640
recordings, each a file of its own at `resources.download.minecraft.net`, 16 at a time at most. Each is checked against its SHA-1 and goes behind the ones before in the
file, then the list of sounds, then the zip's own list. Calcite gives all calls of a plugin in one tick 10 ms together, and what a call over that did has not happened, so what is remembered
says which answers are still to come, and one that stays away is asked for again. On our machine a pack is there three seconds after the player. It stays in `textures/sounds`, and the next start only checks and serves it.

**What a player is told.** Once the game says it has the pack, a sound the pack has goes out as `refract:block.deepslate.step` instead of its stand-in (`textures.sounds`, `types/sound.calx`), at
once after the answer and never before. A no, a failed download or another plugin's pack in its place leaves everything as it was.

**Subtitles** (`engine/textures/subtitles.calx`). A sound's subtitle is the game's own if it has those words, or else a short English one of ours, since a game shows a key it doesn't know as it is.

**How sure.** Every sound for every version by the client's own schema, with and without the pack (`sounds.js`). Bots on eleven versions compare each recording they get with Mojang's SHA-1, and say no, lose
the pack and come back after a restart (`textures.js --sounds`). Mojang's own games with the pack say in their logs which recording they play for each of the 2,049 sounds ([REAL_CLIENTS](REAL_CLIENTS.md#scenes), `pack=sounds`).
Nobody has listened to them.
