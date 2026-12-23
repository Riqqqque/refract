# Writing a step

A step translates between two adjacent release protocols, `lo` and `hi`. There are 51 of them,
each in its own folder, `engine/steps/sLLL_HHH/`, and each starts as a stub. This guide says how
to turn a stub into a step. It assumes you know Minecraft's protocol, and nothing about Calx or
this codebase.

Read [ARCHITECTURE.md](ARCHITECTURE.md) first for the vocabulary (protocol, step, chain, down,
up, state, bound, packet name, host). The reference for everything below is the source:
`engine/step.calx` (the contract), `engine/wire.calx` (reading and writing), `engine/nbt/tag.calx`
(NBT) and `engine/pipeline.calx` (what the engine does around a step).

## What you own, and what you never touch

- You own `engine/steps/sLLL_HHH/`. Put as many files in it as you like.
- `entry.calx` in that folder stays the entry: it has `pub fn step() -> Step`, and
  `engine/steps/all.calx` calls it. Keep the module line and that signature.
- You never edit `engine/steps/all.calx`, another step's folder or the engine. If the engine
  lacks something, write it in `docs/dev/requests/<your-task>.md`.

## The contract

A step is **a table and a few handlers**. The table says, for each direction, state, bound and
packet name **on the side the packet comes from**, which of five things happens:

| Action | You write | The engine does | Cost |
|---|---|---|---|
| same | nothing | forwards the body untouched; only the ID changes | none |
| rename | `t.rename(state, bound, lo_name, hi_name)` | forwards the body untouched under the other name | none |
| rewrite | `t.rewrite<H>(dir, state, bound, name)` | runs handler `H`, which reads the old body and writes the new one, and sends that | decode and encode |
| drop | `t.discard(dir, state, bound, name)` | nothing: the packet ends here | none |
| custom | `t.custom<H>(dir, state, bound, name)` | runs handler `H` and sends only what it asks for | whatever it does |

A small packet that comes hundreds of times a second can have a leaner handler as well: `t.quick<Q>(dir, state, bound, name)`
(see "Quick handlers"), and a chunk goes through many steps in one piece (see "A chunk in one piece").

**Same is the default** for a packet whose name exists on both sides. You only write down what
differs. A packet that exists on the source side only and has no row is **unhandled**: your
step's test fails until it has one.

### Which name, which side

Everything is keyed by where the packet **comes from**:

| Direction | Bound | Comes from | Goes to | The name you write is in |
|---|---|---|---|---|
| `Dir.Down` (server is `hi`) | `Clientbound` | `hi` | `lo` | `hi` |
| `Dir.Down` | `Serverbound` | `lo` | `hi` | `lo` |
| `Dir.Up` (server is `lo`) | `Clientbound` | `lo` | `hi` | `lo` |
| `Dir.Up` | `Serverbound` | `hi` | `lo` | `hi` |

`rename` is the exception: it always takes the `lo` name first and the `hi` name second, and
covers every direction the step translates.

Names are minecraft-data's (`protocol.json`), per version. `docs/steps/diff/sLLL_HHH.md` lists
what differs for your step: packets added, removed and changed, and renames it proposes for you to
check.

Down is required for every step. Up is required from 777 on. `Table.new(lo, hi)` makes a
down-only step; `Table.both_ways(lo, hi)` makes one that also translates up, and then its test
demands both directions be complete.

### Handlers

A handler is a type with one function. (It is a type and not a plain function because Calx
does not let a function that can fail be passed between modules as a value.)

```calx
struct SetHealth {}

impl Handler<Store> for SetHealth {
    fn run(ctx: mut Ctx<Store>) ! Error {
        let health = try ctx.r.f32()
        ctx.w.varint(i32.saturate(health.ceil()))
    }
}
```

`Store` is your step's storage type. `! Error` means the function can fail, and `try` in front
of a read means "if this fails, fail the handler with its error". To fail on purpose, write
`fail "why"`.

What `ctx` gives a handler:

| | |
|---|---|
| `ctx.r` | A `Reader` over the packet's body, in the format of protocol `ctx.from`. |
| `ctx.w` | A `Writer` for the new body, in the format of protocol `ctx.to`. **Rewrite only.** |
| `ctx.store` | Your storage for this connection. Read and write its fields directly. |
| `ctx.lo`, `ctx.hi` | The step's two protocols. |
| `ctx.from`, `ctx.to` | The protocol the packet is in, and the one on the other side. |
| `ctx.dir`, `ctx.bound`, `ctx.state` | The direction, the bound and the state the packet was sent in. |
| `ctx.to_client(name, writer)` | Sends a packet toward the client. |
| `ctx.to_client_later(name, writer, replaces)` | The same for a large packet that can wait, such as every recipe a player knows. It goes through a few steps in each call, and other packets pass it (`engine/later.calx`). Packets sent this way keep their order. With `replaces` it takes the place of the last one of that name if that one still waits here. |
| `ctx.to_client_alike(kind, name, writer, places)` | The same for a packet you send hundreds of that differ only in their ID, their place or the like. Only the first of each `kind` goes through the steps (ARCHITECTURE.md, "The engine"). `places` are up to three of `alike.number(at)`, `alike.half(at)`, `alike.doubles(at)`, `alike.floats(at)` and `alike.ids(at)`, with where each begins. Everything else has to be the same in all of a kind. |
| `ctx.forget_alike()` | What the steps below make of those kinds may be another from now on, as after a respawn, when they forget the entities there were. |
| `ctx.ask_block(at)` | Asks the host to send the client the block that is at `at` in the server's world. The answer comes later as a `block_change` from the server, or not at all. |
| `ctx.remember(what)` | Has the host remember a short text about this player, also until another day. |
| `ctx.recall()` | Asks the host for that text. The answer comes later as a `custom_payload` from the server on the channel `step.MEMORY`, or not at all. |
| `ctx.to_server(name, writer)` | Sends a packet toward the server. |
| `ctx.forward(name, writer)` | Sends a packet the way the handled one was going. |
| `ctx.pass()` | Sends the handled packet on unchanged. For a handler that only watches. |
| `ctx.set_state(side, bound, state)` | Overrides state tracking (see "States"). |
| `ctx.state_at(side, bound)` | The state one of your two sides was in when the handler started. |
| `ctx.close(reason)` | Asks the host to close the connection. |
| `ctx.words` | Writes texts for the client at the end of the chain. If your step makes a text of its own with a translation key, give it to `ctx.words.adapt_outer` (ARCHITECTURE.md, "Texts"). |
| `ctx.flag(key)`, `ctx.number(key)`, `ctx.names(key)`, `ctx.text(key)` | The operator's settings. |
| `ctx.hold(through)`, `ctx.release()` | Keeps back what the server sends in play, all but the packets named, until the client has answered something. It is translated when it is let go. The engine lets go by itself after 30 seconds or 4 MiB, and after a second while it only waits for what the host remembers (`ctx.recall`, `engine/hold.calx`). `ctx.hold_on()` gives the client the 30 seconds from there on. |

Rules that are easy to get wrong:

- **A rewrite writes exactly one body to `ctx.w`**, and the engine sends it under the packet's
  name on the other side. Packets it sends with `to_client` and friends go out after it.
- **A custom handler never touches `ctx.w`.** Every packet it sends gets a `Writer` of its own:
  `var p = Writer.new()`, fill it, `ctx.to_client("name", p)`. The body is copied, so you may
  `p.clear()` and use it again. A custom handler that sends nothing has dropped the packet.
- **A sent packet is named in the protocol of the side it goes to**: toward the client that is
  `lo` going down and `hi` going up; toward the server it is the other one. It still travels
  through the steps between yours and that end, so never translate further than your own side.
- **A handler that fails drops its packet.** Nothing it wrote or asked for is sent, the host is
  told, and the connection goes on. Changes it made to `ctx.store` before failing stay. A
  `Writer` that refused a value (a string over its limit, for example) fails the handler too.
- **Never trust the body.** Read with `try`, give every length a limit, and never loop on a
  count you haven't checked (`ctx.r.count(max)` checks one for you). A handler must not panic:
  no `!` on optionals, no indexing with numbers from the packet, no division by them.
- A handler does no I/O, doesn't block and keeps nothing of `ctx` after it returns.

### Quick handlers

An entity's step is a dozen bytes, and an evening with twenty older players has tens of thousands of them a minute. Making a
`Ctx` and taking the storage in and out costs more than such a packet's handler does, at each of the dozens of steps it passes.
A `Quick` handler gets the storage where it is, the packet and an empty writer, and says what goes on:

```calx
impl Quick<Store> for StepBy {
    fn see(store: mut Store, r: mut Reader, w: mut Writer) -> Seen ! Error {
        let id = try r.varint()
        if store.stands.contains(id) { return Seen.Full }   // the packet's own handler does it
        return Seen.Same                                    // it goes on as it is
    }
}
```

- `Seen.Same` sends the packet on as it came, `Seen.Written` what is in `w`, and `Seen.Full` runs the packet's own handler, from
  the start of the packet.
- Declare it after that handler: `t.custom<Moved>(…)`, then `t.quick<StepBy>(…)`. Without a handler of its own the quick one is
  a rewrite and has to manage every packet.
- Look before you change anything in the storage: after `Full`, and after a failure, the full handler does it again. The full
  handler also has to manage what the quick one can. It runs alone while later chunks wait (`engine/later.calx`).
- It can't send a second packet, write a text or read a setting. Use it only for what `node tests/harness/bin/slowest.js` or an
  evening's report shows to come often.

### Plain metadata

Most `entity_metadata` packets say how much air a mob has left (1) or its health (9), and most steps change neither. So a step
says below which index it leaves plain entries alone (a byte, an int, a float or a boolean, `engine/types/plain.calx`), and the
engine looks at the packet once and passes it by the handlers of those steps:

```calx
t.rewrite<EntityMetadata>(down, play, cb, "entity_metadata")
t.quick<EntityMetadata>(down, play, cb, "entity_metadata")
// A boat's wood and a minecart's block are at 11.
t.plain_below(down, play, cb, "entity_metadata", 11)
```

- The number is the lowest index the step moves, drops, reads or changes for **any** entity, among plain entries.
  `plain.ODD` stands for a step that only changes other kinds of entries, such as items and texts.
- If the step has to see every packet of some entities, add a quick handler that says `Full` for those and `Same` for the rest.
  It is only asked about packets that could go by.
- The living entity's flags (8) never count as plain. 1.21.10 needs them for what the player itself does with its hands.
- If you handle a new index in a step, look at its number here too. A test with that index, as in the step's other metadata
  tests, shows if it was forgotten.

### A chunk in one piece

A chunk is 35 kB: half of it the numbers of its blocks, a third its light. From 26.4 down to 1.18 no step changes those, only the palettes,
some block entities and now and then the form. So the engine has the chunk taken apart once, passes what the steps in a row need to all
of them, and has it put together once behind the last (`engine/types/column.calx`):

```calx
t.rewrite<Chunk>(down, play, cb, "map_chunk")
t.through<Chunk>("map_chunk")
```

`Chunk` then has two handlers. `Handler.run` is the usual one. `Through.pass` changes the same things in a `Column`: the block states of all
sections in one list, the heightmaps, the block entities and what comes before the light.

- Both have to do the same. `engine/steps/column_test.calx` sends chunks of any blocks to every version both ways and compares each byte. The
  usual handler runs while diagnostics are kept, when only one step is left, where a section has more kinds of blocks than a palette holds, and
  whenever a step gives `false`.
- `pass` may be followed by the usual handler for the same chunk, so it only does for the storage what can be done twice.
- Put what both share in a function, such as the block entities, which each reads from a `Reader` and writes to a `Writer`.
- A step whose version writes a section another way teaches it to `Column.write`.
- `opens: true` is for the step that takes the packet apart, `s777_778`. A server of another version has its chunks go step by step.

### Storage

Each connection gets its own value of your storage type for your step, made by the function
you give `build`. No other step sees it. A step that keeps nothing uses `session.Nothing`:

```calx
import session.{Nothing, nothing}

var t = Table<Nothing>.new(47, 107)
...
return t.build(nothing)
```

### States

The client and the server can be in different states: protocols before 764 have no
Configuration state, so while a 764 server configures a 763 client, the server side is in
Configuration and the client side is in Play. The engine therefore keeps a state for each
protocol in the chain, and for each of those one per bound.

- A row's `state` is the state on the side the packet **comes from**.
- A packet you send is given its ID in the state its destination side is in at that moment. If
  that side has no packet of that name in that state, the packet is dropped and reported.
