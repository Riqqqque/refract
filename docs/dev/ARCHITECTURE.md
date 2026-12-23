# Architecture

Refract translates the Minecraft Java Edition protocol between versions. This document fixes the
layout, the vocabulary and the contracts between parts. If you change a contract, change this
file in the same pull request.

## Goals

1. **Correct first.** A client of version C on a server of version S behaves as it would on a
   real server of version C, as far as the two versions allow.
2. **One installable plugin.** Calcite hosts the engine. The command-line tools test it.
3. **Faster than a step chain usually is.** A packet whose layout is the same in both versions
   costs one table lookup and no decode. Registry IDs map through flat tables.
4. **A new Minecraft version is one new step.** Nothing else has to change.

## Vocabulary

| Word | Meaning |
|---|---|
| protocol | A protocol version number, such as 47 (1.8) or 779 (26.4.1). Only release versions count. |
| server version (S) | The protocol the backend server speaks. |
| client version (C) | The protocol the connecting client speaks. |
| step | The translator between two adjacent release protocols `lo < hi`. Named `sLLL_HHH`, zero-padded to three digits: `s047_107`, `s778_779`. |
| chain | The steps between C and S, in order. |
| down | Server newer than client (S > C). Clientbound packets go from `hi` format to `lo` format, serverbound from `lo` to `hi`. This is what ViaBackwards and ViaRewind do. |
| up | Server older than client (S < C). Clientbound goes `lo` to `hi`, serverbound `hi` to `lo`. This is what ViaVersion does. |
| state | `Handshake`, `Status`, `Login`, `Configuration`, `Play` (`engine/state.calx`). |
| bound | `Serverbound` or `Clientbound`. |
| packet name | The packet's name in minecraft-data's `protocol.json` for that version (for example `map_chunk`, `keep_alive`). See "Packet identity". |
| host | Whatever feeds the engine packets: the plugin or `xlate`. |

Calcite is always among the newest versions, so **down is the priority direction** and must
cover the whole range 47 to 779. **Up** matters when a client is newer than the Calcite build it
joins (for example a 26.4.1 client on a 26.3 server), so it is required for steps from 777 on and
optional below that.

## Release protocols

52 protocols, 51 steps:

```
47 107 108 109 110 210 315 316 335 338 340 393 401 404 477 480 485 490 498 573 575 578
735 736 751 753 754 755 756 757 758 759 760 761 762 763 764 765 766 767 768 769 770 771
772 773 774 775 776 777 778 779
```

| Protocol | Versions | | Protocol | Versions |
|---|---|---|---|---|
| 47 | 1.8 to 1.8.9 | | 755 | 1.17 |
| 107 | 1.9 | | 756 | 1.17.1 |
| 108 | 1.9.1 | | 757 | 1.18, 1.18.1 |
| 109 | 1.9.2 | | 758 | 1.18.2 |
| 110 | 1.9.3, 1.9.4 | | 759 | 1.19 |
| 210 | 1.10 to 1.10.2 | | 760 | 1.19.1, 1.19.2 |
| 315 | 1.11 | | 761 | 1.19.3 |
| 316 | 1.11.1, 1.11.2 | | 762 | 1.19.4 |
| 335 | 1.12 | | 763 | 1.20, 1.20.1 |
| 338 | 1.12.1 | | 764 | 1.20.2 |
| 340 | 1.12.2 | | 765 | 1.20.3, 1.20.4 |
| 393 | 1.13 | | 766 | 1.20.5, 1.20.6 |
| 401 | 1.13.1 | | 767 | 1.21, 1.21.1 |
| 404 | 1.13.2 | | 768 | 1.21.2, 1.21.3 |
| 477 | 1.14 | | 769 | 1.21.4 |
| 480 | 1.14.1 | | 770 | 1.21.5 |
| 485 | 1.14.2 | | 771 | 1.21.6 |
| 490 | 1.14.3 | | 772 | 1.21.7, 1.21.8 |
| 498 | 1.14.4 | | 773 | 1.21.9, 1.21.10 |
| 573 | 1.15 | | 774 | 1.21.11 |
| 575 | 1.15.1 | | 775 | 26.1 to 26.1.2 |
| 578 | 1.15.2 | | 776 | 26.2 |
| 735 | 1.16 | | 777 | 26.3 |
| 736 | 1.16.1 | | 778 | 26.4 |
| 751 | 1.16.2 | | 779 | 26.4.1 |
| 753 | 1.16.3 | | | |
| 754 | 1.16.4, 1.16.5 | | | |

The generated `engine/gen/versions.calx` is the authority. This table is for people.

## Repository layout

