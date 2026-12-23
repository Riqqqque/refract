#!/usr/bin/env bash
# Gets a Calcite server for Linux or Windows x64: the public release $RELEASE, or else $COMMIT built from source.
#
#   get-calcite.sh key         prints the name it has in the cache
#   get-calcite.sh get <dir>   puts the server and what lies beside it in <dir>
#
# A release is checked against its SHA256SUMS, and its sum is part of the key: a release that was made again under the
# same name is fetched again.
set -euo pipefail

# The Calx a commit is built with. Calcite moves to a newer one more often than Refract does, so it has its own: change it
# when the commit in plugin/get-sdk.sh doesn't build with this one. Releases bring theirs along.
calx=v0.1.0-nightly.202612220620

mode="${1:?usage: get-calcite.sh key | get <dir>}"
here="$(cd "$(dirname "$0")" && pwd)"
release="${RELEASE:-}"
commit="${COMMIT:-}"

case "$(uname -s)" in
  Linux*) os=linux; asset=calcite-linux-x64.tar.gz ;;
  MINGW* | MSYS* | CYGWIN*) os=windows; asset=calcite-windows-x64.zip ;;
  *) echo "get-calcite.sh: no Calcite is used on $(uname -s) here" >&2; exit 1 ;;
esac

# GitHub's downloads stand nearly still now and then: 50 MB have taken five minutes. A new try is mostly fast, so give up
# on one that stays under 1 MB/s for ten seconds, and only let the last one take its time.
# It writes in $work by a plain name, which needs no translation between Git Bash's paths and Windows'.
fetch() {
  local patience=(--speed-limit 1000000 --speed-time 10)
  for attempt in 1 2 3 4 5; do
    if [ "$attempt" = 5 ]; then patience=(); fi
    if (cd "$work" && curl --fail --location --silent --show-error --connect-timeout 10 "${patience[@]}" \
      "https://github.com/ellipog/calcite/releases/download/$release/$1" -o "$1"); then return 0; fi
    sleep "$attempt"
  done
  echo "::error::Could not download $1 from Calcite's release $release." >&2
  return 1
}

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

sum=""
if [ -n "$release" ]; then
  fetch SHA256SUMS
  sum="$(tr -d '\r' < "$work/SHA256SUMS" | awk -v name="$asset" '$2 == name || $2 == "*" name { print $1 }')"
  [[ "$sum" =~ ^[0-9a-f]{64}$ ]] || { echo "::error::Calcite's release $release has no sum for $asset." >&2; exit 1; }
elif [ -z "$commit" ]; then
  echo "get-calcite.sh: set RELEASE or COMMIT" >&2
  exit 1
fi

case "$mode" in
  key)
    if [ -n "$release" ]; then echo "calcite-$os-x64-$release-${sum:0:16}"
    else echo "calcite-$os-x64-$commit-$calx-idle-steps"; fi
    ;;
  get)
    mkdir -p "${2:?usage: get-calcite.sh get <dir>}"
    dir="$(cd "$2" && pwd)"
    if [ -z "$release" ]; then
      git init -q "$work/src"
      git -C "$work/src" fetch -q --depth 1 https://github.com/ellipog/calcite.git "$commit"
      git -C "$work/src" checkout -q FETCH_HEAD
      # Beside the runner's own Calx, which finds its library in the home folder. So this one gets a home of its own.
      CALX_RELEASE="$calx" CALX_DEST="$work/home/.calx" bash "$here/install-calx.sh"
      # Only on this branch, which is for measuring: the allocator of ellipog/calx#220.
      for file in calx_alloc.c calx_thread.c; do
        curl --fail --silent --show-error --retry 5 "https://raw.githubusercontent.com/TrygveDev/calx/idle-steps-on-0622/runtime/$file" -o "$work/home/.calx/runtime/$file"
      done
      grep -c "sweep_step" "$work/home/.calx/runtime/calx_alloc.c"
      (cd "$work/src" && HOME="$work/home" CALX_CACHE="$work/cache" "$work/home/.calx/bin/calx" build --release src/calcite.calx -o "$dir/calcite$([ "$os" = linux ] || echo .exe)")
      exit 0
    fi
    fetch "$asset"
    (cd "$work" && echo "$sum  $asset" | sha256sum -c - > /dev/null)
    # Git Bash on GitHub's Windows has no unzip, and its tar can't read a zip. Windows' own can.
    if [ "$os" = windows ]; then (cd "$work" && /c/Windows/System32/tar.exe -xf "$asset"); else (cd "$work" && tar xzf "$asset"); fi
    cp -R "$work/calcite/." "$dir/"
    ;;
  *) echo "get-calcite.sh: unknown mode $mode" >&2; exit 2 ;;
esac