- The engine follows vanilla's state changes by packet name, on each side, as packets pass:
  login `success`, `login_acknowledged`, `finish_configuration`, `start_configuration` and
  `configuration_acknowledged` (the table is at the top of `engine/pipeline.calx`). So a step
  that sends `login_acknowledged` toward a 764 server has thereby moved that side to
  Configuration. You need `ctx.set_state` only to make a side differ from what its packets say.
- **Steps never see the handshake.** The engine handles it and gives the server its own
  protocol number.

`engine/pipeline_test.calx` has a made-up step across 763 and 764 that logs a client in, answers
the configuration for it and handles `start_configuration`. Read it before writing `s763_764`.

### Play login registries

A down step rewriting the named NBT registry field in Play `login` can register
`t.rewrite_login_codec<Login>()`. Implement `LoginHandler<S>` with the usual
context and a second argument `registry: mut Codec` from `session`. Use
`registry.read_root(mut ctx.r)` and `registry.write_root(mut ctx.w, root)`
once each, in place of the named tag read and write. Other fields use the
normal reader and writer. The following step can take ownership of the tree
if it also opts in. Unchanged hops can sit between these rewrites. The last
participating handler emits the full named tag before an ordinary handler or
the client can see the packet. The session clears any remaining tree when
the rewrite returns, including failures.

## A worked example

`engine/steps/example/entry.calx` is a complete step between two made-up protocols, 1001 and
1002. `calx test` runs it. The code below is copied from that file; if the two ever differ, the
file is right.

In this made-up history, 1002 changed five things:

1. Clientbound `chat` was renamed `system_chat`. Its body didn't change.
2. Clientbound `set_health` sends health as a float. It was a VarInt.
3. Clientbound `spawn_mob` was split into `spawn_entity` (ID, type, position as doubles) and
   `entity_data` (ID, flags). 1001 sent both together, with the position in fixed point.
4. Clientbound `ping` is new, and the server expects the new serverbound `pong` in reply.
5. Clientbound `debug_marker` is new and only draws something. 1001 has nothing like it.

A real step imports `gen.packets.{packet_names}` for the packet names. The example has to bring
its own, since its protocols don't exist:

```calx
fn names(protocol: i32, state: State, bound: Bound) -> List<str> {
    if protocol != 1001 and protocol != 1002 {
        return []
    }
    if state == State.Login and bound == Bound.Serverbound {
        return ["login_start"]
    }
    if state != State.Play {
        return []
    }
    if bound == Bound.Serverbound {
        if protocol == 1001 {
            return ["keep_alive", "chat"]
        }
        return ["keep_alive", "chat", "pong"]
    }
    if protocol == 1001 {
        return ["keep_alive", "chat", "set_health", "spawn_mob"]
    }
    return ["keep_alive", "system_chat", "set_health", "spawn_entity", "entity_data", "ping", "debug_marker"]
}
```

The imports:

```calx
import pipeline.{Atlas, Mode, Output, Routed, Translator}
import state.{Bound, Dir, State}
import step.{Ctx, Handler, Step, Table, expect_complete}
import wire.{Reader, Writer, to_hex}
```

**Storage.** Change 3 means the step must hold a spawn until its flags arrive:

```calx
/// What this step remembers for one connection: the spawn it is holding back.
struct Store {
    pending: Spawn?
}

struct Spawn {
    entity: i32
    kind: i32
    x: f64
    y: f64
    z: f64
}

fn new_store() -> Store {
    return Store { pending: none }
}
```

**A rewrite** for change 2. One body in, one body out:

```calx
/// 1002 sends health as a float, 1001 as a VarInt.
struct SetHealth {}

impl Handler<Store> for SetHealth {
    fn run(ctx: mut Ctx<Store>) ! Error {
        let health = try ctx.r.f32()
        ctx.w.varint(i32.saturate(health.ceil()))
    }
}
```

**Custom handlers** for changes 3 and 4. `SpawnEntity` sends nothing, so the packet ends there
and only the storage changes. `EntityData` sends one packet toward the client, named as 1001
names it. `Ping` sends one toward the server, named as 1002 names it:

```calx
/// 1001 wants the spawn and the flags in one packet, so the spawn waits for its flags.
struct SpawnEntity {}

impl Handler<Store> for SpawnEntity {
    fn run(ctx: mut Ctx<Store>) ! Error {
        let entity = try ctx.r.varint()
        let kind = try ctx.r.varint()
        if kind < 0 or kind > 255 {
            fail "entity type {kind} doesn't fit the byte 1001 has for it"
        }
        let x = try ctx.r.f64()
        let y = try ctx.r.f64()
        let z = try ctx.r.f64()
        ctx.store.pending = some(Spawn { entity: entity, kind: kind, x: x, y: y, z: z })
    }
}

struct EntityData {}

impl Handler<Store> for EntityData {
    fn run(ctx: mut Ctx<Store>) ! Error {
        let entity = try ctx.r.varint()
        let flags = try ctx.r.u8()
        // Flags for anything but the spawn being held have no packet in 1001.
        let spawn = ctx.store.pending.take() else return
        if spawn.entity != entity {
            ctx.store.pending = some(spawn)
            return
        }
        var mob = Writer.new()
        mob.varint(spawn.entity)
        mob.u8(u8.wrap(spawn.kind))
        mob.fixed_i32(spawn.x)
        mob.fixed_i32(spawn.y)
        mob.fixed_i32(spawn.z)
        mob.u8(flags)
        ctx.to_client("spawn_mob", mob)
    }
}

/// The server expects an answer the 1001 client can't give, so the step gives it.
struct Ping {}

impl Handler<Store> for Ping {
    fn run(ctx: mut Ctx<Store>) ! Error {
        var pong = Writer.new()
        pong.i32(try ctx.r.i32())
        ctx.to_server("pong", pong)
    }
}
```

**The table.** Change 1 is a rename and change 5 a drop. Everything else in both protocols has
the same name on both sides, is "same" and isn't mentioned:

```calx
pub fn step() -> Step {
    var t = Table<Store>.new(1001, 1002)
    t.rename(State.Play, Bound.Clientbound, "chat", "system_chat")
    t.rewrite<SetHealth>(Dir.Down, State.Play, Bound.Clientbound, "set_health")
    t.custom<SpawnEntity>(Dir.Down, State.Play, Bound.Clientbound, "spawn_entity")
    t.custom<EntityData>(Dir.Down, State.Play, Bound.Clientbound, "entity_data")
    t.custom<Ping>(Dir.Down, State.Play, Bound.Clientbound, "ping")
    t.discard(Dir.Down, State.Play, Bound.Clientbound, "debug_marker")
    return t.build(new_store)
}
```

## Testing a step

### 1. Completeness

Every written step has this test. It fails, and lists what is wrong, if a row names a packet
that doesn't exist, if two rows name the same packet, or if a packet that exists on one side
only has no action:

```calx
@test
fn covers_every_packet() ! Error {
    try expect_complete(step(), names)
}
```

In a real step `names` is `packet_names` from `gen.packets`. A stub's `entry.calx` has a weaker
test; replace it with this one when you write the step.

To see what a stub is missing before you start, list it:

```calx
for u in unhandled(step(), Dir.Down, packet_names) {
    println("{u}")
}
```

### 2. Handlers

Test handlers through a real `Translator` with a catalog that holds only your step. That runs
your code exactly as a host will, IDs, states and all:

```calx
fn only_this_step(lo: i32, hi: i32) -> Step? {
    if lo == 1001 and hi == 1002 {
        return some(step())
    }
    return none
}

/// A translator for a 1001 client on a 1002 server, in Play.
fn translator() -> Translator {
    var atlas = Atlas.new([1001, 1002], names, only_this_step)
    var t = match Translator.new(mut atlas, 1001, 1002, Mode.Strict) {
        ok(made) => made,
        err(e) => panic(e.message),
    }
    t.set_state(State.Play)
    return t
}

/// Sends the server's packet `name` through `t` and expects the engine to have handled it
/// rather than forwarded it.
fn from_server(t: mut Translator, out: mut Output, name: str, body: own Writer) {
    var id = -1
    for (i, n) in names(1002, State.Play, Bound.Clientbound).enumerate() {
        if n == name {
            id = i32.wrap(i)
        }
    }
    assert(id >= 0, "1002 has no clientbound {name}")
    match t.clientbound(id, body.into_bytes(), mut out) {
        Routed.Forward(_) => panic("{name} was forwarded untouched"),
        Routed.Translated => {},
    }
    for p in out.problems {
        panic("{name}: {p.message}")
    }
}
```

