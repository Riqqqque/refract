#!/usr/bin/env bash
# Builds one of the test plugins in this folder for this machine and packs it as
# build/plugin/<id>.calcite: build.sh <folder>. $CALCITE is the Calcite binary that packs it.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
name="${1:?usage: build.sh <folder>}"
bash "$root/plugin/get-sdk.sh"
case "$(uname -s)" in
  Linux*) ext=so; to=linux-x64.so ;;
  MINGW* | MSYS* | CYGWIN*) ext=dll; to=windows-x64.dll ;;
  *) echo "build.sh: unknown system $(uname -s)" >&2; exit 1 ;;
esac
id="$(sed -n 's/^id = "\(.*\)"/\1/p' "$here/$name/plugin.toml")"
mkdir -p "$root/build/plugin"
tmp="$(mktemp -d "$root/build/plugin/pack.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/$id/native"
cp "$here/$name/plugin.toml" "$tmp/$id/"
(cd "$here/$name" && calx build --plugin --plugin-interrupt --release "$name.calx")
lib="$here/$name/$name.$ext"
if [ ! -f "$lib" ]; then lib="$here/$name/lib$name.$ext"; fi
mv "$lib" "$tmp/$id/native/$to"
rm -f "$here/$name/$name".{h,lib,pdb,exp}
(cd "$tmp" && "${CALCITE:?set CALCITE to a Calcite binary}" --pack-plugin "$id")
mv "$tmp/$id.calcite" "$root/build/plugin/$id.calcite"
echo "packed $root/build/plugin/$id.calcite"
