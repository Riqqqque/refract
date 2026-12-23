#!/usr/bin/env bash
# wait-for-artifact.sh <artifact> <folder> <job>
# Downloads an artifact that another job of this run is still making, so the two jobs can work at the same time. Fails
# when that job, whose name begins with <job>, has failed, and after ten minutes. Needs GH_TOKEN.
set -euo pipefail
name="$1" into="$2" job="$3"
run="repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"

until=$((SECONDS + 600))
while [ "$SECONDS" -lt "$until" ]; do
  # A run that is started again keeps what it made the first time, so the newest counts. An answer that doesn't come is asked for again.
  # So is a file that is in the list and not there yet, which GitHub answers with a 404.
  if id="$(gh api "$run/artifacts?name=$name" --jq '.artifacts | sort_by(.created_at) | last | .id // empty')" && [ -n "$id" ] &&
    gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/$id/zip" > "$RUNNER_TEMP/$name.zip" &&
    mkdir -p "$into" && unzip -qo "$RUNNER_TEMP/$name.zip" -d "$into"; then
    rm "$RUNNER_TEMP/$name.zip"
    echo "$name came after $SECONDS s"
    exit 0
  fi
  said="$(gh api "$run/jobs?per_page=100" --jq ".jobs[] | select(.name | startswith(\"$job\")) | .conclusion // empty" || true)"
  if [ -n "$said" ] && [ "$said" != success ]; then
    echo "::error::$name does not come: the job \"$job\" ended with $said"
    exit 1
  fi
  sleep 3
done
echo "::error::$name did not come in ten minutes"
exit 1
