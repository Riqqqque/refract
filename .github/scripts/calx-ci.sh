#!/usr/bin/env bash
# The Calx checks CI runs, from the repository's root: calx-ci.sh check | fmt | test [part/parts]
#
# Every tracked .calx file under engine/, tools/ and plugin/ is covered, so a new package is
# picked up without a change here. plugin/ builds on Calcite's plugin SDK, which is not committed:
# plugin/get-sdk.sh fetches it first, at the Calcite commit it pins. Each mode goes on after a failure and lists everything that failed,
# so one run shows all the damage, and exits 1 if there was any.
#
# `check` also builds the engine as Calcite builds a plugin: `--safe-only`, no `unsafe` and no
# `extern` anywhere (Calcite forces `allow_unsafe_modules = ["calcite.abi"]` on a source plugin,
# docs/dev/CALCITE_LIMITS.md), and the plugin's entry the same way, with only the SDK's
# `calcite.abi` blessed by its calx.toml. Add an entry file to `safe_only` when another package
# must stay loadable as a plugin.
#
# `check` and `test` take several files at a time: as many as there are processors on GitHub, two elsewhere, or
# what JOBS says. Builds may share Calx's cache, and no test here touches a file, a port or the clock.
#
# `test` starts a file once more only when none of its tests had started because their program was gone from that cache,
# and says so. The second time counts. A test that has started is never run again.
#
# With ONLY set, each mode takes just the files it names, with a space between them, and `all` means every file. `ci` sets it
# to what a pull request reaches (ci-plan.mjs). A name that isn't one of ours is an error, and so is no name at all.
#
# `test 2/3` runs the second of three parts, so that several machines can share the tests. All parts together hold
# every file once, and ci-plan.test.mjs fails when `ci` leaves one out.
set -uo pipefail

cd "$(git rev-parse --show-toplevel)"
export NO_COLOR=1

mode="${1:?usage: calx-ci.sh check|fmt|test [part/parts]}"
if ! [[ "${2:-1/1}" =~ ^([1-9][0-9]*)/([1-9][0-9]*)$ ]] || [ "${BASH_REMATCH[1]}" -gt "${BASH_REMATCH[2]}" ]; then
  echo "::error::A part is a number of a number, such as 1/3, and not $2."
  exit 2
fi
part="${BASH_REMATCH[1]}"
parts="${BASH_REMATCH[2]}"
if [ "$parts" -gt 1 ] && [ "$mode" != test ]; then
  echo "::error::Only the tests are run in parts."
  exit 2
fi
if [ -n "${CI:-}" ]; then jobs="${JOBS:-$(nproc)}"; else jobs="${JOBS:-2}"; fi
mapfile -t files < <(git ls-files engine tools plugin | grep '\.calx$')
if [ "${#files[@]}" -eq 0 ]; then
  echo "::error::No .calx files found under engine, tools or plugin."
  exit 1
fi
if [ "${ONLY-all}" != all ]; then
  read -ra named <<< "$ONLY"
  unknown="$(printf '%s\n' "${named[@]}" | grep -v -x -F -f <(printf '%s\n' "${files[@]}"))"
  if [ "${#named[@]}" -eq 0 ] || [ -n "$unknown" ]; then
    echo "::error::ONLY has to name .calx files under engine, tools or plugin, and it has: ${unknown:-nothing}"
    exit 2
  fi
  files=("${named[@]}")
fi
if ! bash plugin/get-sdk.sh; then
  echo "::error::Could not get Calcite's plugin SDK for plugin/ (plugin/get-sdk.sh)."
  exit 1
fi

calx --version
failed=()

summary() {
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    printf '%s\n' "$1" >> "$GITHUB_STEP_SUMMARY"
  fi
}

# The names it is given, one on a line, that belong to this part. A name decides that by itself, so a new test
# leaves the others where they are, and with them what Calx's cache has of each part.
of_part() {
  LC_ALL=C awk -v part="$part" -v parts="$parts" '
    BEGIN { for (i = 1; i < 256; i++) code[sprintf("%c", i)] = i }
    { sum = 0; for (i = 1; i <= length($0); i++) sum = (sum * 31 + code[substr($0, i, 1)]) % 65521 }
    sum % parts == part - 1'
}

said="$(mktemp -d)"
trap 'rm -rf "$said"' EXIT
calls=()
# Adds a call of calx to those `run_calls` makes. They are numbered from 0 in the order they were added.
call() { calls+=("$(printf '%q ' "$@")"); }
# Whether file $1, what `calx test --verbose` said, says that none of the tests could start and their program is gone
# from Calx's cache, where another `calx test` may clear it out. A test that has started doesn't count, whatever became
# of it. On Windows Calx says "it couldn't start" of one that crashed as well, but then its program is still there.
lost_its_program() {
  local program tests
  tests="$(grep -c "^FAIL  .*: it couldn't start" "$1")"
  [ "$tests" -gt 0 ] && tr -d '\r' < "$1" | grep -q "^0 passed, $tests failed" || return 1
  program="$(tr -d '\r' < "$1" | sed -n 's/^running //p' | tail -n 1)"
  [ -n "$program" ] && [ ! -e "$program" ]
}
# Makes the calls nobody has taken yet, one after another. What calx said is in $said/<n>, how it ended in $said/<n>.status.
work() {
  local i
  # With noclobber only one worker can make the file that says a call is taken.
  set -o noclobber
  for i in "${!calls[@]}"; do
    { : > "$said/$i.taken"; } 2> /dev/null || continue
    eval "calx ${calls[$i]}" > "$said/$i" 2>&1
    echo "$?" > "$said/$i.status"
    if [ "$mode" = test ] && lost_its_program "$said/$i"; then
      mv "$said/$i" "$said/$i.first"
      rm "$said/$i.status"
      eval "calx ${calls[$i]}" > "$said/$i" 2>&1
      echo "$?" > "$said/$i.status"
    fi
  done
}
run_calls() {
  local n
  for ((n = 0; n < jobs; n++)); do work & done
  wait
}
# Puts in `status` how call number $1 ended. One that left no word, whatever became of it, has failed.
ended() { { read -r status < "$said/$1.status"; } 2> /dev/null || status=1; }