```
engine/                 Calx package `refract`. The translation engine. No I/O, no host types.
  refract.calx          Package root: `atlas()`, the catalog of protocols, names and steps.
  state.calx            State, Bound, Dir and Side.
  wire.calx             Reader and Writer for the wire format.
  frame.calx            Packet framing and the compressed frame format, as pure functions.
  nbt/                  NBT as the protocol carries it, every era.
  text/                 Chat components: legacy strings, JSON, NBT.
  version.calx          Version lookups on top of gen/versions.
  types/sound.calx      What an older game plays for a sound: by its own number, or by name, and as loud and high as the newest one (gen/loudness.calx).
  step.calx             The Step contract and what a handler may do.
  pipeline.calx         Chain building, dispatch, the passthrough table, the host API.
  pipeline_test.calx    The engine tested on a made-up chain of three protocols.
  stand_ins.calx        The real names of mobs a client only has a stand-in for, and the hearts of mounts.
  whole.calx            What an older game can't keep of a stack, given back when a creative player hands it back.
  dig_speed.calx        The server's digging speed for blocks a client only has a stand-in for.
  spyglass.calx         The narrow view through a spyglass, for a client that has none.
  world_events.calx     The sound, the smoke and the sparks of what happens in the world and an older game has no word for, and what a block sounds like that breaks (gen/breaks.calx).
  explosions.calx       The sound, the cloud and the smoke of an explosion, for a game that shows them all alike.
  unheard.calx          The thunder, the gear that breaks and, on 1.8, what is picked up, which today's server leaves to the game and an older game to the server.
  played.calx           What an item in use sounds like where today's server tells everybody and an older game has played it already, or the other way round: flint and steel, armor, a saddle, a burp.
  own_hands.calx        What 1.8 doesn't hear of the player's own hands: blocks put down (gen/places.calx), buttons, a hoe; and up to 1.12.2 an axe on a log.
  mob_clicks.calx       What an older game does by itself to a stand-in and a mob it is used on, put right.
  early.calx            Keeps a mob back until a client up to 1.13.2 has the chunk it is in.
  moods.calx            Hearts and smoke over a mob whose stand-in can't have them.
  whereabouts.calx      Where a mob is after the server has moved it, for the two above.
  steady.calx           Keeps back the answer to a click if a client up to 1.16.5 shows just that already.
  guess.calx            What such a client shows after a click, by the rules of its own game.
  checksums.calx        What a client from 1.21.5 on means by the checksum of a stand-in it clicks on.
  kept_packs.calx       Which resource packs a client has, so that it keeps them when the server restarts under it.
  session.calx          Per-connection storage and per-side protocol states.
  settings.calx         The operator's settings: the catalog, and one connection's values.
  diag.calx             What one connection lost, consumed or substituted, for debug mode.
  words/                Texts an older client can show: which translation keys each version knows
                        (GENERATED by tools/words) and English for the others.
  gen/                  GENERATED by tools/datagen. Never edited by hand.
  mappings/             Registry ID mapping: loader, lookup API and GENERATED data.
  types/                Shared codecs for types whose wire form changes by era:
                        items, chunks, entity metadata, particles, recipes, tags, commands.
  steps/sLLL_HHH/       One folder per step. All 51 exist from the start; an unwritten step
                        is a stub that only does the default. `entry.calx` is its entry.
  steps/example/        The worked example that docs/dev/STEPS.md quotes. Not a real step.
  steps/all.calx        The list of steps. GENERATED by steps/make-stubs.mjs. Never edited by
                        a step's own pull request.
  steps/make-stubs.mjs  Makes a stub folder for every step that has none, and all.calx.
plugin/                 The Calcite plugin, ID `refract`.
tools/datagen/          Calx package `refract_datagen`. Reads minecraft-data and data/supplement,
                        writes engine/gen and docs/steps/diff, and the registry mapping data
                        under engine/mappings with its review reports in docs/steps/mappings.
                        The reviewed mapping rules are in tools/datagen/mappings;
                        docs/dev/MAPPINGS.md describes the mapping side.
tools/supplement/       Scripts that build data/supplement from Mojang's data reports.
tools/registries/       Reads data/registries from Mojang's servers.
tools/texts/            Asks the games which texts they can read.
tools/words/            Makes the table of translation keys in engine/words.
tools/displays/         Makes the table of what an armor stand wears for a block display, in engine/steps/s761_762.
tools/semantics/        Reads from the jars what the numbers mean, for data/semantics.
tools/brand/            Draws the pictures in assets/brand, and the lettering of the chart.
tools/xlate/            Calx package `refract_xlate`. Command-line translator for tests.
tests/harness/          Node harness: bot clients, packet validation, backend control.
tests/fixtures/         Recorded and generated packets used by tests.
data/supplement/pc/     Version data in minecraft-data's format for versions it lacks.
data/registries/        What each version of the game itself calls its blocks, items, entities and so on, by number.
data/semantics/         GENERATED by tools/semantics. Enums, registries and entity data by version.
docs/dev/               This document and the other developer docs.
docs/steps/diff/        GENERATED structural diff per step.
docs/steps/notes/       Written notes per step: what changed and what a client expects.
upstream/               Proposal and patches for Calcite.
```

