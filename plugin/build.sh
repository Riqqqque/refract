#!/usr/bin/env bash
# Builds the plugin for this machine and packs it as build/plugin/refract.calcite, ready to copy
# to a Calcite server's plugins/ folder. Packing needs a Calcite binary: $CALCITE, or the one in
# $REF/calcite-server/calcite/.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"
bash "$here/get-sdk.sh"

case "$(uname -s)" in
  Linux*) os=linux; ext=so ;;
  Darwin*) os=macos; ext=dylib ;;
  MINGW* | MSYS* | CYGWIN*) os=windows; ext=dll ;;
  *) echo "build.sh: unknown system $(uname -s)" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) echo "build.sh: unknown CPU $(uname -m)" >&2; exit 1 ;;
esac

calcite="${CALCITE:-}"
if [ -z "$calcite" ] && [ -n "${REF:-}" ]; then
  for c in "$REF/calcite-server/calcite/calcite" "$REF/calcite-server/calcite/calcite.exe"; do
    if [ -x "$c" ]; then calcite="$c"; fi
  done
fi
if [ -z "$calcite" ]; then
  echo "build.sh: set CALCITE to a Calcite binary, or REF to the reference folder, to pack the plugin" >&2
  exit 1
fi

out="${REFRACT_OUT:-$root/build/plugin}"
# A fresh staging directory keeps bundles for previously built platforms out.
mkdir -p "$out"
out="$(cd "$out" && pwd)"
tmp="$(mktemp -d "$out/pack.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
stage="$tmp/refract"
mkdir -p "$stage/native" "$stage/assets"
cp "$here/description.md" "$stage/assets/description.md"
cp "$root/LICENSE" "$root/NOTICE" "$stage/assets/"
cp "$here/plugin.toml" "$stage/plugin.toml"
# calx writes the library beside the entry file, with a header, an import library and debug
# symbols on Windows; only the library goes into the bundle.
# An x64 library is built for x86-64-v2, as Calcite builds the plugins it publishes: its Legacy server runs on processors
# without AVX2, and a library that needs it ends the server as it starts. Calx takes no level on ARM.
level=()
if [ "$arch" = x64 ]; then level=(--cpu x86-64-v2); fi
(cd "$here" && calx build --plugin --allow-unsafe --plugin-interrupt --release ${level[@]+"${level[@]}"} refract_plugin.calx)
lib="$here/refract_plugin.$ext"
if [ ! -f "$lib" ]; then lib="$here/librefract_plugin.$ext"; fi
mv "$lib" "$stage/native/$os-$arch.$ext"
rm -f "$here/refract_plugin.h" "$here/refract_plugin.lib" "$here/refract_plugin.pdb" "$here/refract_plugin.exp"
# Optionally bundle other platforms built from this exact source revision.
# Extra libraries must use Calcite's platform filenames (e.g. linux-x64.so).
for extra in "$@"; do
  name="$(basename "$extra")"
  case "$name" in
    linux-x64.so|linux-arm64.so) ;;
    windows-x64.dll|windows-arm64.dll|macos-x64.dylib|macos-arm64.dylib) ;;
    *) echo "Unknown platform library: $name" >&2; exit 1 ;;
  esac
  if [ -e "$stage/native/$name" ]; then
    echo "Repeated platform library: $name" >&2; exit 1
  fi
  cp "$extra" "$stage/native/$name"
done
(cd "$tmp" && "$calcite" --pack-plugin refract)
mv "$tmp/refract.calcite" "$out/refract.calcite"
echo "packed $out/refract.calcite"