finish() {
  # $1 is the line to print and to put on the job's summary page.
  echo "$1"
  summary "- ${RUNNER_OS:-local}: $1"
  if [ "${#failed[@]}" -gt 0 ]; then
    for f in "${failed[@]}"; do
      echo "::error file=$f::calx $mode failed for $f"
    done
    exit 1
  fi
}

case "$mode" in
  check)
    safe_only=()
    for f in engine/refract.calx plugin/refract_plugin.calx; do
      if [[ " ${files[*]} " == *" $f "* ]]; then safe_only+=("$f"); fi
    done
    names=()
    for f in "${files[@]}"; do
      call check "$f"
      names+=("$f")
    done
    for f in "${safe_only[@]}"; do
      call check --safe-only "$f"
      names+=("$f (--safe-only)")
    done
    run_calls
    for i in "${!names[@]}"; do
      ended "$i"
      if [ "$status" -ne 0 ]; then
        echo "::group::calx check ${names[$i]} failed"
        cat "$said/$i"
        echo "::endgroup::"
        failed+=("${names[$i]}")
      fi
    done
    finish "calx check: ${#files[@]} files and ${#safe_only[@]} safe-only entries, ${#failed[@]} failed"
    ;;

  fmt)
    if ! calx fmt --check "${files[@]}"; then
      echo "::error::Some Calx files are not formatted. Run 'calx fmt' on them."
      failed+=("(see the list above)")
    fi
    finish "calx fmt --check: ${#files[@]} files, ${#failed[@]} problems"
    ;;

  test)
    # These take 10 to 70 seconds each on GitHub, so they go first, dealt out to the parts, and the short ones fill the
    # gaps. The slowest goes to the second part, which has the fewest of the others when there are three.
    slow=(engine/dig_speed.calx engine/steps/stand_in_test.calx engine/steps/looks_test.calx
      engine/steps/player_action_test.calx engine/steps/dig_speed_test.calx)
    # `calx test` exits 1 for a file with no @test function, so those are left out. Only an attribute at the start of
    # a line counts, not the word in a comment.
    mapfile -t with_tests < <(grep -l -E '^[[:space:]]*@test([[:space:]]|$)' "${files[@]}")
    skipped=$((${#files[@]} - ${#with_tests[@]}))
    if [ "${ONLY-all}" != all ] && [ "$skipped" -gt 0 ]; then
      echo "::error::ONLY names $skipped files that have no tests."
      exit 2
    fi
    passed=0
    failed_tests=0
    again=0
    tests=()
    quick=()
    for f in "${with_tests[@]}"; do
      if [[ " ${slow[*]} " != *" $f "* ]]; then quick+=("$f"); fi
    done
    for i in "${!slow[@]}"; do
      f="${slow[$i]}"
      if [ $((i % parts)) -eq $((part - 1)) ] && [[ " ${with_tests[*]} " == *" $f "* ]]; then tests+=("$f"); fi
    done
    if ! mine="$(printf '%s\n' "${quick[@]}" | of_part)"; then
      echo "::error::Could not tell which tests belong to part $part of $parts."
      exit 1
    fi
    if [ -n "$mine" ]; then mapfile -t -O "${#tests[@]}" tests <<< "$mine"; fi
    # `--verbose` names the program it starts.
    for f in "${tests[@]}"; do call test --verbose "$f"; done
    tested="${#tests[@]}"
    if [ "$tested" -eq 0 ] && [ "${ONLY-all}" != all ]; then
      finish "calx test: none of the ${#files[@]} files belongs to part $part of $parts"
      exit 0
    fi
    if [ "$tested" -eq 0 ]; then
      echo "::error::No file with @test found, so nothing was tested."
      exit 1
    fi
    run_calls
    for i in "${!tests[@]}"; do
      f="${tests[$i]}"
      out="$(cat "$said/$i" 2> /dev/null)"
      ended "$i"
      if [ -e "$said/$i.first" ]; then
        again=$((again + 1))
        echo "::warning file=$f::None of the tests in $f had started, as their program was gone from Calx's cache. So they were started once more."
      fi
      line="$(printf '%s\n' "$out" | grep -E '[0-9]+ passed, [0-9]+ failed' | tail -n 1)"
      if [[ "$line" =~ ([0-9]+)\ passed,\ ([0-9]+)\ failed ]]; then
        passed=$((passed + BASH_REMATCH[1]))
        failed_tests=$((failed_tests + BASH_REMATCH[2]))
      fi
      if [ "$status" -ne 0 ]; then
        echo "::group::calx test $f failed"
        echo "$out"
        echo "::endgroup::"
        failed+=("$f")
      else
        echo "ok  $f: ${line:-no tally printed}"
        if [ -z "$line" ]; then
          echo "::error file=$f::calx test passed but printed no tally"
          failed+=("$f")
        fi
      fi
    done
    finish "calx test: $passed tests passed, $failed_tests failed, in $tested files (part $part of $parts, $skipped files have no tests, $again started twice)"
    ;;

  *)
    echo "unknown mode $mode"
    exit 2
    ;;
esac