Every folder has one owner at a time (see AGENT_GUIDE.md). A pull request changes only folders its
task owns.

## Packet identity

A packet is identified by `(protocol, state, bound, id)`. Across versions the same packet is
recognised by **name**:

- The name of a packet in a version is its name in that version's `protocol.json`, from
  minecraft-data or from `data/supplement/pc`.
- Across a step, a packet with the same name on both sides is the same packet unless the step
  says otherwise. A step lists renames, packets only `lo` has and packets only `hi` has.
- Supplement files continue minecraft-data's naming. They also record each packet's vanilla
  registry name, so Calcite's own names can be matched.

`engine/gen/packets.calx` exposes the names in ID order:

```calx
/// The packets of `protocol` in `state` going `bound`, by name, in ID order: a packet's ID is
/// its index. Empty for a protocol Refract doesn't know or a state that version lacks.
pub fn packet_names(protocol: i32, state: State, bound: Bound) -> List<String>
```

and `engine/gen/versions.calx`:

```calx
/// Every release protocol Refract knows, ascending.
pub fn protocols() -> List<i32>
/// The newest game version that speaks `protocol`, such as "1.8.9", or none.
pub fn game_version(protocol: i32) -> String?
```

Until the generator's output is merged, the engine carries a hand-written stub of both files with
the same signatures and a few versions in it.

## The engine

### Steps

A step lives in `engine/steps/sLLL_HHH/` and describes one adjacent pair. For each direction
(`down`, `up`) and each `(state, bound, packet name on the source side)` it gives one of:

| Action | Meaning | Cost |
|---|---|---|
| same | The body is byte-identical on both sides. Only the ID may differ. **This is the default** for a packet whose name exists on both sides and which the step does not mention. | None |
| rename | Same body, different name on the other side. | None |
| rewrite | A function reads the body in source format and writes it in destination format. | Decode and encode |
| drop | The other side has no such packet and needs nothing in its place. | None |
| custom | A function that may emit any number of packets toward the client and toward the server, read and write the step's connection storage, and ask for a state change. | Whatever it does |

A rewrite or custom can have a quick handler that looks at the packet first, for the small packets that come most often (STEPS.md, "Quick handlers"), and it says which metadata packets can go by it (STEPS.md, "Plain metadata"). A chunk is taken apart once and put together once for all the steps in a row that can take it so (STEPS.md, "A chunk in one piece").

A step must give an action for every packet that exists on only one side. `calx test` on the step
fails if one is missing. A packet without one is **unhandled**. A stub is a step with no actions
at all: packets with the same name on both sides pass as "same" and every other packet is
unhandled.

How to write a step, with a worked example, is in [STEPS.md](STEPS.md).

A handler receives a context that gives it:

