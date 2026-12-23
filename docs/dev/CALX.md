# Calx field guide for Refract

A reference to scan, not a tutorial. It assumes you know Rust, C or Java and the Minecraft
protocol. Examples originally tested with `calx 0.1.0-nightly.202612171854`. The plugin and CI now use `calx 0.1.0-nightly.202612201104` (do not `calx update`). Where the
documentation (`$REF/calx-docs/calx-full.md`) and the compiler disagree, this guide follows the
compiler and says so.

**Every code block that starts with `// file: <path>` is a quotation.** The file is under
[calx-examples/](calx-examples/) (or in the repository when the path starts with `engine/`,
`proxy/`, `tools/`), has `@test` functions, and passes. `sh docs/dev/calx-examples/check.sh`
runs every example (79 checks: tests, the compiler's refusals, formatting, these quotations) and
`node docs/dev/calx-examples/check_quotes.mjs` checks that the blocks below really are lines of
those files. Blocks without that line are commands, output, or code shown as wrong.
`SKIP_NET=1` leaves out the one example that needs the internet.

Contents: 1 layout and commands · 2 types · 3 ownership · 4 errors and optionals · 5 control
flow · 6 collections · 7 interfaces and generics · 8 bytes · 9 standard library · 10 constant
data · 11 testing · 12 unsafe · 13 attributes · 14 performance · 15 the compiler's errors ·
16 style · cheat sheet.

---

The original examples mentioning the standalone proxy refer to the historical
checkout at `e423d0c`. See [the current build instructions](BUILDING.md)
for the native plugin.

## 1. Project layout, modules and commands

### Files are modules

One `.calx` file is one module. A file at the package root needs no `module` line and is named
by its file name. A file in a folder **must** start with a `module` line that matches its path
under the package root, or it does not compile.

```text
codec/                 calx.toml   [package] name = "codec"
  codec.calx           module codec            (the package's root module, named like the package)
  varint.calx          no module line needed
  steps/s001_002.calx  module steps.s001_002
```

```calx
// file: layout/codec/steps/s001_002.calx
module steps.s001_002

import varint.{encode}

/// Siblings are imported by their package-relative name, not `codec.varint`.
pub fn length_prefix(n: i32) -> List<u8> {
    return encode(n)
}
```

- `import a.b.{X, y}` brings `X` and `y` into scope and **not** `a` or `b`: `a.b.Z` is then an
  unknown name. `import a.b` brings `b`, used as `b.Z`. Unused imports are errors (e26).
- Nothing is visible outside its module unless `pub`. Private fields and methods stay in their
  module (e29). A `pub` signature or field may only show `pub` types.
- A file whose name starts with a digit works (`12_unsafe.calx`); the compiler calls its module
  `m12_unsafe` in messages.

### Packages and `calx.toml`

```toml
[package]
name = "refract_plugin"
version = "0.1.0"

[dependencies]
refract = { path = "../engine" }
```

A package is a folder with a `calx.toml`. A dependency's modules are imported with the
dependency's name in front: inside `engine/` a file says `import wire.{Reader}`, and `plugin/`
says `import refract.wire.{Reader}`; the engine's root module is `refract.refract`. The compiler
looks for the `calx.toml` nearest the main file; path dependencies are read in place (an edit is
in the next build). Git dependencies and `calx.lock` exist; Refract uses none.

Two packages from this repository, shown whole, are in `calx-examples/layout/`: `codec` (a
library with a folder of modules) and `app` (depends on it, imports `codec.steps.s001_002`).

```calx
// file: layout/app/main.calx
import codec.{framed, VERSION}
import codec.steps.s001_002
import net.listener
```

### Commands

| Command | Does |
|---|---|
| `calx check f.calx` | Compiles `f.calx` and every module it imports, runs nothing. Use it after every edit. |
| `calx test f.calx [word...]` | Runs the `@test` functions **of that one file**, each in its own process, in parallel. Words select tests whose names contain one. |
| `calx fmt <folder or file>`, `calx fmt --check` | Formats in place, or reports and exits 1. No settings. |
| `calx build [--release] f.calx [-o out]` | Writes `f.exe` and `f.pdb` beside the source unless `-o`. |
| `calx run f.calx -- args` | Builds and runs. Worked from Git Bash here; an earlier report of exit 127 did not reproduce. |
| `calx expand f.calx` | Prints the code the attributes generate (section 13). |

There is no "test the package" command. `calx test` runs only the tests written in the file you
name, not those of the modules it imports (`engine/refract.calx` runs its own 6 and none of the
imported modules'). A file with no `@test` makes `calx test` **exit 1**
(`has no tests; a test is a function marked @test`), so a loop over every file must pick files
with `grep -l '^@test'`. Package-wide, from the package folder; this passed here for
`engine` (67 files), `proxy` (16), `tools/datagen` (12) and `tools/xlate` (1):

```text
cd plugin && for f in $(grep -l '^@test' ./*.calx | sed 's|^\./||'); do calx test $f || echo FAIL $f; done
calx check plugin/refract_plugin.calx          # the entry file pulls in the rest
calx fmt --check engine tools docs plugin/*.calx     # exit 1 and the file names when something is unformatted
```

CI does the same for every tracked `.calx` file under `engine/`, `plugin/` and `tools/`, from the repository
root: `bash .github/scripts/calx-ci.sh check`, `fmt` or `test`; run it before you push. It takes two files at a time, or `JOBS`.
`test 1/3` runs a third of the tests, as `ci` does ([CI](CI.md)).

`calx test f.calx name` exits 1 if no test name contains `name`. `calx fmt` at the repository
root formats everything, so a `.calx` file that does not parse breaks it; that is why the
compiler's refusals of unparseable code here are `.calx.txt` files.

### Working directories and source roots

Two different things depend on where you run the command.

**The source root.** The documentation says the package root is the folder of the nearest `calx.toml`
above the file you name. The compiler does that for a path with a folder in it. For a bare file
name (`calx test lookup_test.calx`) or `./name` it makes the file's own folder the root, and a file
that belongs in a subfolder fails. Measured:

| Command (file `engine/mappings/lookup_test.calx`, `module mappings.lookup_test`) | Result |
|---|---|
| from the repository root: `calx test engine/mappings/lookup_test.calx` | passes |
| from `engine/`: `calx test mappings/lookup_test.calx` | passes |
| from `engine/mappings/`: `calx test ../mappings/lookup_test.calx`, or an absolute path | passes |
| from `engine/mappings/`: `calx test lookup_test.calx` (or `./lookup_test.calx`) | `error: module mappings.lookup_test must be in the folder mappings under the source root` |

The same happens to `proxy/login/rsa.calx` run from `proxy/login/`. The rule that makes it all
work: **name files by a path that has a folder in it** (from the repository root, as CI does, or
from the package folder), never a bare file name inside a subfolder.

**Run-time paths.** `std.fs` paths and `read_text("x")` are relative to the *current folder*
of the running test, not to the source file. `proxy/config.calx` has a test that reads
`example.toml`; written as `read_text("example.toml")` it passed from `proxy/` and failed from the repository
root with `unwrapped an error with !` (section 11 says why the message is so thin). It now tries
`proxy/example.toml` and then `example.toml`, because CI runs every test from the repository root
(`.github/scripts/calx-ci.sh test`) and workers often run from the package: do the same. Only `embed("file")`
(section 10) is relative to the module's own folder, which is why the embedded mapping tables
work from anywhere. A test that reads a file should try both folders, or embed the file.

---

## 2. The type system on one page

- Integers: `i8 i16 i32 i64 u8 u16 u32 u64 usize`, plus `bool`, `f32 f64`, `char` (a UTF-16 unit,
  Java's `char`, not a number), `rune` (a Unicode scalar). `usize` is the type of lengths and
  indexes and is 64 bits or 32 (wasm32), so a conversion is "exact" only if it is exact at both.
- **Arithmetic wraps** like Java, in debug and release, with no overflow panic: `i32.MAX + 1 == i32.MIN`,
  `250u8 + 10 == 4`, `0u32 - 1 == u32.MAX`; `/` truncates (`-7 / 2 == -3`), `floor_div` and `floor_mod` are Java's. A *constant*
  expression that overflows is an error (e02). Division by zero and out-of-range indexes panic.
  Shifts are masked like Java (`1 << 33 == 2` for `i32`), `>>` is arithmetic, `>>>` logical.
- **Shifts exist for `i32 i64 u32 u64 usize` only.** `flags << 1` on a `u8` is refused (e49):
  `u32(flags) << 1`.
- **No implicit conversions.** `T(x)` compiles only when every value of `x`'s type fits; the lossy
  ones are named:

```calx
// file: 02_types.calx
@test
fn exact_and_lossy_conversions() {
    let small: i32 = -5
    let big: i64 = 5000000000
    assert(i64(small) == -5)
    assert(i32.wrap(big) == 705032704)
    assert(u8.wrap(small) == 251)
    assert(i32.saturate(3.99) == 3)
    assert(u8.try_from(300) == none)
    // A negative i32 as the unsigned number the wire carries:
    assert(u32.wrap(-1) == 0xFFFFFFFFu32)
}
```

| From → to | Spelling |
|---|---|
| widening, same signedness (`u8→i32`, `u32→usize`, `i32→i64`) | `i64(x)` |
| `usize → i64`, `usize → i32`, `i32 → usize`, `i64 → u8` | `i64.wrap(x)`, `usize.wrap(x)` (keeps low bits, as Java's cast) |
| float → int | `i32.saturate(f)`, `i64.round(f)` (no `u8` directly: `u8.wrap(i32.saturate(f))`) |
| might not fit, input is untrusted | `u8.try_from(x)` gives `u8?` |
| `u8 → rune` | `rune(b)`; other integers do not convert to a `rune` exactly |

`i64(buf.len())` is refused (`` `usize` to `i64` can lose information ``, the message of e01 with
other types), which bites in byte code: `i64.wrap(buf.len())`. Indexes must be `usize` (e28): `xs[usize.wrap(i)]`.

- **Floats** follow IEEE. `x == f64.NAN` is a compile error (e03): use `.is_nan()`. Floats have no
  `Order`, so no `sort()` and no map key: `sort_by(|a, b| a.total_cmp(b))`.
- **`str` and `String`.** `str` is a read-only view of UTF-8 (literals); `String` owns. A literal
  becomes a `String` where one is wanted. `String(x)` takes a `str`, not a `String`: copy with
  `.copy()`. `+` does not join text (e04): interpolate `"{a}{b}"`. A literal brace is `\{`,
  `\}` (e45), or use a raw string `#"{"id": 7}"#`. Slices are byte ranges and must land on rune
  boundaries (`"é"[0..1]` panics; checked at compile time for literals).
- **Arrays** `[T; N]` have a constant length; **lists** `List<T>` grow. `[0; n]` with a run-time
  `n` needs a `List` type around it: `var zeros: List<u8> = [0; n]`. The same goes for a `match`
  whose arms give list literals of different lengths: without `let xs: List<T> = match ...` the
  first arm fixes the type as `[T; N]` and the others are refused (`expected [T; 2], found
  [T; 4]`).
- `own` is a reserved word, so it can't name a local.

```calx
// file: 02_types.calx
struct Settings {
    distance: i32 = 10
    hardcore: bool = false
    spawn: (i32, i32) = (0, 64)
}
```

Structs have default field values (`Settings()`, `Settings { hardcore: true }`). Tuples destructure
and take `.0`. Enums carry data and can have a representation, which is how a wire enum is spelled:

```calx
// file: 02_types.calx
/// A wire enum: a representation, and values for the variants.
enum Intent: u8 {
    Status = 1
    Login = 2
    Transfer = 3
}

@test
fn enums_with_a_representation() {
    assert(u8(Intent.Login) == 2)
    assert(Intent.try_from(3u8) == some(Intent.Transfer))
    assert(Intent.try_from(9u8) == none)
}

type Pos = (i32, i32, i32)
type Names<T> = List<T>
```

`type` makes an alias, the *same* type. `char` and `rune`: a literal `'a'` is whichever the place
wants, but a variable typed `char` does not go where a `rune` is wanted (e52). `String.push`
takes a `rune`; to append one ASCII character out of a table, `push_str(TABLE[i..i + 1])`.

---

## 3. Ownership as Calx does it

No lifetimes, no `&`. Values are either `Copy` (numbers, `bool`, `char`, `rune`, small tuples and
structs of those) or **owned** (`String`, `List`, `Map`, structs holding them). Assigning or
passing an owned value **moves** it. Parameters say what the callee may do:

| Parameter | Meaning | Call site |
|---|---|---|
| `x: T` | a **view**: read it, call `self` methods, cannot move it or part of it | `f(x)` |
| `x: own T` | takes it; the caller's variable is gone afterwards (`Copy` types just copy) | `f(x)` |
| `x: mut T` | exclusive access; may change it and nothing else sees it during the call | `f(mut x)` |
| `self` / `mut self` / `own self` | the same three for methods | `x.m()` |

`x.copy()` makes an independent copy of an owned value; on a `Copy` value it is an error (e10).
`for x in xs` gives views; `for x in mut xs` gives mutable ones and the loop must change `x`.
A `var` that is never changed, a `mut` parameter never changed and any unused name are errors.

**What the checker rejects that Rust accepts**, each with its refusal in `calx-examples/errors/`:

- Shadowing: `let n = 1; { let n = 2 }` (e14), and a local named like a function in scope.
- Returning one of two input views (`if c { a } else { b }`, e15): take them `own`, or copy.
- `swap2(mut xs[0], mut xs[1])` (e17): two disjoint elements are not provable; use `xs.swap(i, j)`.
- Storing a closure that captures anything (e20) or one that changes its captures (e12).
- `s.b.extend(s.a.copy())`: `extend` may not take anything from the value it changes, even a
  different field or a copy (e47, and the compiler's "add a copy" does not help). Bind it first.
- Unused anything, and `var` never changed (e13, e26, e43).

(Disjoint fields and `xs.push(i32.wrap(xs.len()))` are accepted, as in Rust.)
An earlier worker's note said `mut x` cannot be used inside an argument of an `if` used as an expression.
Not reproduced: `if f(mut x) > 0 {..}`, `use_it(if c { f(mut x) } else { 0 })` and `if c { f(mut x) + 1 } else { 0 }`
all compile with this compiler. If you meet it, bind the call to a local first.

### The five ownership errors you will hit first

```calx
// file: 03_ownership.calx
    let n = len_of(a)            // a view: `a` is still ours
    let b = a                    // now it moves
    let c = b.copy()             // when both are needed
```

1. **Use after move (e05)** `` `a` was moved, so it can't be used here ``: pass a view, or `.copy()`.

```calx
// file: 03_ownership.calx
fn body_of(p: own Packet) -> List<u8> {
    return p.body
}

fn body_copy(p: Packet) -> List<u8> {
    return p.body.copy()
}
```

2. **Moving out of a view (e06, e15, e16)** `can't move p.body out of p, a view of the caller's
   value`: the parameter is a view. Take it `own`, or `.copy()` the part.

```calx
// file: 03_ownership.calx
    let looked_at = names[0].copy()
    let removed = names.remove(0)
    let last = names.pop() ?? "none"
```

3. **Moving an element out of a list (e07)**: `names[0]` can only be read or copied. `remove(i)`,
   `swap_remove(i)` and `pop()` take it out.

```calx
// file: 03_ownership.calx
        total += consume(s.copy())
        total += consume(fresh)
        fresh = String("xy")         // a new value before the loop comes around
```

4. **A move in a loop (e08)**: copy it, or give the variable a new value before the next pass.

```calx
// file: 03_ownership.calx
            extra.push(4)
    xs.extend(extra)
    // To change the elements in place:
    for x in mut xs {
        x *= 10
    }
```

5. **Changing a list while a `for` goes over it (e09, e18)** `xs can't be changed while a for loop
   goes over it`: collect, then apply after the loop; `for x in mut xs` for in-place edits; or
   an index `while` loop. The rule includes `self` when you loop over `self.items` and call a
   `mut self` method.

Also: **`mut` alone (e11, e17)**: `copy_into(mut p, p)` is refused, because `mut` means nothing else
sees the value during the call. Pass a copy of the part you need.

Patterns that satisfy the checker:

```calx
// file: 03_ownership.calx
// Optionals as a place that can give its value up, so a struct can lend it out and take it back.
struct Conn {
    key: List<u8>?
}

fn key_len(c: mut Conn) -> usize {
    let k = c.key.take() else return 0
    let n = k.len()
    c.key = some(k)
    return n
}
```

- `opt.take()` moves a value out of a field and leaves `none`; put it back with `some(...)`.
- A `match` arm that binds a name only *looks* (a view); in a function taking `own` it moves the
  part and takes the value apart (`reason_of` in `03_ownership.calx`).
- Fields move out of an owning variable one at a time (`let name = p.name`), and the variable
  is whole again after you assign that field back.
- Make state that several owners need `Shared(v)`: `s.value` reads, `s.copy()` shares it
  (`15_traps.calx`). `Box<T>` exists for single-owner heap values.
- Reserve a `mut` struct parameter for what you change; read the rest from other views.

---

## 4. Errors and optionals

`fn f() -> T ! E` can fail with an `E`. `fail e` fails. `try call()` passes the error up (the
caller must be `! E2` with `From<E> for E2`, e31 and e32). `call()!` unwraps and **panics** on
failure. A result can't sit in a variable: handle it where it is made (e23).

```calx
// file: 04_errors_and_optionals.calx
fn greet(raw: own String) -> String ! ParseError {
    let name = try parse_name(raw)
    return "hi {name}"
}

@test
fn matching_ok_and_err() {
    match greet(String("steve")) {
        ok(text) => assert(text == "hi steve"),
        err(_) => panic("should not fail"),
    }
    match greet(String("")) {
        ok(_) => panic("should fail"),
        err(ParseError.Empty) => {},
        err(TooLong(_)) => panic("wrong error"),
    }
```

- `ok`/`err` patterns work in `match`, `if let err(e) = f() {..} else {..}` and
  `let ok(v) = f() else { .. }`. A function that returns nothing but can fail matches `ok => ..`
  (no payload: `ok(_)` is refused).
- **Error types**: any type. `Error` is the catch-all (`fail "text"`); `.context("what")` prefixes it
  (`the port in the config: lots isn't a port`). Your own enum plus `impl From<Inner> for Outer`
  makes `try` convert:

```calx
// file: 04_errors_and_optionals.calx
impl From<IoError> for NetError {
    fn from(value: own IoError) -> Self {
        return NetError.Io(value)
    }
}
```

- **A test may be `! E`**, then `try` in it makes the error the failure (section 11).
- **`!` on a failing call panics without saying why**: it prints `unwrapped an error with !`
  and not the error. In tests and tools prefer `match`/`try`; `!` is for "cannot happen".
- **`T?` optionals**: `some(x)`, `none`; a `T` does not become a `T?` by itself (e22) and `none`
  needs a type (`let d: i32? = none`, e40). A method on an optional needs it taken out first
  (e34).

```calx
// file: 04_errors_and_optionals.calx
fn quarter(n: i32) -> i32 {
    let h = half(n) else return -1       // unwrap, or leave
    return half(h) ?? -2                 // unwrap, or use a default
}
```

`a ?? b` next to another operator takes parentheses (`(a ?? 0) + 1`). `p?.field` and
`word?.trim()` chain and give an optional; `p!.name` unwraps (panics on `none`, with
``unwrapped `none` with `!` ``). `while let x = stack.pop() { .. }` drains.

- **Errors from handlers**: a function value or interface method may fail, but a
  `fn(..) ! E` value cannot be named in a `pub` signature (section 7).
- `never` is the return type of a function that does not return (`fn fatal(..) -> never` in
  `proxy/refract_proxy.calx`).
- Reading untrusted bytes: nothing in `engine/wire.calx` panics on input; every read checks
  what is left first (`Reader.need`) and returns `! WireError`. Copy that rule.

---

## 5. Control flow, `match`, patterns, closures

`if`/`else` is an expression; `loop { break value }` gives a value; `while true` is refused, write
`loop` (e38). A function returns with `return` on every path, no implicit last expression (e21).
Code after a `return`/`break` is an error (e37). Comparisons do not chain, `and`/`or` need
parentheses when mixed, and a shift next to `+`/`-` needs them (e25).

```calx
// file: 05_control_flow.calx
fn describe(e: Event) -> str {
    return match e {
        Join(name) => name,
        Move { dx: 0, dz: 0 } => "stand",
        Move { dx, dz } if dx == dz => "diagonal",
        Move { .. } => "move",
        Leave => "leave",
    }
}
```

- A `match` must be exhaustive (e19) and every arm must be reachable. A capitalised name in a pattern
  is a variant or constant, never a binding. A struct pattern names every field or ends in `..`
  (e41). A variant may be written bare (`Join(name)`, `TooLong(_)`) or qualified
  (`ParseError.Empty`); both compile in a `match` on that enum.
- Patterns: literals, ranges (`1..10`, `i32.MIN..=-1`), constants, tuples, `a | b`, guards (`if`),
  bindings, `_`, nested. `for (i, x) in xs.enumerate()`, `zip`, `(0..10).step_by(3).rev()` exist.

```calx
// file: 05_control_flow.calx
fn state_of(next: i32, was_login: bool) -> str {
    return match (next, was_login) {
        (1, _) => "status",
        (2, true) => "login again",
        (2, false) => "login",
        (3, _) | (4, _) => "other",
        _ => "bad",
    }
}
```

**Closures** `|x| x + 1` read what they capture where it is. They can be *passed* to a parameter
typed `Fn(A) -> B` (read-only captures) or `FnMut(A)` (may change captures), and cannot be
*stored*. A closure whose parameters are `mut` is not possible (e44). A closure that captures
nothing is a plain function value and can be stored in a field or a table; a field's function is
called through parentheses.

```calx
// file: 05_control_flow.calx
// A closure that captures nothing is a plain function value, so it can be stored.
struct Command {
    name: str
    run: fn(i32) -> i32
}

fn triple(x: i32) -> i32 {
    return x * 3
}
```

```calx
// file: 05_control_flow.calx
        out.push((c.run)(5))          // a function in a field is called through parentheses
```

An `fn(..)` type also takes named functions (`triple`). For a handler that needs state, make a
struct that holds it and use the interface route of section 7.

---

## 6. Collections

| Type | Use it for | Order of iteration |
|---|---|---|
| `List<T>` | the default sequence; byte buffers | index order |
| `Deque<T>` | queues: `push_last`/`pop_first` | queue order |
| `Map<K,V>`, `Set<T>` | lookup by key | **unspecified**, depends on the history of the table |
| `LinkedMap`, `LinkedSet` | lookup plus insertion order (a re-inserted key keeps its place, a removed one goes last) | insertion |
| `SortedMap`, `SortedSet` | ordered keys, `floor`, `first`, `range(a..b)` | key order |
| `SlotMap<T>` | entities, connections: `insert` gives a handle that goes stale when the slot is reused | slot order |

Keys need `Hash` and `Equal`; floats and structs holding floats have none (e42).
**Anything that reaches the wire must not depend on `Map`/`Set` iteration order**: sort, or use a
`Linked` or `Sorted` table. `Json` objects are a `LinkedMap` for that reason.

```calx
// file: 06_collections.calx
    assert("{set}" == #"{dirt, sand, stone, grass}"#)
```

```calx
// file: 06_collections.calx
@test
fn map_and_set() {
    var counts = Map<String, i32>()
    for word in ["stone", "dirt", "stone"] {
        if let n = mut counts.find(word) {
            n += 1
        } else {
            counts.insert(String(word), 1)
        }
    }
    assert(counts["stone"] == 2 and counts["dirt"] == 1 and counts.len() == 2)
    assert(counts.get("air") == none)
    assert(counts.remove("dirt") == some(1))
```

- `m[k]` panics when the key is absent (`the key isn't in the map; add it with insert`); `m.get(k)` gives an optional; `m.find(k)` finds in place and
  `if let v = mut m.find(k)` changes the stored value.
- **`List` API**: `push pop insert remove swap_remove swap truncate reserve clear contains sort sort_by
  sort_by_key reverse sum min max map filter retain any all count find position extend copy`.
  There is no `resize` (e50: `[x; n]`, `extend`, or `truncate`) and no `index_of` (`position`).
- **Slices copy.** `xs[1..3]` is a new list. `xs.extend(ys)` copies `ys`.


**Mutating while iterating** is the checker's job to refuse (section 3, error 5). The shapes that
work:

```calx
// file: 06_collections.calx
    xs.retain(|x| x % 2 == 0)
    for v in mut counts.values() {
        v += 1
    }
    for (k, v) in counts {
        if v > 15 {
            dead.push(k)
        }
    }
    for k in dead {
        _ = counts.remove(k)
    }
```

`SlotMap` handles replace Rust's `Rc` webs: a removed entity's handle stays stale
(`contains` is false) even after the slot is reused (`slot_map_handles_go_stale`).

---

## 7. Interfaces and generics

```calx
// file: 07_interfaces_and_handlers.calx
interface Shape {
    fn area(self) -> f64

    /// A default method: impls get it unless they replace it.
    fn name(self) -> String {
        return "shape"
    }

    fn grow(mut self, by: f64)
}
```

- `impl Shape for Circle { .. }` must match every signature **exactly, parameter names included**
  (e35) and has nothing else. An impl lives in its type's module or its interface's. A method and a
  field cannot share a name (`size` field and `size()`), and neither can a type's own function and
  an interface's.
- **Built-in properties**: `Copy`, `Equal` (`fn eq(self, other: Self) -> bool`), `Order`, `Display`
  (`fn show(self)`, which *prints* with `print`), `Hash`. Structs and enums get `==` and `Order` by
  field automatically; write `Equal` only to change what equal means (`15_traps.calx`).
- **Static dispatch**: `fn total<T: Shape>(a: T, b: T)` is one copy per type, checked once, and may
  use only what its bounds give (e36). **Dynamic**: `dyn Shape` holds any implementor, so lists and
  maps can mix types; call through it as usual; `for s in mut shapes` mutates through it.

```calx
// file: 07_interfaces_and_handlers.calx
// Static dispatch: one copy of the function per type, checked once, bounds are all it can use.
fn total_static<T: Shape>(a: T, b: T) -> f64 {
    return a.area() + b.area()
}

// Dynamic dispatch: `dyn Shape` holds any implementor, so a list can mix types.
fn describe(s: dyn Shape) -> String {
    return "{s.name()} {s.area()}"
}
```

- Generic structs and impls: `struct Stack<T>`, `impl<T> Stack<T>`. Unused type parameters are errors.
  A call whose type cannot be worked out is an error, never a guess: `List<i32>()`.

### Handler tables: the shape Refract's step tables need

Three ways to keep *different* handlers in one table. Pick by what a handler needs.

**1. Function values**: same signature, no captured state. Simplest. A `fn(..) ! E` value works
inside one module:

```calx
// file: 07_interfaces_and_handlers.calx
type Handler = fn(mut Ctx, List<u8>) -> usize ! String

fn same(c: mut Ctx, body: List<u8>) -> usize ! String {
    c.out.extend(body)
    return body.len()
}
```

**It cannot cross a module boundary.** A function value that can fail may not appear in a `pub`
signature, type alias or field (e46):

``` text
error: `Result` isn't `pub`, so a `pub` type alias can't name it
```

(The documentation says the `! E` function type is unbuilt; it works in one module, and that is
the limit.) So the engine's step contract (`engine/step.calx`) is the second shape:

**2. An interface with a static method, registered through a generic method.** The type *is* the
handler; `H.run` names its static method as a function value kept in a **private** field.

```calx
// file: handlers/table.calx
/// One handler is one type. `run` has no `self`: the type is only a name for the behaviour.
pub interface Handler {
    fn run(ctx: mut Ctx) ! String
}

pub struct Table {
    names: List<String>
    runs: List<fn(mut Ctx) ! String>
}

impl Table {
    pub fn new() -> Table {
        return Table { names: [], runs: [] }
    }

    /// `H.run` names the static method as a function value.
    pub fn add<H: Handler>(mut self, name: str) {
        self.names.push(String(name))
        self.runs.push(H.run)
    }
```

```calx
// file: handlers/main.calx
struct Echo {}

impl Handler for Echo {
    fn run(ctx: mut Ctx) ! String {
        let data = ctx.input.copy()
        ctx.output.extend(data)
    }
}
```

and `t.add<Echo>("copy")`. The same code in the repository, with a generic state `S`:

```calx
// file: engine/step.calx
pub interface Handler<S> {
    fn run(ctx: mut Ctx<S>) ! Error
}
```

**3. An enum of kinds** when most entries are "same", "rename to N" or "drop" and a few carry a
function (`enum Action { Same, Rename(i32), Rewrite(Handler), Drop }`, test `enum_table`):
exhaustive, one `match`. **4. `dyn Interface`** when handlers carry their own mutable state:
`Map<i32, dyn Step>`, `if let s = mut steps.find(1) { s.handle(..) }` (test `dyn_table_with_state`).

Rule of thumb: stateless and same module → function values; across modules → interface + generic
`add<H>`; mixed kinds → enum; stateful → `dyn`.

---

## 8. Bytes

A packet is a `List<u8>`. There is no slice *view*: `xs[a..b]` copies. Read by moving a cursor over
a list the reader owns (no copy), write by pushing onto a list that is reused.

```calx
// file: 08_bytes.calx
/// Reads from a list without copying it: `at` moves, the bytes stay where they are.
struct Reader {
    data: List<u8>
    at: usize
}

    pub fn u16(mut self) -> u16 ! DecodeError {
        try self.need(2)
        let v = u16_be(self.data, self.at)
        self.at += 2
        return v
    }
```

Calcite's `Reader`/`Writer` (`src/protocol/wire.calx`) and Refract's `engine/wire.calx` are the same
design: `Reader { data: List<u8>, at: usize }` made with `Reader.new(own List<u8>)` and finished
with `into_bytes(own self)`; `Writer { data: List<u8>, .. }` with `Writer.new()` and
`into_bytes(own self)` to hand the buffer on without a copy. Use `engine/wire.calx`; do not write a
third one.

```calx
// file: 08_bytes.calx
    assert(hex(w.data) == "ac02fffffffe0268690000000000000001")
    // The same memory holds the next packet.
    let cap = w.data.capacity()
    w.data.clear()
    w.varint(1)
    assert(w.data == [1] and w.data.capacity() == cap)
```

`std.bytes`: `u16_be u32_be i64_be` (read at an offset), `put_u32_be put_i64_be` (append),
`set_u32_be` (patch in place), `hex`, `from_hex` (`List<u8>?`). A length prefix is patched without a
second buffer:

```calx
// file: 08_bytes.calx
@test
fn length_prefix_patched_in_place() {
    // Reserve four bytes, write the body, then patch the length: no second buffer.
    var out: List<u8> = []
    put_u32_be(mut out, 0)
    out.extend([1, 2, 3])
    let body_len = u32.wrap(out.len() - 4)
    set_u32_be(mut out, 0, body_len)
    assert(out == [0, 0, 0, 3, 1, 2, 3])
}
```

- **VarInt**: 7 bits at a time in a `u32`: `(i32(b) & 0x7F) << shift`; stop at 5 bytes. Convert with
  `u32.wrap(v)` and `i32.wrap(u)`; negative VarInts are five bytes.
- **Text**: `String.from_utf8(list)` gives `String?`; `s.to_bytes()`; `"€".to_bytes()` is 3 bytes.
  `str.len()` counts bytes. `String.from_utf8(self.data[a..b])` copies the range; that is the
  price of a string field.
- **Forwarding a range without copying**: hand out offsets (`for i in from..p.len()`), or keep the
  whole packet and the ID separately. Section 14 measures it: the copy is cheap for packet-sized
  data, so do not contort the code for it.
- `xs.extend(ys[a..b])` copies a range of `Copy` elements as one block with no list made in between,
  and is as fast as `memcpy` (section 14). `engine/wire.calx` copies ranges this way and needs no `unsafe`.
- Binary stdin/stdout: `std.io.read(mut buf, n)` and `std.io.write(bytes)` are byte-exact on Windows
  (`0x0A 0x0D 0x1A 0x00` all survive; measured).

---

## 9. The standard library Refract needs

Source: `~/.calx/std/*.calx`; every function is documented there. Each example is a real test. Clocks,
threads and `std.net` need `unsafe` or the OS and do not build under `--safe-only` (section 12).

**`std.net`**: one event loop, nothing blocks on a socket. Port `0` takes a free port. `net.poll(ms,
mut events)` fills the list with `Connected`, `Accepted`, `Received`, `Closed`, `Woken`, `Datagram`;
after `Received(c)`, `net.read(c, mut bytes)`. `proxy/host.calx` is the full pattern.

```calx
// file: 09_std_net.calx
    let net = Net.new()!
    let port = net.listen("127.0.0.1", 0)!
    let client = net.connect("127.0.0.1", port)!
    var events = List<Event>()
        net.poll(1000, mut events)
        for e in events {
            match e {
                Connected(c) => {
```

**`std.zlib`**: `compress(bytes, Format.Zlib, 6)`; `decompress(bytes, Format.Zlib, max)` fails with
`zlib.Error.TooLong` past `max`, which is how a packet that inflates beyond its length prefix is stopped.

```calx
// file: 09_std_crypto.calx
    let packed = zlib.compress(body, Format.Zlib, 6)
    let unpacked = zlib.decompress(packed, Format.Zlib, 1024)!
        err(e) => assert(e == zlib.Error.TooLong),
```

**`std.crypto`**: `Cfb8.new(key, iv)`, one per direction, `encrypt(mut bytes)` in place, state carries
across calls; `RsaKey.generate(bits)`, `public_der()`, `public_key().encrypt(x)!`, `decrypt(x)` gives
`List<u8>?`; `random_bytes(n)`, `compare_digest`, `X25519Key`.

```calx
// file: 09_std_crypto.calx
    let secret = from_hex("000102030405060708090a0b0c0d0e0f")!
    var enc = Cfb8.new(secret, secret)
    enc.encrypt(mut a)                 // in place
    enc.encrypt(mut b)                 // carries on from the last call
    let server = RsaKey.generate(1024)
    assert(server.public_der().len() == 162)        // what the encryption request carries
    let sent = server.public_key().encrypt(secret)!
    assert(server.decrypt([1, 2, 3]) == none)       // bad input is none, not a panic
```

**`std.hash`**: `sha1(bytes)`, `hmac_sha256(key, msg)`, `digest(Algorithm.Sha256, ..)`. Mojang's login
digest (SHA-1 read as a signed number) is `server_hash` in `09_std_crypto.calx` and reproduces the wiki's
vectors for `Notch`, `jeb_` and `simon`; `proxy/login/rsa.calx` has the production one.

```calx
// file: 09_std_crypto.calx
    let mac = hmac_sha256("Jefe".to_bytes(), "what do ya want for nothing?".to_bytes())
    assert(hex(mac) == "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843")
```

**`std.http`**: `fetch(url)` waits (tools, tests); `get(url, headers, timeout_ms, max_bytes)` starts a request
that you poll with `r.done()` between ticks and finish with `r.wait()`. HTTPS uses the system's TLS. The
test needs the network.

```calx
// file: 09_std_http.calx
    let accept = Header { name: "Accept", value: "application/json" }
    var r = get("https://api.minecraftservices.com/publickeys", [accept], 5000, 1048576)
    while not r.done() {
        // a server would run its tick here
    }
    match r.wait() {
        ok(resp) => assert(resp.status == 200),
```

**`std.json`**: `@json` on a struct writes `from_json_text` and `to_json_text` from its fields (defaults,
optionals, `@json_key("maxPlayers")`); `parse(text)` gives a `Json` tree (`get`, `at`, `pointer`).
**`std.toml`**: `toml.parse(text)` gives a `Toml` tree (`get`, `path("a.b")`, `as_i64()`), and errors name
the line; `proxy/config.calx` is Refract's config reader.

```calx
// file: 09_std_formats.calx
    let s = try Server.from_json_text(#"{"name": "lobby", "maxPlayers": 50}"#)
    assert(s.to_json_text() == #"{"name":"lobby","maxPlayers":50,"motd":null,"port":25565}"#)
    let tree = try parse(#"{"id": 7, "pos": [1.5, -2]}"#)
    assert(tree.pointer("/pos/1") == some(Json.Int(-2)))
    let port = (config.path("network.port") ?? Toml.Int(25565)).as_i64() ?? 25565
```

**`std.nbt`**: `Tag` (a sum type), `NbtFile.new(root).encode()` and `NbtFile.decode(bytes)` for files (gzip, named
root), `encode_any` and `decode_any(bytes, mut at)` for the unnamed network form of 1.20.2 and later,
`parse_snbt`, `NbtPath`. Refract's own `engine/nbt/tag.calx` carries what the engine needs.
**`std.palette`**: paletted containers as chunk sections use them: `Strategy.block_states(n)`,
`Strategy.biomes(n)`, `PalettedContainer.new/get/set/write/pack/unpack`.

```calx
// file: 09_std_formats.calx
    encode_any(Tag.String("hi"), mut out)
    assert(out == [8, 0, 2, 104, 105])
    let back = decode_any(out, mut at)!
    assert(sent[0] == 4)                   // bits per entry, then the palette, then the longs
```

**`std.fs`**: `read_text(path)` gives `String?` inside `! Error`; `write`, `rename`, `list`, `temp_dir`,
`make_dir_all`, `remove_dir_all`. Write a temp file and `rename` it for an atomic write. Paths are relative to
the current folder (section 1).

```calx
// file: 09_std_system.calx
    write("{dir}/server.properties.tmp", "motd=A Calx server\n".to_bytes())!
    rename("{dir}/server.properties.tmp", "{dir}/server.properties")!
    assert(read_text("{dir}/server.properties")! == some("motd=A Calx server\n"))
```

**`std.cli`**: `@cli` on a struct writes `Args.parse()`, `parse_from(list)` and `Args.help()`; doc comments
become the help text; `@short("v")`, `@positional`, `@choices` enums, defaults (`proxy/refract_proxy.calx`).

```calx
// file: 09_std_system.calx
    let a = Args.parse_from(["refract.toml", "-v", "--port", "25580", "--mode=plugin"])!
    assert(a.config == "refract.toml" and a.verbose and a.port == 25580 and a.mode == Mode.Plugin)
```

**`std.thread`**: `Receiver<T>()` is a queue; `.sender()` makes senders (`send`, `close`); `wait()` gives `T?`
and `none` once closed and drained. A worker is a type implementing `Task` with `fn run(own self)`, started
with `unsafe { Thread.spawn(task) }` and finished with `t.join()`. The engine's `Atlas` is not `Send`: make
one per worker thread (`requests/engine-core.md`).

```calx
// file: 09_std_system.calx
    let t = unsafe { Thread.spawn(Squarer { jobs: jobs, out: results.sender() }) }
    to_worker.close()
    while let s = results.wait() {
    t.join()
```

**`std.time`**: `unsafe { Instant.now() }` (monotonic; `.nanos_since(t0)` is a `u64`), and `DateTime`.
**`std.log`**: `config(level: Level.Info, format: "...")!`, then `info("..")` and `logger("net").warning("..")`;
output goes to **standard error**, in Python's `logging` format.

```calx
// file: 09_std_system.calx
    let d = DateTime.new(2026, 1, 31, 9, 30)!
    assert(d.add_months(1).iso() == "2026-02-28T09:30:00")
    config(level: Level.Info, format: "%(levelname)-7s %(name)s: %(message)s")!
```

Also used in the repository: `std.signal.handle` and `std.process.exit` (proxy), `std.io`,
`std.text.mutf8`, `std.text.utf8`, `std.env.args`.

---

## 10. Large constant data

Three ways, measured on this machine (Windows 11, debug and `--release`, `calx build`, cold; each
program sums the table so nothing is dropped; times are wall-clock of the whole command):

| Table | `const T: [i32; N] = [...]` | `fn() -> List<i32> { return [...] }` | `embed("t.bin")` | text parsed at start |
|---|---|---|---|---|
| 1 000 | 101 ms | 102 ms | 100 ms | 99 ms |
| 200 000 | 219 ms | 361 ms | 98 ms | 119 ms |
| 2 000 000 (debug / release) | 1 382 / 1 509 ms | 2 758 / 2 964 ms | **120 / 225 ms** | 311 / 422 ms |
| `calx check`, 2 000 000 | 846 ms | 508 ms | **57 ms** | 94 ms |

| Shape | Size | Build, debug / release |
|---|---|---|
| `const T: [(i32, str); N]` (tuples with text) | 100 000 | 1.2 s / 1.5 s |
| `fn names() -> List<String> { return ["..", ..] }` | 100 000 | 0.9 s / 1.1 s |
| **a function of `out.push(x)` statements, one per element** | 20 000 | 2.8 s / **42.9 s** |
| the same | 100 000 | 11.4 s / **over 300 s (killed)** |

- **Fast**: `embed` of a binary file, then a `const` array, then text parsed once at start-up.
- **Never** generate code that is a statement per element. Release builds degrade badly: 20 000
  `push` lines took 43 s.
- `engine/gen/*.calx` are large `const` tables of `i32`/`str` made by `tools/datagen`; they are
  27 to 30 KB each and cheap. The registry mapping tables are one embedded file, read where it is:

```calx
// file: engine/mappings/data.calx
pub const WORDS: [u16; 2047409] = embed("mappings.bin")
```

```calx
// file: 10_embedded_data.calx
const BYTES: [u8; 16] = embed("10_table.bin")
// The same file as eight little-endian u16 values, or four u32 values.
const WORDS: [u16; 8] = embed("10_table.bin")
const LONGS: [u32; 4] = embed("10_table.bin")
```

- `embed("path")` is relative to the **module's folder**, not the working directory, so tests pass
  from anywhere. The array length must equal the file's size (e48:
  `../10_table.bin is 16 bytes, so the array is [u8; 16], not [u8; 10]`); wider elements are
  little-endian. The path cannot contain `{...}`. The generator must write the size into the source
  (`mapfmt.calx` does).
- An embedded constant is read in place (`BYTES[at]`); a `const` cannot be made *from* it. Copy
  into a `List` at run time (`a_constant_cannot_be_copied...`). The link drops tables nothing reads.
- `embed` fills fixed-size arrays only. To read a file of unknown size in a test use
  `std.fs.read_text` (and mind the working directory).
- Tables of tuples and structs are constants too (`PAIRS`, `VERSIONS` in the example).

---

## 11. Testing

`@test fn name() {..}` in any file; `calx test file [word..]` runs each in its own process, so a
panic fails only that test. A passing test **shows nothing it printed**; to look at a value, make
the test fail with it (`panic("{x}")`, or the `assert` message).

```calx
// file: 11_testing.calx
@test
fn varint_reads_300() {
    var at = 0usize
    let n = read_varint([0xAC, 0x02], mut at)!
    assert(n == 300, "300 expected, got {n}")
    assert(at == 2)
}
```

- **There is no `assert_eq`** (e30). Write `assert(a == b, "message {a}")`. `assert(false, ..)` is refused
  (e51): `panic("..")`. Compare floats with a margin (`(v - 0.3).abs() < 1e-9`).
- **Testing a function that fails**: match its result; `!` would panic and fail the test.

```calx
// file: 11_testing.calx
@test
fn varint_fails_on_a_short_read() {
    var at = 0usize
    match read_varint([0x80], mut at) {
        ok(_) => panic("a short VarInt must fail"),
        err(e) => assert(e == "ran out of bytes at 1"),
    }
}
```

- A test may be declared `! E` and use `try` (`varint_with_try`); then an error is reported as the test's
  failure with its own text. The documentation describes no expect-a-panic test: keep the check apart from the panic.
- **What failures look like** (`failures/unwrap_hides_the_error.calx.txt`, real output):

```text
FAIL  bang_hides_the_error: exit status 101
    panic at failures/unwrap_hides_the_error.calx:15:13: unwrapped an error with `!`
FAIL  match_shows_it: exit status 101
    panic at ...:24:19: parse failed: x is not a number
FAIL  try_in_a_test: exit status 1
    error: x is not a number
FAIL  assertion_with_values: exit status 101
    panic at ...:39:5: assertion failed: a was 2
FAIL  unwrapping_none: exit status 101
    panic at ...:45:13: unwrapped `none` with `!`
FAIL  index_out_of_range: exit status 101
    panic at ...:53:15: index 5 is out of bounds for length 1
```

- **Organisation**: `module` tests next to the code (the repository does: `engine/wire.calx` has 14), and
  a separate `*_test.calx` for big suites (`engine/pipeline_test.calx`, 17; its `module` line must
  match its folder). Tests in a folder need `module a.b` (section 1).
- **Table of cases**: loop with the case in the message (`several_cases`).
- Tests that listen on a port use port `0`. Tests that need files: section 1.
- **A file's tests, not the package's** (section 1). `calx test` of a file with no tests exits 1.
- Mark tests as the repository words: *unit-tested* means `calx test` passes
  (`AGENT_GUIDE.md`, "Reporting").

---

## 12. `unsafe`, `extern "C"`, `--safe-only`, `--plugin`

```calx
// file: 12_unsafe.calx
// A C function declared by its signature; it comes from the C runtime that every program links.
extern "C" fn abs(x: i32) -> i32           // refused by --safe-only
extern "C" fn memcpy(to: *u8, from: *const u8, n: usize) -> *u8   // refused too
```

```calx
// file: 12_unsafe.calx
fn copy_range(src: List<u8>, at: usize, n: usize) -> List<u8> {
    var out = List<u8>()
    if n == 0 {
        return out
    }
    out.reserve(n)
    unsafe {                                // refused by --safe-only
        _ = memcpy(out.as_mut_ptr(), src.as_ptr().add(at), n)
        out.set_len(n)
    }
    return out
}
```

- Outside `unsafe { }` Calx is memory-safe. In it: raw pointers (`xs.as_ptr()`, `.add(i)`, `.read()`),
  C calls, `unsafe fn`, `list.set_len`. A block that does nothing unsafe is an error. A pointer cannot
  leave its block. An `unsafe fn` can only be called from `unsafe`.
- **Some std things are `unsafe` although they look safe**: the clock (`Instant.now()`) and threads
  (`Thread.spawn`). The calls in `std.net`, `std.http`, `std.fs` and `std.crypto` are safe.
- **`--safe-only`** forbids `unsafe`, `unsafe fn`, `extern` declarations, raw pointer types, outside `std` and
  modules you bless: `--allow-unsafe-module MOD` (matches `MOD` and `MOD.*`) or, in the main package's
  `calx.toml`, `allow_unsafe_modules = ["mod"]` under `[package]` (documented, not run).
- **`--plugin`** (`calx build --plugin`, also for `check`) implies `--safe-only` and `--fuel` (an instruction
  budget) and writes `calx_plugin_info` (documented); it requires at least one `@export_c` function
  (`a plugin exports at least one function to C: mark it @export_c`, seen). A trusted plugin can opt out
  with `--allow-unsafe` (documented).
- **The engine is safe-only.** `engine/wire.calx` used `memcpy` in three `unsafe` blocks until
  the plugin work replaced them with `extend` on a slice: same speed (section 14), and
  `calx check --safe-only engine/refract.calx` passes; CI checks it. Blessing a module with
  `--allow-unsafe-module` does not help a Calcite plugin: Calcite's source compiler forces
  `allow_unsafe_modules = ["calcite.abi"]`, and `--allow-unsafe` stamps `trusted_required`, which
  Calcite refuses unless the operator lists the plugin in `trusted-plugins`
  (`docs/dev/CALCITE_LIMITS.md`). The plugin build uses safe-only mode plus the generated SDK glue.

---

## 13. Attributes

An attribute is `@name` or `@name(args)` before a declaration. The compiler knows eleven
(`@test`, `@track_caller`, `@export_c`, `@link`, ...). Every other one is an **`@attribute` function
written in Calx**, imported like any function: it receives the declaration (`StructDecl`,
`EnumDecl`, `FnDecl` from `std.meta`) and returns a `Generated` holding Calx source text, which is
compiled as if you had written it. `@json` and `@cli` in std are such functions; so are Calcite's
`@packet`, `@wire`, `@wire_enum` and `@packets` in `src/protocol/codegen.calx`, which write a struct's
`read` and `write` from its field types (`@varint`, `@max(n)`, `@rest` on fields).

**Refract can define its own**, verified in `calx-examples/attrs/`:

```calx
// file: attrs/gen.calx
@attribute("varint")
pub fn encode(decl: StructDecl) -> Generated ! String {
    var body = String()
    for f in decl.fields {
        var is_varint = false
        for a in f.attributes {
            if a.name == "varint" {
                is_varint = true
            }
        }
        if f.ty.text == "u8" {
            body.push_str("        out.push(self.{f.name})\n")
```

```calx
// file: attrs/main.calx
@encode
struct Move {
    @varint
    entity: i32
    flags: u8
    x: i32
}
```

`calx expand attrs/main.calx` shows what it wrote:

```text
impl Move {
    pub fn encode(self, out: mut List<u8>) {
        put_varint(mut out, self.entity)
        out.push(self.flags)
        put_u32_be(mut out, u32.wrap(self.x))
    }
}
```

- The names in `@attribute("varint")` are the *field* attributes it accepts; any other is an error at
  the use. The generated text is compiled in the module that uses the attribute, so it sees that
  module's imports (`put_varint` above). Returning `Generated ! String` lets the attribute refuse:
  the message becomes the error at the use (`attrs/refuses.calx`).
- Attributes run while the program compiles; `calx expand` is how to see what they wrote.
- Whether to use one: Calcite's `@wire` is the reason its codec is short. Refract's engine
  reads and writes by hand through `Reader`/`Writer` so that each step controls its bytes. An
  attribute pays off for dozens of identical shapes; one step's handler does not need it.
  Refract does not depend on Calcite, so its attributes are not importable; copy the idea.

---

## 14. Performance

What allocates: every `List`/`String`/`Map` that grows, `xs[a..b]` (a new list), `.copy()`,
`"{x}"` interpolation (a new `String`), `s.to_bytes()`, `String.from_utf8(..)` and `Box`.
Debug builds also check the allocator and report leaks (exit 102, a Calx bug); `CALX_LEAKS=1` shows
where.

**Reuse buffers.** `clear()` keeps capacity; pass the buffer in as `mut`:

```calx
// file: 14_performance.calx
/// A buffer that lives longer than the packet: `clear` keeps its memory.
fn frame_reused(out: mut List<u8>, body: List<u8>) -> usize {
    out.clear()
    put_u32_be(mut out, u32.wrap(body.len()))
    out.extend(body)
    return out.len()
}
```

**`Arena`** for scratch lists freed at once (`a.list<T>()` and `a.reset()`). Rules: a local `let` or a
`mut` parameter only, `Copy` elements, never a field or a return value, and `reset` before the lists
of a pass are made.

```calx
// file: 14_performance.calx
fn scratch_arena(a: mut Arena, n: i32) -> i64 {
    a.reset()
    var xs = a.list<i32>()
    for i in 0..n {
        xs.push(i)
    }
```

**Measure.** `calx run [--release] 14_performance.calx` prints these (200 000 rounds of a 1 KB
packet or a 100-element scratch list; 1 000 000 for the strings; this machine; two release runs gave
the same numbers):

| Variant | debug | `--release` |
|---|---|---|
| `for b in p[2..]` (copies 1 KB per packet) | 149 ms | 7 ms |
| index loop `for i in 2..p.len()` (no copy) | 339 ms | 16 ms |
| a fresh `List` per frame | 17 ms | 3 ms |
| a reused `List` | 2 ms | 1 ms |
| scratch `List` | 78 ms | 11 ms |
| scratch `Arena` | 50 ms | 8 ms |
| `"id:{i}:{i}"` per item (1 000 000) | 52 ms | 15 ms |
| `String` reused | 13 ms | 4 ms |

- **Release is 2 to 20 times faster** than debug for loops like these. `--release` is `-O3` with ThinLTO
  across modules and the same checks (bounds, overflow-as-wrap, divide by zero). Never judge speed in
  debug. A release build of a large program takes longer (section 10).
- The index loop lost to the copying slice loop: a bounds-checked index costs more than a 1 KB copy,
  so **do not contort code to avoid a slice copy of packet size**; measure first. The reused buffer
  is the one clear win.
- `Instant.now()` needs `unsafe`, so a benchmark is a `main`, not a plugin.
- **`memcpy` buys nothing over `extend` on a slice.** `engine/wire.calx` before and after it dropped
  `memcpy`, release, 835 packets of the 26.4.1 capture (160 KB) 2,000 times, three runs each:
  `Reader.bytes` 33/33/33 ms with `memcpy`, 30/32/30 ms with `out = data[a..b]`; `copy_rest_to`
  19/22/19 against 19/21/19; `append_to` 19/19/19 against 19/20/19; 8-byte `copy_to` calls
  128/129/123 against 130/118/118.
- A `--release` build of a `main` in a package **outside the repository** that depends on `engine`
  by an absolute `path` failed to link (`ld.lld: error: undefined symbol: wire__Writer__new`); the
  debug build of the same file linked. Put a benchmark inside a copy of the package instead.

---

## 15. The compiler's errors, as it prints them

Messages are the compiler's, first line; the file is in `calx-examples/errors/` and was produced for
real. All of them are errors; there are no warnings and no flags to relax anything.

| # | Message | Cause | Fix |
|---|---|---|---|
| 1 | [e01](calx-examples/errors/e01_lossy_conversion.calx) `` `i32` to `u8` can lose information; keep the low bits with `u8.wrap(...)`, as Java's cast does `` | `u8(n)` on a wider int | `u8.wrap(n)`, `u8.try_from(n)` |
| 2 | [e02](calx-examples/errors/e02_const_overflow.calx) `` this constant expression overflows `u32`; use `wrapping_sub` if wrapping is intended `` | `0u32 - 1` | `wrapping_sub`, or a runtime value |
| 3 | [e04](calx-examples/errors/e04_str_plus.calx) `` `+` needs numbers, not `str` `` | joining text with `+` | `"{a}{b}"` |
| 4 | [e05](calx-examples/errors/e05_use_after_move.calx) `` `a` was moved, so it can't be used here `` | owned value used after `let b = a` | pass a view, or `.copy()` |
| 5 | [e06](calx-examples/errors/e06_move_a_view.calx) `` can't move `p.body` out of `p`, a view of the caller's value; move a copy with `p.body.copy()` `` | returning a part of a plain parameter | `own` parameter, or `.copy()` |
| 6 | [e07](calx-examples/errors/e07_move_out_of_list.calx) `` can't move an element out of `names`; take it out with `remove` or `swap_remove`, or move a copy with `.copy()` `` | `let x = xs[0]` of an owned type | `remove`, `pop`, `.copy()` |
| 7 | [e08](calx-examples/errors/e08_move_in_loop.calx) `` `s` is moved here on every pass through the loop, so the next pass can't use it; move a copy with `s.copy()`, or give it a new value before the loop comes around `` | `consume(s)` in a loop | `s.copy()`, or reassign |
| 8 | [e09](calx-examples/errors/e09_change_while_iterating.calx) `` `xs` can't be changed while a `for` loop goes over it `` | `xs.push` inside `for x in xs` | collect and apply after, or `for x in mut xs` |
| 9 | [e11](calx-examples/errors/e11_mut_alias.calx) `` `p` is passed as `mut`, so it can't be used again in the same call `` | `f(mut p, p)` | pass a copy of the part |
| 10 | [e12](calx-examples/errors/e12_closure_changes_capture.calx) `` a closure reads what it captures where it is, so it can't change `n` unless it's passed to a parameter with an `FnMut` bound; change a copy in its body, or use a `for` loop `` | closure assigns to a captured variable | `FnMut` parameter, or a loop |
| 11 | [e13](calx-examples/errors/e13_var_never_changed.calx) `` `n` is declared with `var` but never changed; declare it with `let` `` | unneeded `var` | `let` |
| 12 | [e14](calx-examples/errors/e14_shadowing.calx) `` `n` is already defined; Calx doesn't allow shadowing `` | a second `let n` in scope | another name |
| 13 | [e19](calx-examples/errors/e19_non_exhaustive_match.calx) `` this `match` doesn't cover `Color.Blue`; add an arm for it, or `_ =>` for the rest `` | missing variant | add the arm |
| 14 | [e20](calx-examples/errors/e20_closure_stored.calx) `` this closure reads `n`, so it can't be a `fn(...)`, which holds nothing; pass it straight to a parameter with a bound such as `Fn(i32) -> i32`, which can read what it captures where it is `` | storing a capturing closure | a struct implementing an interface (section 7) |
| 15 | [e21](calx-examples/errors/e21_function_needs_return.calx) `` a function gives back its value with `return`: write `return` before this `` | implicit last expression | `return x * 2` |
| 16 | [e22](calx-examples/errors/e22_option_not_wrapped.calx) `` expected `i32?`, found `i32`; a value doesn't become an optional by itself: write `some(...)` `` | returning `n / 2` as `i32?` | `some(n / 2)` |
| 17 | [e23](calx-examples/errors/e23_result_dropped.calx) `` `parse` can fail, so handle its error here: pass it up with `try`, match `ok` and `err` with `match`, or unwrap it with `!` `` | `let r = parse(3)` | `try`, `match`, `!` |
| 18 | [e24](calx-examples/errors/e24_unused_value.calx) `` this `i32` value is unused; discard it with `_ = ...` if that's intended `` | a call whose value is ignored | `_ = three()` |
| 19 | [e25](calx-examples/errors/e25_need_parentheses.calx) `` a shift next to `+` or `-` needs parentheses to show which goes first `` | `1 << n - 1` | `1 << (n - 1)` |
| 20 | [e26](calx-examples/errors/e26_unused_import.calx) `` `hex` is imported but never used `` | leftover import | delete it |
| 21 | [e27](calx-examples/errors/e27_mismatched_int_types.calx) `` expected `i32`, found `i64`; keep the low bits with `i32.wrap(...)`, as Java's cast does `` | `a + b` of two widths | convert one side |
| 22 | [e28](calx-examples/errors/e28_index_is_usize.calx) `` expected `usize`, found `i32`; keep the low bits with `usize.wrap(...)`, as Java's cast does `` | `xs[i]` with an `i32` | `xs[usize.wrap(i)]` |
| 23 | [e29](calx-examples/errors/e29_private_field.calx) `` field `cents` of `Account` is private to `support_account` `` | field without `pub` read from another module | `pub`, or a method |
| 24 | [e31](calx-examples/errors/e31_try_in_infallible.calx) `` `try` passes the error up, but `run` can't fail; handle the error with `match`, or declare `! String` on `run` `` | `try` in a plain function | declare `! E`, or `match` |
| 25 | [e32](calx-examples/errors/e32_try_needs_from.calx) `` `try` passes the error up, but this call fails with an `IoError` and `packet` fails with a `NetError`; to convert one to the other, implement `From<IoError>` for `NetError` `` | two error types | `impl From<IoError> for NetError` |
| 26 | [e33](calx-examples/errors/e33_no_such_module.calx) `` there's no module `util` `` | wrong import path or a file in a folder without its `module` line (full message ends `it would be the file util.calx`) | check the path from the package root |
| 27 | [e34](calx-examples/errors/e34_method_on_optional.calx) `` `s` is a `String?`, which has no method `len`; for `String.len`, take the value out first: `s ?? String()`, `let s = ... else { ... }` or `s?.len()` `` | method on an optional | unwrap first |
| 28 | [e46](calx-examples/errors/e46_fallible_fn_in_pub.calx) `` `Result` isn't `pub`, so a `pub` type alias can't name it `` | `pub type H = fn(..) ! E`, also `pub fn make() -> H` and a `pub` field | interface + generic `add<H>` (section 7) |
| 29 | [e47](calx-examples/errors/e47_extend_from_own_field.calx) `` `ctx` is changed by `extend`, so it can't be what's added; add a copy `` | `ctx.out.extend(ctx.input...)` | `let data = ctx.input.copy()` first |
| 30 | [e45](calx-examples/errors/e45_brace_in_string.calx.txt) `` unclosed string literal `` | `"{\"id\": 7}"`: `{` starts interpolation (second message: `unclosed { in a string; write \{ for a brace`) | `\{`, or `#"..."#` |

Also real, one line each (files in the same folder):

- e36 `` values of type `T` can't be compared with `>`; give `T` the bound `Order` ``.
- e35 `` `grow` doesn't match `Grow`, which declares it as `fn grow(self, by: f64) -> f64` `` (parameter names too).
- e40 `` can't tell what kind of optional `none` is; give it a type, such as `let x: i32? = none` ``.
- e41 `` the pattern leaves out field `h`; match it, or end with `..` to skip the rest ``.
- e42 `` `Point` can't be a key of a map or a set, since it has no `Hash`, since it holds `f64` ``.
- e44 `` a closure's parameters are only read, so it can't be an `fn(mut List<u8>) -> usize` ``.
- e49 `` shifts work on i32, i64, u32, u64 and usize; convert the `u8` first, as Java does ``.
- e50 `` `List<i32>` has no method `resize` `` (also `index_of`: use `position`).
- e51 `` write `panic(...)` for an assertion that always fails ``.
- e52 `` expected `rune`, found `char`; a `char` may not be a valid rune ``.
- e48 `` `../10_table.bin` is 16 bytes, so the array is `[u8; 16]`, not `[u8; 10]` `` (embed length).
- e39 (`--safe-only`) `` `unsafe` isn't allowed in `--safe-only` builds; pass `--allow-unsafe` for a trusted plugin, or `--allow-unsafe-module m` if this module is SDK ABI glue ``.
- e30 `` unknown function `assert_eq` ``; e37 `` this code is never reached ``; e38 `` write `loop` for a loop that only ends with `break` ``; e43 `` function `helper` is never used ``.
- "module `a.b` must be in the folder `a` under the source root" (section 1: run from the package).
- `` `Copy` is a built-in name `` (a struct cannot be called `Copy`).

The compiler continues after the first error and prints all of them, then `N errors`; an error
caused by an earlier one (for example "never changed" on a variable whose later use was refused)
disappears when you fix the first.

---

## 16. Style

`calx fmt` has no settings. It: indents four spaces per open bracket, puts a space after `,` `;` `:`
and around operators and `=>`, none inside `()` `[]`, keeps one space in `{ x: 1 }`, keeps your
line breaks (a newline ends a statement; it neither wraps nor joins lines), keeps at most one blank
line, strips trailing space, ends with one newline. It refuses to touch a file that does not parse
and will not change what the code means. **It does not sort imports or names and does not enforce
naming**: those are conventions (Calcite's, and this repository's).

- Names: `snake_case` functions, methods, fields, locals, modules; `PascalCase` types, interfaces and
  enum variants; `SCREAMING_CASE` constants (`MAX_FRAME`). A type's constructor is `new`. `into_*`
  takes `own self`; `from_*` builds; conversions that can fail return `T?` or `! E`.
- Doc comments: `///` on every `pub` item and on the module (above its `module` line), in full
  sentences that say what and why, quoting vanilla's name where one exists (`Varint21FrameDecoder`).
  `//` for notes inside a body. No commented-out code (AGENT_GUIDE.md).
- Imports: one per module, sorted by path, names inside braces in ASCII order (`Reader, Writer, to_hex`:
  types before functions). Nothing unused.
- Tests: next to the code, named as the sentence they prove (`the_real_login_puts_the_two_sides_in_different_states`),
  real bytes where you can get them.
- Errors that reach a person say what was being done and name the value, and copy vanilla's text
  where vanilla has one (`engine/wire.calx`).
- No tabs, no CRLF (`.gitattributes` normalises to LF).

---

## Cheat sheet

```text
calx check f.calx            calx test f.calx [word]        calx fmt --check engine tools docs plugin/*.calx
calx build --release f.calx -o out     calx run f.calx -- args     calx expand f.calx
Name files by a path with a folder in it (CI runs from the repository root). No @test => `calx test` exits 1.
```

| Want | Write |
|---|---|
| lossless / lossy / checked cast | `i64(x)` / `i32.wrap(x)`, `i32.saturate(f)` / `u8.try_from(x)` |
| index with an `i32` | `xs[usize.wrap(i)]` |
| shift a byte | `u32(b) << 8` |
| join text | `"{a}{b}"`; literal brace `\{`; raw `#"..."#` |
| `String` from a `String` | `s.copy()` (`String(x)` wants a `str`) |
| borrow / take / mutate | `x: T` / `x: own T` / `x: mut T`, call `f(mut x)` |
| keep two copies | `.copy()` (owned types only) |
| take out of a list | `remove(i)`, `pop()`, `swap_remove(i)` |
| move a field out of `&mut` | `opt.take()`, put back with `some(v)` |
| change a list while looping | `retain`, collect then apply, `for x in mut xs` |
| `extend` from the same struct | `let data = s.a.copy()` then `s.b.extend(data)` |
| fail / pass up / unwrap | `fail e` / `try f()` / `f()!` (panic, error text lost) |
| handle a result | `match f() { ok(v) => .., err(e) => .. }`, `if let err(e) = f()` |
| optional | `some(x)` `none` `x ?? d` `x?.f()` `let v = x else return` `(x ?? 0) + 1` |
| assert | `assert(a == b, "{a}")`; `panic("..")` |
| run-time length list | `var v: List<u8> = [0; n]` with `n: usize` |
| append an ASCII char from a table | `s.push_str(T[i..i + 1])` |
| list has no | `resize`, `index_of` → `[x; n]`, `position` |
| table of handlers | stateless, one module: `fn` values; across modules: `interface H { fn run(..) ! E }` + `add<H>`; kinds: `enum`; stateful: `dyn I` |
| `fn(..) ! E` in a `pub` signature | not allowed (`Result isn't pub`) |
| constant data | `embed("f.bin")` into `[u8; size]`; never a statement per element |
| scratch memory | `Arena`, `a.list<T>()`, `a.reset()` |
| plugin-safe code | no `unsafe`, `extern`, clock, thread; copy ranges with `xs.extend(ys[a..b])` |
| custom attribute | `@attribute pub fn x(decl: StructDecl) -> Generated ! String` |
| read a file | relative to the *current folder*; `embed` is relative to the *module* |
| big-endian | `u32_be(data, at)`, `put_u32_be(mut out, v)`, `set_u32_be(mut out, at, v)` |
| log | `std.log` writes to stderr |
| no | shadowing, unused names, implicit conversions, `+` on text, `assert_eq`, `while true`, stored closures |
