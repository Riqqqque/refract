# Guide for contributors and agents

Read this and [ARCHITECTURE.md](ARCHITECTURE.md) before you write anything.

## Reference material

Reference material is not in the repository. It lives in one folder on the build machine, and
your task tells you its path. This guide calls it `$REF`.

| Path | What it is |
|---|---|
| `$REF/calx-docs/calx-full.md` | The whole Calx documentation in one file (27,000 lines). `$REF/calx-docs/index.md` lists the pages. Find a page with `grep -n "^# " calx-full.md`. |
| `$REF/calcite/` | A checkout of Calcite (MIT): 800,000 lines of real Calx. `src/protocol/` is its wire codec, `plugins/sdk/` the plugin SDK, `plugins/samples/` sample plugins, `docs/plugins/` the plugin docs. |
| `$REF/minecraft-data/` | PrismarineJS minecraft-data (MIT). `data/pc/<version>/protocol.json` and the registry files, `data/dataPaths.json`, `data/pc/common/protocolVersions.json`. |
| `$REF/calcite-server/` | A Calcite 26.4.1 server build for Windows x64, for end-to-end tests. |
| `~/.calx/std/` | The Calx standard library's source. |

`$REF` is shared and read-only. Never write there, except under `$REF/cache/<your-task>/` for
downloads you want to keep between runs.

## Calx

Calx is a new language. You have not seen it before, so do not guess its syntax.

- Read the reference pages you need in `calx-full.md` before writing. The pages on ownership,
  errors, optionals, modules, packages and strictness matter most.
- Read real code. Calcite's `src/protocol/wire.calx`, `frame.calx` and `play.calx` show how a
  protocol codec is written in Calx.
