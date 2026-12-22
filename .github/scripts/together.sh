#!/usr/bin/env bash
# Runs the commands on its standard input, one a line, all at the same time or as many as the number it is given. Then
# prints what each said, one after the other, and fails if any of them did.
set -uo pipefail

mapfile -t commands < <(tr -d '\r' | grep -v '^[[:space:]]*$')
[ "${#commands[@]}" -gt 0 ] || { echo "::error::together.sh got no commands"; exit 1; }
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT

at_once="${1:-${#commands[@]}}"
pids=()
for i in "${!commands[@]}"; do
  while [ "$(jobs -rp | wc -l)" -ge "$at_once" ]; do sleep 0.1; done
  (
    began=$SECONDS
    bash -eo pipefail -c "${commands[$i]}" > "$out/$i" 2>&1 < /dev/null
    status=$?
    echo "$((SECONDS - began))" > "$out/$i.seconds"
    exit "$status"
  ) &
  pids+=("$!")
done

failed=0
for i in "${!commands[@]}"; do
  if wait "${pids[$i]}"; then said=ok; else said=FAILED failed=1; fi
  echo "::group::$said after $(cat "$out/$i.seconds" 2>/dev/null) s: ${commands[$i]}"
  cat "$out/$i"
  echo "::endgroup::"
  if [ "$said" = FAILED ]; then echo "::error::failed: ${commands[$i]}"; fi
done
exit "$failed"
