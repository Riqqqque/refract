#!/usr/bin/env bash
# Prints the name something built has in the cache, made from what is in its sources and not from the commit: the same
# sources give the same name on every branch (docs/dev/CI.md, "Caches").
#
#   built-key.sh plugin <calcite's name in the cache> [<root of the sources>]   refract.calcite, packed by that Calcite
#   built-key.sh xlate <its options> [<root of the sources>]                    tools/xlate, built with those options
#
# CALX_RELEASE is the compiler, and the system is part of the name. The sources have to be a checkout with nothing changed in it since: what is not committed
# is not in the name.
set -euo pipefail

what="${1:?usage: built-key.sh plugin <calcite> [<root>] | xlate <options> [<root>]}"
case "$what" in
  # The pack has the licence in it, and the page of plugin/description.md. plugin/get-sdk.sh names the SDK.
  plugin) with="${2:?built-key.sh plugin needs the name of the Calcite that packs it}" from=(engine plugin LICENSE NOTICE) ;;
  xlate) with="${2:?built-key.sh xlate needs the options it is built with}" from=(engine tools/xlate) ;;
  *) echo "built-key.sh: nothing is kept of $what" >&2; exit 1 ;;
esac
: "${CALX_RELEASE:?built-key.sh needs CALX_RELEASE}"
root="${3:-.}"

# Each file's mode, sum and path. A path that isn't there would be left out in silence.
sources="$(git -C "$root" ls-tree -r --full-tree HEAD "${from[@]}")"
for path in "${from[@]}"; do
  grep -qE "$(printf '\t')$path(/|\$)" <<< "$sources" || { echo "built-key.sh: no $path at $root" >&2; exit 1; }
done
if ! git -C "$root" diff --quiet HEAD -- "${from[@]}"; then echo "built-key.sh: $root has changes that aren't committed" >&2; exit 1; fi
sum="$(printf '%s\n' "$with" "$CALX_RELEASE" "$sources" | sha256sum | cut -c1-32)"
echo "built-$what-${ImageOS:-$(uname -s)}-$sum"