Then one test per handler, with real bytes where you have them (a packet captured from a real
server beats one you built by hand), and one for what must not happen:

```calx
@test
fn health_becomes_a_varint() {
    var t = translator()
    var out = Output.new()
    var body = Writer.new()
    body.f32(19.5)
    from_server(mut t, mut out, "set_health", body)
    assert(out.to_client.len() == 1usize)
    // `set_health` is ID 2 in both protocols, and 20 is 0x14.
    assert(out.to_client[0].id == 2)
    assert(to_hex(out.body(out.to_client[0])) == "14")
}

@test
fn a_spawn_waits_for_its_flags() ! Error {
    var t = translator()
    var out = Output.new()

    var spawn = Writer.new()
    spawn.varint(300)
    spawn.varint(54)
    spawn.f64(1.5)
    spawn.f64(64.0)
    spawn.f64(-2.25)
    from_server(mut t, mut out, "spawn_entity", spawn)
    assert(out.to_client.len() == 0usize)

    var data = Writer.new()
    data.varint(300)
    data.u8(0x20)
    from_server(mut t, mut out, "entity_data", data)
    assert(out.to_client.len() == 1usize and out.to_server.len() == 0usize)
    // `spawn_mob` is ID 3 in 1001.
    assert(out.to_client[0].id == 3)
    var mob = Reader.new(out.body(out.to_client[0]))
    assert((try mob.varint()) == 300)
    assert((try mob.u8()) == 54)
    assert((try mob.fixed_i32()) == 1.5)
    assert((try mob.fixed_i32()) == 64.0)
    assert((try mob.fixed_i32()) == -2.25)
    assert((try mob.u8()) == 0x20)
    assert(mob.left() == 0usize)

    // Flags with no spawn waiting are dropped.
    var late = Writer.new()
    late.varint(300)
    late.u8(0)
    from_server(mut t, mut out, "entity_data", late)
    assert(out.to_client.len() == 0usize)
}

@test
fn a_ping_is_answered_for_the_client() {
    var t = translator()
    var out = Output.new()
    var ping = Writer.new()
    ping.i32(77)
    from_server(mut t, mut out, "ping", ping)
    assert(out.to_client.len() == 0usize)
    assert(out.to_server.len() == 1usize)
    // `pong` is ID 2 in 1002.
    assert(out.to_server[0].id == 2)
    assert(to_hex(out.body(out.to_server[0])) == "0000004d")
}

@test
fn a_bad_packet_is_reported_and_dropped() {
    var t = translator()
    var out = Output.new()
    // An entity type 1001 has no room for.
    var spawn = Writer.new()
    spawn.varint(1)
    spawn.varint(4000)
    spawn.f64(0.0)
    spawn.f64(0.0)
    spawn.f64(0.0)
    _ = t.clientbound(3, spawn.into_bytes(), mut out)
    assert(out.to_client.len() == 0usize)
    assert(out.problems.len() == 1usize)
    assert(out.problems[0].message == "entity type 4000 doesn't fit the byte 1001 has for it")
}

@test
fn the_rest_is_forwarded_untouched() {
    var t = translator()
    var out = Output.new()
    // `keep_alive` is the same packet with the same ID, and `system_chat` (ID 1) is `chat`
    // (ID 1): neither body is looked at.
    match t.clientbound(0, [0xFF], mut out) {
        Routed.Forward(id) => assert(id == 0),
        Routed.Translated => panic("keep_alive wasn't forwarded"),
    }
    match t.clientbound(1, [0xFF], mut out) {
        Routed.Forward(id) => assert(id == 1),
        Routed.Translated => panic("system_chat wasn't forwarded"),
    }
    // `debug_marker` (ID 6) is dropped.
    match t.clientbound(6, [], mut out) {
        Routed.Forward(_) => panic("debug_marker was forwarded"),
        Routed.Translated => assert(out.to_client.len() == 0usize and out.problems.len() == 0usize),
    }
}
```

Run them with `calx test engine/steps/sLLL_HHH/entry.calx`.

### 3. Schema

`calx test` proves your handler does what you meant, not that the client agrees. For that, run
recorded packets through [`xlate`](../../tools/xlate/README.md) and let the harness parse the
output as the destination version's packet. Only then is a packet "schema-checked".