- **`node tests/harness/bin/check.js` after every change and before every push.** It runs what your change can have
  broken, the nearest first, and nothing that has passed on the same contents before, here or in another worktree
  ([how](TESTING.md#while-you-work)). When it would take long, `--seconds 40` begins the nearest and leaves the rest to `ci`. For one file by hand: `calx check <file>`, `calx fmt <folder>`, and for its `@test` functions
  `node tests/harness/bin/engine-tests.js <file> [a piece of a test's name]`, which answers in some seconds after an edit ([how](TESTING.md#one-test-again-and-again)).
- **`node tests/harness/bin/bots.js --clients eras` for a round of bots**, on any versions and stages, here or on GitHub, with a short answer ([how](TESTING.md#a-round-of-bots)). Write no loop of your own over versions: it plays them all at once.
- **`node tests/harness/bin/wait.js` in the background to wait for GitHub.** It ends at the first red job and says why ([how](TESTING.md#waiting-for-github)).
- Read [CALX.md](CALX.md) first: the field guide to Calx for this project, with the compiler's errors,
  how tests are run and the traps earlier workers hit. Every sample in it is compiled; `sh
  docs/dev/calx-examples/check.sh` runs them. If you learn something that would have saved you time,
  add it there.
- The toolchain is `calx 0.1.0-nightly.202612201104`. Do not run `calx update`. `check.js` fetches that release for itself when the machine has another.

## Rules

### Sources and licence

Refract is MIT. Follow "Licensing rules for sources" in ARCHITECTURE.md exactly. In short: use
minecraft-data, Calcite, the Minecraft Wiki's facts and data you generate yourself. Never open
ViaVersion, ViaBackwards, ViaRewind, ViaLegacy, ViaProxy or ProtocolSupport source or mapping
files, not even to check an answer. Never commit Mojang jars, decompiled code or assets.

When you adapt code from Calcite, say so in the file's header comment.

### Ownership

Your task names the folders you own. Change only those. If you need something from a folder you
do not own:

1. Work around it inside your own folder if you can.
2. Write what you need in `docs/dev/requests/<your-task>.md` (you may always create that file),
   and mention it in your final report.

Never edit `engine/gen/` or generated data by hand. Change the generator.

### Language

Everything in the repository is in English: code, comments, docs, commit messages, pull requests.

### Quality

- Correct beats complete. A step that handles ten packets correctly and reports the other five
  as not done is worth more than one that claims fifteen and breaks three.
- Every module has `@test` functions. Test with real bytes where you can get them.
- Do not invent protocol facts. If you cannot find how a packet is laid out in a version, say so
  in your report and leave a clearly marked gap. A wrong guess costs far more than a gap.
- No placeholder implementations that pretend to work. A function that is not done fails loudly
  and is listed in your report.
- Comments say why, not what. No commented-out code.
- A step's input is the output of the step above it, not a vanilla server's bytes. Check a step
  two ways: against a capture of its own newer version, and against a newest-version capture
  translated down the whole chain to its client version. Walk chunk data, block entity NBT and
  item stacks; the packet schema treats much of them as raw bytes. Do not rely on anything a
  vanilla server merely happens to write (padding, field order inside NBT).
- The step notes in `docs/steps/notes/` were written from data, not from running code. Where
  they say "unchanged", check the server jars before you believe it, and correct the note.
- When a real client can reach your step through the chain, run it
  (`node bin/refract-e2e.js --task <name> --clients <version>` in `tests/harness`). Real clients
  have found bugs that every schema check passed.

### Reporting

State plainly what you verified and how, and what you did not. "Compiles" is not "works".
Use these words exactly:

| Word | Means |
|---|---|
| verified end to end | A real client of that version ran the scenario directly against Calcite with Refract installed. |
| schema-checked | `xlate` output parsed as the destination version's packet. |
| unit-tested | `calx test` passes for it. |
| written, untested | It compiles and nothing more. |

## Git and pull requests

Every task ends in one pull request against `main` on GitHub.

1. Work on a branch named `<area>/<short-name>`, such as `engine/core` or `steps/s047-107`.
2. Commit in small steps with short imperative messages: `Add VarLong to the wire reader`.
3. **Authorship.** Commits carry only the configured git user. Do not add `Co-Authored-By`
   lines, "Generated with" lines, session links or any other tool attribution to commits, pull
   request titles or bodies. Do not change `user.name` or `user.email`.
4. Before opening the pull request: `node tests/harness/bin/merge-main.js`, which merges `main` and
   [makes again what programs make](TESTING.md#merging-main), then `node tests/harness/bin/check.js`, which runs what your branch can have broken. When that reaches many
   versions it sweeps one of each kind, and says who does the others.
5. Open the pull request with a body that says what it adds, how it was verified (in the words
   above) and what is left.
   `node tests/harness/bin/wait.js` tells you when `ci` is done, or why it is red.
6. When your own checks pass, `gh pr merge <number> --auto --squash`. GitHub merges it when `ci`
   is green on Linux and Windows and deletes the branch ([the rule](CI.md#the-rule-for-main)).
   Don't wait for it. A red `ci` run is yours to fix, and so is a conflict, for which `ci` doesn't
   start: `node tests/harness/bin/merge-main.js` settles most of them. Look at `ci` on `main` after the merge: when that is red, mend it first. Do not
   force-push `main`. Do not merge a pull request that is not yours.
7. If the merge is blocked and you cannot fix it, leave the pull request open and say why.

Your final message ends with one line:

```
PR <full URL>, head <SHA>, <merged | open: reason>
```

## Updating the compatibility chart

When a direct client route is enabled or re-tested, use the [recording workflow](TESTING.md#recording-compatibility)
and include the results and what the script writes in the PR. Protocol steps alone do
not establish that a client can join Calcite. Run `node tests/harness/bin/compatibility.js --check`
before pushing a change to recorded results.

**Did you mend something a player notices, or find something new?** Change its line in `docs/what-differs.json` in the same pull request
and run `node tests/harness/bin/compatibility.js`, which writes [COMPATIBILITY](../COMPATIBILITY.md). The numbers there come from the tables and
the other generated pages, so run it after their generators too ([how](TESTING.md#the-numbers-on-that-page)).

## A new Minecraft version

Besides its step and tables, bring [newer textures](LEGACY_TEXTURES.md) up to date: change the version in
`tools/textures/jar.js` and the folder in `data.js`, run `node tools/textures/build.js` and commit what it wrote.
It fetches the new client, notes where its textures lie now and stops if one has a new name. Run it after a change in the mappings as
well: it only works through the versions they say something new of, and `ci` is red without it.
[Its README](../../tools/textures/README.md) has the rest. Until this is done, servers go on fetching from the
version before, which Mojang keeps up.

## Running things

- Build the binaries only when you need them. `check.js` builds what it uses, once for all worktrees.
- Pick free ports. The harness gives each task a port range. Never use 25565.
- Stop every process you start. Do not leave servers running when you finish.
- Do not install global tools or change machine-wide settings.
