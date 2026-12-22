#!/usr/bin/env bash
# Clears Calx's cache before main keeps it, so that it doesn't grow with each push: what this run used stays, and of the
# rest what was used last, as long as there are no more than 256 MB of programs and 256 MB of objects.
set -euo pipefail
calx clean --keep-mb 256
du -sm "${CALX_CACHE:?}" | awk '{ print "keeping " $1 " MB" }'