```
xlate --server 107 --client 47 --state play --bound clientbound < packets.bin > translated.bin
```

## Reading and writing

`wire.Reader` and `wire.Writer` cover every primitive from protocol 47 to 779. The ones that
depend on the era:

| Value | Read | Write | Note |
|---|---|---|---|
| VarInt, VarLong | `r.varint()`, `r.varlong()` | `w.varint(v)`, `w.varlong(v)` | |
| Numbers | `r.u8()` `r.i8()` `r.u16()` `r.i16()` `r.i32()` `r.i64()` `r.f32()` `r.f64()` `r.bool()` | the same names | Big-endian. |
| String | `r.string(max)` | `w.string(s, max)` | `max` in UTF-16 units; `MAX_STRING` is 32767. |
| UUID | `r.uuid()` | `w.uuid(v)` | `Uuid.parse` and `hyphenated()` for versions that send it as text. |
| Block position | `r.position(protocol)` | `w.position(p, protocol)` | The layout changed at 477. Pass `ctx.from` and `ctx.to`. |
| Angle | `r.angle()` | `w.angle(v)` | One byte. `angle_to_degrees`, `degrees_to_angle`. |
| Fixed point (before 107) | `r.fixed_i32()`, `r.fixed_i8()` | `w.fixed_i32(v)`, `w.fixed_i8(v)` | Value times 32. |
| Byte array | `r.byte_array(max)` | `w.byte_array(bytes)` | VarInt length. |
| Byte array, short length | `r.short_byte_array(max)` | `w.short_byte_array(bytes)` | `i16` length. |
| Bit set | `r.bitset(max_words)`, `r.fixed_bitset(bits)` | `w.bitset(words)`, `w.fixed_bitset(bytes)` | |
| Optional | `if try r.present() { ... }` | `w.present(true)` | A boolean in front of the value. |
| Count | `r.count(max)` | `w.count(n)` | Checked against `max` and against the bytes left. |
| The rest | `r.rest()`, `r.rest_at_most(max)` | `w.raw(bytes)` | |
| Copy without decoding | `r.copy_to(mut w, n)`, `r.copy_rest_to(mut w)` | | For the part of a body that didn't change. |
| A part with its length in front | `let after = try r.narrow(n)`, reads, `r.widen(after)` | `let part = w.measure(n)`, writes, `w.measured(part)` | In place. `n` for the writer is a guess at the length. |
| NBT | `tag.read(mut r, form)` | `tag.write(mut w, form, tag)` | `nbt.tag`. `form_of(protocol)` gives the form. |
| NBT, without decoding | `tag.copy(mut r, mut w, from, to)`, `tag.skip(mut r, form)` | | Converts between named and nameless roots as bytes. |

When only the tail of a packet changed, read the fields before it, write them, and copy the
rest: `ctx.r.copy_rest_to(mut ctx.w)`.

### What comes many times

In the plugin, a turn of a loop and a call of a function each cost more than what they mostly do here. Calcite has to be able to
stop a plugin that hangs, so a library counts every one of them and looks whether it should stop, some 3 ns each. That includes calls that clang puts in
place, such as `r.u8()`. `xlate` counts the same turns and is quicker at each, so go by its turns (`--times`, `--memory`), not by its time. For a login message
none of this matters. For a chunk, an entity's movement or anything else that comes hundreds of times a second:

- Read and write many values at once: `r.varints(n)`, `r.i32s(n)`, `w.varints(values)`, `w.i32s(values)`, and `r.map_states(mut w, n, map)` for
  a palette, which copies and maps in one loop.
- Read and write a chunk's sections where they are (`narrow`, `measure`), not in a reader and a writer of their own: that copied 30 KB twice more at each of
  twenty steps.
- Copy bytes with `r.copy_to` and `w.raw`, never one by one. `List.push`, `extend` and an index are built in and cost no turn.
- Do several in one turn where the format allows it, as 1.8's blocks do, four a turn (`steps/s047_107/chunks.calx`).
- Keep what a step stores small to move. Its `Store` is moved for each packet a handler sees, so a large table goes in a list or a
  `Box`, as the maps of `Ids` do (`ids.maps`), and not as a dozen fields of the `Store` itself. A `Store` of a few hundred bytes is fine.
