#!/usr/bin/env bash
# Only on a branch for measuring: has a Calx at $1 keep every function's frame pointer, as CALX_PROFILE=1 does in newer
# ones, so that perf can tell who called what.
set -euo pipefail
bin="$1/toolchain/bin"
for name in clang clang++; do
  [ -e "$bin/$name" ] || continue
  [ -e "$bin/$name.real" ] && continue
  mv "$bin/$name" "$bin/$name.real"
  printf '#!/bin/sh\nexec "%s" "$@" -fno-omit-frame-pointer -mno-omit-leaf-frame-pointer\n' "$bin/$name.real" > "$bin/$name"
  chmod +x "$bin/$name"
done
ls -la "$bin" | head -20