- the two protocols and the direction;
- a `Reader` over the source body and a `Writer` for the destination body;
- the step's own typed storage for this connection (`session.calx`);
- the registry mapping tables for this step (`mappings/`);
- the operator's settings for this connection, `ctx.flag`, `ctx.number`, `ctx.names` and `ctx.text`
  ([Settings](../../plugin/README.md#settings));
- a way to emit extra packets, toward either side, in the format of **this step's** side. A
  packet emitted toward the client by step N still passes through the steps below N.

A handler never does I/O, never blocks and never keeps a reference to the reader after it returns.

### States

The two ends of a connection are not always in the same state. Protocols before 764 have no
Configuration state, so while a 764 server configures a 763 client, the server's side is in
Configuration and the client's side is in Play. The engine therefore keeps a state for every
protocol of the chain (a *node*), and for each node one per bound, since a real connection
switches its two directions at different moments.

- A packet's ID is read in the state of the node it is at, and a step's action is looked up in
  the state of the side the packet comes from.
- The engine follows the packets that change state in vanilla, by name, as they pass each node
  (`engine/pipeline.calx` lists them). A handler overrides that with `ctx.set_state`.
- A packet a handler sends gets its ID in the state its destination node is in at that moment.
- The handshake has the same layout in every protocol, so the engine handles it itself: steps
  never see it, and the copy sent to the server carries the server's protocol number.

### Pipeline

For a connection with client C and server S the pipeline builds the chain once. For each
`(state, bound, id)` on the source side it precomputes an entry: the ID on the far side and the
list of handlers that are not `same` or `rename`. If that list is empty the packet is forwarded
with the new ID and its body untouched. Entries are built per `(C, S)` pair and shared between
connections.

A packet that does meet handlers jumps from one to the next (`Legs`), and all the pipeline asks about it at a node lies in one row
there (`Stop`). A handler sends by name, and `Node.places` says where a name is. An entity's movement comes hundreds of times a second for
each player, and with many of them on a server every table it reads beyond those has left the processor's cache.

What looks at a server's packet before the steps do (stand-ins' names, notes on stacks, what the player digs with, picks, mounts, sounds)
has its IDs in `Routes.looked_at`. A packet that isn't there goes straight to the steps, so something new that looks has to be added
there too.

The host API is small:

```calx
var catalog = refract.atlas()                 // once per thread
var t = try Translator.new(mut catalog, client_protocol, server_protocol, Mode.Lenient)
var out = Output.new()                        // once per connection

match t.clientbound(id, body, mut out) {      // and t.serverbound(...)
    Routed.Forward(new_id) => ...,            // send `body` as it is, under `new_id`
    Routed.Translated => ...,                 // send what `out` holds
}

t.client_state(bound)                         // the state of the client's end, per bound
t.server_state(bound)                         // the state of the server's end, per bound
t.set_node_state(node, bound, state)          // for a host that ran the login itself
t.configure(settings)                         // the operator's settings; the defaults otherwise
t.diagnose()                                  // start keeping t.diagnostics (debug mode)
```

The plugin starts the chain with `set_state` and
`set_node_state`: every node from 764 on in Configuration, every node before 764 in Play, both
ways, as the two ends are once the logins are over.

- **`Atlas`** is the catalog a translator is built from: the protocols, their packet names and
  the steps. It caches the tables it builds, per `(C, S)`, and every translator made from it
  shares them. Tests build their own from made-up protocols. It holds the steps' handlers, so it
  is not `Send`: a host with several threads makes one per thread.
- **`Translator.new`** fails with an error naming the gap: an unknown protocol, a protocol in
  the chain without packet names, a missing step, or one that does not translate in the direction needed. Steps that
  tests make up are looked over for mistakes as they are loaded. Refract's own are looked over by a test (`Atlas.tested`), because
  every player who joins has the chain built anew. In **strict** mode it also fails if any step of the
  chain leaves a packet unhandled, and lists every such packet. In **lenient** mode an unhandled
  packet is dropped, counted and reported when it arrives.
- **`Routed.Forward`** is the passthrough: nothing was decoded, copied or allocated, and the
  host forwards the bytes it already holds. It is returned whenever the precomputed entry says
  so and every node of the chain is in the same state.
- **`Output`** holds the packets to send to the client, the packets to send to the server,
  whether the connection must close, with a reason, and the problems. A host passes the same one
  to every call, so its buffers are reused. Its `asks` are blocks a step wants told
  (`ctx.ask_block(at)`), for when the server refused something without saying what is there. The
  host answers by sending the client that block as the server would, through `clientbound` like
  any other packet. A host that can't may ignore them. The plugin sends the positions to
  the player's region and reads the block there (`plugin/blocks.calx`). `around` is the same for the
  six blocks beside a place (`ctx.ask_around(at)`), which a client with a texture pack may have changed by
  itself. There the plugin tells only those the pack uses that way and that have air beside them, so nothing a server
  hides from its players is given away.

  Its `digs` are blocks the player has started to dig, asked for in the same way. For these the
  answer is a `custom_payload` on `dig_speed.CHANNEL` with the block and the tool, which goes no
  further than the engine.

  `remember` and `recall` are what a step wants remembered about the player, and that it wants to know it
  (`ctx.remember(what)`, `ctx.recall()`). The host answers a `recall` with a `custom_payload` on the engine's own
  channel, which the step takes. The plugin keeps the text with the world, under the player's UUID (`plugin/memory.calx`).

A step can also say that a packet may wait (`Ctx.to_client_later`). Calcite gives one call 20 ms, and
a player's whole recipe book is written anew by up to 40 steps. So are the advancements. Those of the recipes, which
the game never shows, end in step s772_773, but a data pack can have a thousand of its own. So `engine/later.calx` keeps it and
takes it a few steps further in each call, up to `later.WORK` bytes, while other packets pass it.
It leaves in the `Output` of a later packet, whichever way that one goes. What the server tells of
the recipe book, of advancements and of its commands goes that way from where it enters the chain
(`pipeline.IN_STAGES`). An operator's commands are 35 KB, and more with every plugin. The list of recipes goes that way
too: it has only 4 KB, but each recipe makes a stack that every step reads and writes anew. A test keeps an eye on the slowest call of
each version ([TESTING.md](TESTING.md#the-slowest-call)).

Some packets a step sends by the hundred, and they differ only in a few places: the displays over a town's newer blocks have an ID and a
place of their own, and a model, of which there are some dozens. A step sends those with `Ctx.to_client_alike` and says where the places
are (`engine/alike.calx`). The first of a kind goes down the chain with marks there. What comes out at the client's end is kept, and the places
of all others are filled in there, so 16 steps cost no more than one. If a mark comes out changed or not at all, that kind goes through the steps
like any packet.

Full shulker boxes are shortened for the same reason, before the first step sees them ([MAPPINGS.md](MAPPINGS.md), "Creative
stacks").

A long text goes through every step, and a book is a hundred of them. So nothing looks at a text letter by letter when there
is another way: `Reader.java_string`, `Writer.java_string` and `json_text.add_string` look at eight bytes at once, in the loop
itself, and copy what needs no change whole.

One thing is not a step's: a client that shows a mob as another one is sent the mob's name with it.
The engine adds that packet where the spawn enters the chain, and the steps translate it like the
server's own ([MAPPINGS.md](MAPPINGS.md), "Stand-ins and their names").

Another is how fast a block is dug. The client works that out from the block it is shown, so for a
stand-in it is wrong by up to five times. With Refract's pack it goes by the block that carries the
look instead (`textures.looks`). While such a dig lasts, `engine/dig_speed.calx` gives the client a
digging speed that makes both take as long: a modifier on `block_break_speed` from 1.20.5 on, haste
and mining fatigue without a picture before. It writes these packets as the server would and
the steps translate them. It watches the server's own effects and modifiers to put them
back afterwards, so the host has to tell the engine the time (`clock`) while `times` says so. A block the
client breaks at one click is gone before any speed gets there. For that one the engine tells the server at
once that the dig is done, which has the server dig on by itself until its own time is up, and shows the
client the block again if that takes long. From then on a speed does help: a player who keeps the button down digs it, with cracks,
for as long as the server still needs. From 1.19 on the client puts every such block back by itself, so there that goes for the quicker ones too. How hard every block of every version is comes from the games ([tools/blocks](../../tools/blocks/README.md)).

A third is what a game does by itself when its player clicks a mob. It goes by the item it shows: an orange candle
shown as a dye colors a sheep up to 1.15.2, and a bucket of powder snow becomes milk at a cow on every version that shows it as a
bucket. It goes by the mob it shows too: a strider that is a cow gives milk, and a goat that is a sheep takes a dye.
The server did none of it and says nothing. So `engine/mob_clicks.calx` follows what the server puts in the
hotbar and the off hand, and after a click on a mob with a stand-in, or on a mob that is one, the client gets that stack again, and up to 1.15.2
the sheep's color, the goat's white wool and the pig's saddle.

Another is what a game does with a mob it gets before the chunk the mob is in. Up to 1.13.2 it puts it in a queue, where the first one whose chunk never comes
is tried again and again and nobody behind it gets a turn. The player then sees none of them until they change worlds. A server of that time never sent a mob
so early, and a newer one does, since its own client keeps the two apart. So `engine/early.calx` follows which chunks the client has, and keeps a mob back with
all the server says of it until its chunk is there. That happens in the server's format before the first step, so the steps see a mob that came later.

A fourth is a click in a window. A client up to 1.16.5 shows the result at once and doesn't say what it shows, so the server answers each
click with the whole window. That is as old as the way back is long, and undoes on the screen what the player has clicked since.
`engine/steady.calx` follows what the client shows, works each click out as the client does (`engine/guess.calx`), and drops an answer that says the
same to the byte. If the two differ, or it isn't sure, the answer goes out as before. To know which clicks were made before something
got to the client it sends a `transaction` behind each change of a window, with up to eight on their way, and takes the client's answers. How many of an item go in a slot in each game comes
from minecraft-data (`mappings/stack_sizes.calx`).

From 1.17 on a click says what the client shows, and the server is quiet if that is right. Since 1.21.5 it says so with a checksum of each component. The
mark that names the item behind a stand-in is one of them, and no step can read it there. So `engine/checksums.calx` notes the marks on their way to the client under
the checksum the client will make of them, and puts what they say in the place of the checksum in a click. The steps then take the marks off as they do up to 1.21.4.
What is in a bundle also goes up as a checksum, because the client works out by its own rules what a click puts in. The server mostly can't match it, and sends the bundle again. So the last step
leaves it out where a click only moves the bundle (`engine/steps/s777_778/bundles.calx`).

A fifth is a middle click in creative. Up to 1.21.3 the client picks by itself, from the block it is shown, and only says which item is in the hotbar now, so a
newer block gave its stand-in, or the block that lends it its place in Refract's pack. When one plain item comes to the hotbar, `engine/picks.calx` asks the host for
the blocks in the player's line of sight (`Output.picks`), up to the first that nobody can aim past. If one of them goes to this client as something that gives
that very item, both sides get the real block's. If that is in the hotbar already, it is taken in hand, as 26.4.1 does. The creative window sends the
same packet when a player takes the stand-in itself out of it, so what was changed is changed back if the window closes before the player has turned, hit or built.
What each block gives is in `engine/gen/picks.calx` ([tools/blocks](../../tools/blocks/README.md)).

A sixth is a bucket, and what else aims for itself: a bottle, a boat and a lily pad. The game uses them before the server has a say, and up to 1.20.4
within 5 blocks, where the server's reach is 4.5. When the server doesn't do the same it only says the number of the use, at which a client from 1.19 on takes
back what it did to a block. So once that number comes, `engine/pours.calx` gives the client the stack in its hand again if the server still has it there, and
asks the host to tell the client the first free slot, where the game puts what it fills of several, and up to 1.18.2 the blocks along the look the use was sent with
(`Output.looks`).

A seventh is a door or a tall plant the server refuses, under spawn protection or because a plugin does. Up to 1.18.2 the game keeps both halves it placed by itself, and the server
sends only the block clicked and the one beside it. So `engine/halves.calx` asks the host for the place of the upper half once the number comes (`Output.halves`).
From 1.13 on such a game also joins the blocks around to what it places, and parts them from what it digs, and leaves them so when the server sends the block. So the host
looks at each block placed as well (`Output.tried`): where the server's world doesn't have it, the client is told the blocks around. Only then, as a block told a
moment too early would take back what the player has done since. A block that comes back after a dig brings those beside it along, and in creative, where the first hit breaks
a block, it comes back as soon as the server is through.

Up to 1.16.5 a spyglass is a compass that does nothing, though the server knows when the player looks through it. Those games widen and narrow the view by how fast the
player is: the attribute `movement_speed` over the walking speed in `player_abilities`, which they use for nothing else. So when the server says that the
player uses the spyglass in their hand, `engine/spyglass.calx` sends a walking speed below zero, and the view gets as narrow as it can, a tenth, which is
just what a spyglass does in the newer games. When it is let go the client gets the server's own again.

The hearts over an animal that is fed are the game's too. The server only sends a number, and the game draws them if that kind of mob can have any. A squid
has none, and up to 1.21.10 a nautilus is one. So `engine/moods.calx` follows the few mobs whose stand-in has none, and sends an ordinary
cloud of the same particles behind such a number.

A handler that fails drops its packet and reports it. Nothing a client or a server sends makes
the engine panic or loop: handlers that keep answering each other are cut off, and a packet from
the client that holds more than `pipeline.CLIENT_WORK` is dropped like one that fails. The host
decides whether to disconnect. The plugin logs the first error per connection.

### Registry mappings

`engine/mappings/` gives every step lookup tables between its two versions, which all players share and nobody unpacks, per registry
(block states, items, entity types, particles, sounds, effects, enchantments, block entity types,
menus, and the rest), in both directions. Where the destination has no equivalent, the table
holds a deliberate fallback (a new block shows as the closest old block), and the generator
reports every fallback it chose so that people can review them.

Hot paths that touch thousands of IDs per packet (chunks) may ask for a table composed across
the whole chain, built once per `(C, S)` pair.

Its API and data format are described in `docs/dev/MAPPINGS.md`, written by whoever builds it.

### Shared type codecs

Items, chunk sections, entity metadata, particles and text components change their wire form at
known versions. `engine/types/` has one codec per form, chosen by protocol, so that a step whose
only change is "block state IDs moved" can say "remap block states in every packet that carries
them" without knowing each layout. The list of which packets carry which mapped types, per
version, is generated from `protocol.json`.

### Texts

The server sends most texts as a translation key, and an old client shows a key it doesn't have as it
is. That can't be mended step by step: each step only sees the next version, and by the time a text
has reached 1.12.2 its arguments may already be flattened to a string. So a text is adapted **once, for the client that
reads it**: in `s769_770` for clients up to 1.21.4, which opens every text anyway for its new click events, and in `s777_778` for
clients on 1.21.5 to 26.3. The other step leaves the text alone.

- `ctx.words` (`engine/words/component.calx`) knows the client's protocol, which `Session.serve` tells every
  step. `Words.adapt` gives a component the key the client has the same text under, so the player keeps
  their language, or English: as `fallback` from 1.19.4, written out with its arguments before.
- `engine/words/readable.calx` takes out what the client's game can't read. A client refuses a whole text for one thing in it that
  it doesn't know, and closes the connection: a click action or a picture from 1.20.3 on, and from 1.20.5 on a mob, an item, a component or an
  enchantment named in a hover, so that a death by a newer mob would have thrown the player out. A mob in a hover becomes what the
  player sees it as, an item its name and enchantments written out, a picture its fallback, a keybind its name. The file's header has the list.
- Up to 1.12.2 the name of an item, a mob, an objective and a team is letters, and no key is looked up in it. For those `Words.letters`
  writes every key out in English, also one the client knows (`Words.naming`). 1.8 sees the title of a boss bar the same way.
- A text without a style is a string in 26.4.1's NBT. As JSON it is written `{"text":"..."}` (`types/json_text.calx`), as Mojang's own
  servers did from 1.9 to 1.20.2. 1.9 to 1.11.2 read a text with a Gson (2.2.4) that takes no string by itself: they closed the connection over
  a chest with a name, a title, a line in the chat, a boss bar or the words over the player list, left a sign blank and put a book's words in quotes. 0.2.0 has that fault.
  JSON from a sign goes through `not_alone`, and a book's pages through `stored_page`. The names and lore of items keep 1.20.4's form (`stored_json`), so that a stack comes back as it was.
- The packets that only carry texts are declared once, in `engine/types/text_packets.calx`, and both steps use it. A new packet with a
  text in it goes there, and in `tests/harness/lib/text-places.js`, whose test fails until it does.
- A step that makes a text itself, such as the chat frames of `s758_759`, runs it through
  `Words.adapt_outer`. Its parts have been adapted already.
- A text written out has a limit on its length, counted for the whole packet (`REPEATS` and `MAX_NESTING`
  there). What is past it is left out, and the packet is sent with the rest.
- A key the newest version doesn't have belongs to a resource pack, a data pack or a plugin, and is left alone.
  Whether the client has a pack that defines it can't be seen from here. Debug mode
  [lists such keys](DEBUG.md#untranslated-texts).
- Going up nothing is turned back. A creative client that moves a stack sends the server the text it was
  given, so a name that was a translation key is then an older key or English for everyone. Stand-ins
  are the exception: `types/substitute.calx` marks them and restores them.

### What a server's data packs add

From 1.20.5 on a game reads every entry of every registry as a player joins, and refuses the join for one name it doesn't know: an owner
whose data pack has a particle of 26.4 in a biome would have kept every older player out. Up to 1.20.4 it leaves out most of what it
can't read, but not a field it needs.

- `engine/types/entries.calx` goes through each entry once, in `s777_778`, **for the client that reads it**. The steps below change the
  form of the entries and never look for names. An entry is never taken out for what it names, as chunks and items know them by number.
- Particles the client lacks are taken out. A sound becomes the one the client has that is most like it (`types.sound`), and a sound
  only a resource pack has keeps its name. Items, blocks and enchantments it lacks are taken out of the lists of an enchantment.
- Of an enchantment's effects only those a client works out by itself are sent: attributes, how a crossbow and a trident sound and move,
  and what can't be taken off. The server carries out the rest, and they can name anything the newest game has.
- Which items, blocks, enchantments and attributes a version has is read from the translation keys (`words.lookup`), particles from a
  table in the file. `tests/harness/test/entries.test.js` holds both to `data/registries`.
- What else a new version puts in the entries is found by the games themselves: they read a join on a server with two data packs of our own every
  night ([TESTING.md](TESTING.md#what-the-games-themselves-read)). One uses something newer than every older game in each place where an entry can name something:
  a new version's names go into it (`tests/harness/lib/data-pack.js`).

## The plugin

Calcite accepts the TCP connection. Refract intercepts the handshake, leaves the native
protocol alone, and claims a known older protocol with `TRANSLATE_FLAG_CONNECTION_HEAP`.
Three bytes pass the announced protocol, and whether Refract does the login, from the handshake to the first frame. That frame
clears the byte buffer. The SDK then retains an ordinary Calx session in the connection heap.

The claim also says that the connection can be taken up again (`TRANSLATE_FLAG_RESUME`, plugin API 1.20;
an older Calcite refuses the flag, and Refract then claims without it). After a hot restart Calcite shows the
new process's Refract the same handshake, and the first frame is then one of play: the chain starts there with
nothing known of the client. Calcite has the client configured again next, which starts its game over, so
nothing of the old chain is missed.

One thing outlasts that in the client: its resource packs. Offered once more, a game takes the pack out, loads all it has, puts it
in and loads all of it again, for the look it had before. So `engine/kept_packs.calx` follows at the client's end of the chain
which packs it is offered and which it says it has loaded, and the plugin keeps that in the connection's byte buffer
whenever it changes. Calcite hands the buffer to the new process with the handshake, and `claim` puts it behind its three bytes. When the server
or Refract offers one of those packs there, with the same SHA-1 and from 1.20.3 on the same UUID, the packet goes no further, and the
chain gets the answers of a client that has loaded it. This is done once for each pack. After one the client doesn't have,
the rest go out as well, since the last to come lies on top. 1.20.2 lets go of its packs as it goes back to
configuration, so it is asked as always, and so is every client if Calcite hands on no bytes.

A client up to 1.20.1 may have the one pack made of the server's own and Refract's ([how](LEGACY_TEXTURES.md#one-pack-out-of-the-servers-and-ours)).
A process that has just started may not have that one ready when the players are back, a second later. So the bytes also say where it is and which pack of the
server's it stands for (address and SHA-1), and Refract offers it in that one's place as if the plugin had it (`Packs.joined`).

Status requests use the announced protocol without constructing a chain; the server list's text is
adapted on its own. A refusal at login gets a chain for that one text. For logins,
Calcite checks the profile. The plugin adapts the hello, compression, success and
acknowledgement where needed. Every player has a chain of their own, built while they join, and each call has 20 ms.
So it is shared out: a third with the compression, a third with the login's success and the rest with the first
configuration frame, which drops the temporary catalog (`Atlas.prepare_login`). Without compression there are two calls to
share it. What a chain needs only for one block or one item, such as its digging speed, is looked up when the player comes to it
and not here. `slowest.js` counts these calls on every version ([TESTING.md](TESTING.md#the-slowest-call)).
Each session owns its translator and reuses one output buffer. A forwarded frame whose ID
is unchanged needs no replacement. The first output in the current direction replaces the
frame, further packets use ordered emissions and an empty result cancels the frame.
Calcite frees the heap after close or a failed call.

See [current limits](CALCITE_LIMITS.md) and [how to build it](BUILDING.md).

## `xlate`: the test seam

`tools/xlate` wraps the engine for tests:

```
xlate --server <protocol> --client <protocol> --state <state> --bound <bound>
      [--reverse-out <file>] [--strict]
```

- Standard input: a stream of packets in the **source** side's format. Each is a VarInt length,
  then a VarInt packet ID, then the body. No compression, no encryption.
- Standard output: the translated packets going the same way, in the same framing.
- `--reverse-out`: packets the engine emitted the other way.
- The stream is translated in order with one translator, so handlers that keep state work.
- Standard error: one JSON object per line for each problem. Exit status 0 only if no handler
  failed, 1 if one did or the input was not a stream of frames, 2 if the chain could not be
  built.
- `--strict` refuses to start if the chain leaves any packet unhandled.

Its options, the fields of the JSON lines and the exit statuses are in
[tools/xlate/README.md](../../tools/xlate/README.md).

The Node harness uses it to check every translated packet against the destination version's
schema without a server or a client.

## Testing

| Level | Tool | Proves |
|---|---|---|
| Unit | `calx test` in each module | Codecs round-trip, tables are consistent, a step covers every one-sided packet. |
| Schema | `xlate` plus the harness's validator | A translated packet parses completely as the destination version's packet of that name. |
| End to end | A bot of version C joins a real Calcite server through the plugin and runs a scenario | Login, configuration, chunks, movement, chat, blocks and inventory work for that version. |

Nothing is called "supported" in the README or the roadmap until its end-to-end scenario passes.

## Licensing rules for sources

Refract is MIT. To keep it that way:

- **Allowed:** minecraft-data and the other PrismarineJS libraries (MIT), Calcite (MIT), the
  Minecraft Wiki's protocol pages for facts (write them in your own words), data reports you
  generate locally from Mojang's server jar, and reading a locally downloaded jar to learn a
  packet's layout.
- **Allowed from Mojang's language files:** the keys, and which version has which. Never the texts, copied
  or reworded ([tools/words](../../tools/words/README.md)).
- **Forbidden:** reading or copying code or mapping files from ViaVersion, ViaBackwards,
  ViaRewind, ViaLegacy, ViaProxy or ProtocolSupport. They are GPL or AGPL.
- **Never committed:** Mojang jars, decompiled code, game assets.