- Look first whether there is anything to do. A palette of 20 blocks says whether the 4,096 have to be gone through.

On 22 December 2026 the turns of a recorded evening fell from 549 to 146 million on 1.8.9 and from 42 to 23 on 1.21.8 this way, every byte to
the client the same, and Refract's part of a tick with 20 players of mixed versions from 27 to 20 ms.

## Calx, as much as a step needs

Read `$REF/calx-docs/calx-full.md` for the language. What trips people up first:

- `let` never changes, `var` does. A `var` you never change is an error, and so is anything
  unused: a variable, a parameter, an import.
- A function that changes an argument takes it as `x: mut T`, and the caller writes `mut x`.
- No conversions happen by themselves. `i64(x)` widens. Narrowing says how: `i32.wrap(x)` keeps
  the low bits, `i32.saturate(x)` clamps, `u8.wrap(x)` and so on.
- Shifts work on 32-bit and 64-bit integers only. Convert a byte first.
- `some(x)` and `none` are optionals. `let x = maybe else return` unwraps or leaves.
  `if let x = maybe { ... }` unwraps for a block. `maybe.take()` empties it and gives what was in
  it.
- No shadowing: a name can't be reused in an inner scope, not even a function's name as a
  parameter.
- Mixing `and` with `or`, or `??` with another operator, needs parentheses.
- A brace in a string starts an interpolation: `"{x}"`. Write `\{` and `\}` for real braces.
- `calx check <file>` after every change, `calx test <file>` to run a file's tests, and
  `calx fmt engine` before you commit.

## Common mistakes

| Mistake | What happens | Instead |
|---|---|---|
| Writing the row under the destination's name | The completeness test says the source protocol has no such packet. | Use the name on the side the packet comes from. See "Which name, which side". |
| Writing to `ctx.w` in a custom handler | The handler fails: "a custom handler wrote to ctx.w". | Make a `Writer` and give it to `ctx.to_client` or `ctx.to_server`, or register the handler with `rewrite`. |
| A rewrite that sends its result with `ctx.forward` too | The packet goes out twice. | A rewrite only writes `ctx.w`. |
| Naming a sent packet in the far end's protocol | Dropped and reported: "protocol N has no packet of that name". | Name it in your own step's protocol on that side. The other steps do the rest. |
| Translating registry IDs through several versions at once | Wrong IDs, and the next step translates them again. | One step, one hop. |
| Sending a Configuration packet to a side that is in Play | Dropped and reported. | Check which state that side is in (`ctx.state_at`), and keep what it needs in storage until it can have it. |
| Forgetting that a rename needs no handler | A rewrite that copies the body, decoding it for nothing. | `t.rename`. It costs nothing at run time. |
| Dropping a packet the other side must answer | The server waits for an answer and times the player out (keep-alives, pings, teleport confirmations, acknowledgements). | Answer it from the step: a custom handler that sends the reply the other way. |
| Reading a length and looping on it | A crafted packet makes the handler spin or allocate gigabytes. | `ctx.r.count(max)`, or check it against `ctx.r.left()`. |
| `!` on an optional, or indexing a list with a number from the packet | A panic takes the whole host down. | `let x = maybe else fail "..."`, and check the index. |
| Keeping state in a file-level variable | It is shared by every connection. | `ctx.store`. |
| Using `Table.new` for a step from 777 on | An up chain refuses to build: "translates down only". | `Table.both_ways`, and fill in `Dir.Up`. |
| Editing `all.calx`, or adding the step to it | Conflicts with every other step's pull request. | Nothing: your folder's `entry.calx` is already listed. |
| Guessing a layout | A packet that parses on your machine and crashes a real client. | Find it in `protocol.json`, the step's diff or the wiki. If you can't, leave the packet unhandled and say so in your report. |

## Before you open the pull request

1. `calx fmt engine`
2. `calx check engine/steps/sLLL_HHH/entry.calx`
3. `calx test engine/steps/sLLL_HHH/entry.calx`, with `expect_complete` in it
4. `calx test engine/steps/all.calx` and `calx test engine/pipeline_test.calx`, to see that
   nothing else broke
5. Write `docs/steps/notes/sLLL_HHH.md` as `docs/steps/notes/README.md` asks
6. Say in the pull request which packets are unit-tested, which are schema-checked and which
   are written and untested
