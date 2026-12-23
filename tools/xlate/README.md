# xlate

The engine on the command line, for tests. [ARCHITECTURE.md](../../docs/dev/ARCHITECTURE.md)
describes its place; this file is the reference.

```
xlate --server <protocol> --client <protocol> --state <state> --bound <bound>
      [--reverse-out <file>] [--times <file>] [--login <kind>] [--memory [--beside <protocols>]] [--settings <toml>] [--sounds] [--strict]
```

| Option | Meaning |
|---|---|
| `--server` | The protocol the server speaks, such as `774`. |
| `--client` | The protocol the client speaks, such as `47`. |
| `--state` | The state both sides start in: `handshake`, `status`, `login`, `configuration` or `play`. `join` is where the plugin starts a chain, with both logins over: protocols from 764 on are in configuration and older ones in play. |
| `--bound` | Which way the packets on standard input go: `clientbound`, `serverbound`, or `both` for a whole conversation ("Both ways" below). |
| `--reverse-out` | A file for the packets the engine sends the other way. Left out, they are discarded. |
| `--times` | A file for what the engine took for each input packet, one line per packet: the processor time in microseconds, and the loop turns and calls, which only a build with `calx build --fuel` counts. Calcite ends a connection whose packet takes more than 20,000 µs or 20 million turns. |
| `--memory` | Runs the engine in a heap like the one Calcite gives each older player, and writes what the heap holds instead of the translated packets: one line at the start and one per input packet, the bytes in use, the bytes taken from the system and, for a packet, the processor time in microseconds, the loop turns and the most the heap has held at once. A heap gives nothing back until its player leaves, so the second number is what the player costs. |
| `--beside <protocols>` | With `--memory`: players of these versions, `47,340,340` for three, get each packet too, after the one that is measured. Then little of what that one needs is still in the processor's cache, as on a server with many players. The bytes are then those of all of them together |
| `--login` | `compressed` or `plain`: set the translator up in the calls of a login, as the plugin does, on a server that compresses what it sends or doesn't. The `--times` file then begins with one line for each of those calls: the compression, if there is any, the success, and the first call after the login. |
| `--settings` | The plugin's settings, written as in its `config.toml`: `--settings "true_heights = true"`. Left out, the defaults. |
| `--sounds` | The client has taken the pack with the newer sounds, so it is told to play them by the names they have there. |
| `--strict` | Refuse to start if any step of the chain leaves a packet unhandled. Without it such packets are dropped and reported. |

## Streams

- **Standard input:** packets going `--bound`, in the format of the side they come from: the
  server's protocol for `clientbound`, the client's for `serverbound`. Each packet is a VarInt
  length, a VarInt packet ID and the body. No compression, no encryption.
- **Standard output:** the translated packets going the same way, framed the same.
- **`--reverse-out`:** the packets handlers sent the other way, framed the same, in the order
  they were sent.

What came of the packets is written out before more are read, so a program can wait for it and then send what depends
on it, in the same session (`converseTwice` in `tests/harness/lib/item-sweep.js`).

The whole stream goes through one translator, in order, so handlers that keep state work and
packets that change the protocol state (the handshake, the login's `success`, and so on) change
it for the packets after them. With `--state handshake` the first packet must be the handshake.

### Both ways

With `--bound both` the packets of one connection go through in the order they were sent, whichever side sent
them, so a handler that remembers what it told the client can be tested with the answer.

- **Standard input:** after its length each packet has one more byte, 0 for clientbound and 1 for serverbound.
- **Standard output:** every packet the translator sends, either way. After its length it has the same byte for
  the way it goes, then the number of the input packet it came of as a VarInt, counted from 0.
- **`--reverse-out`** has nothing to add and is left empty.

## Problems

Standard error gets one JSON object per line.

For a problem with one packet:

```json
{"kind":"unhandled","packet":1,"step":"s047_107","protocol":107,"state":"play","bound":"clientbound","id":12,"name":"boss_bar","message":"no step handles this packet; it was dropped"}
```

| Field | Meaning |
|---|---|
| `kind` | `handler_failed`, `unhandled`, `unknown_packet`, `unknown_name`, `malformed` or `runaway`. `engine/pipeline.calx` describes each under `ProblemKind`. |
| `packet` | The number of the input packet it came from, counted from 0. |
| `step` | The step it happened in, or empty. |
| `protocol`, `state`, `bound`, `id`, `name` | The packet as it was where the problem happened, which after an earlier step is not how it was on input. |
| `message` | What went wrong, for a person. |

For everything else: `{"kind": ..., "packet": ..., "message": ...}`, where `packet` is -1 if no
packet is meant.

| `kind` | Meaning |
|---|---|
| `close` | A handler asked for the connection to be closed. `message` is the reason. Not a failure. |
| `unframeable` | A translated packet is too long for a frame and was left out. |
| `bad_input` | The input isn't a stream of frames, or ends inside one. Translation stopped there. |
| `chain` | The translator couldn't be made. `message` names the gap. |
| `usage` | A bad `--state` or `--bound`. |
| `reverse_out` | The `--reverse-out` file couldn't be written. |
| `times` | The `--times` file couldn't be written. |

## Exit status

| Status | Meaning |
|---|---|
| 0 | No handler failed. Packets may still have been reported as unhandled. |
| 1 | A handler failed, or the input was bad. |
| 2 | The arguments were wrong or the chain couldn't be built. Nothing was translated. |

## Building and testing

```
calx test tools/xlate/xlate.calx
calx build --release tools/xlate/xlate.calx
```

The binary lands next to the source and is not committed.
