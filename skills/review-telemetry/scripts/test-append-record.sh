#!/usr/bin/env bash
# Contract test for append-record.sh, on logs under temporary home directories.
#
# A stub gh answers for every PR of o/r with STUB_STATE and STUB_HEAD, and fails when STUB_STATE is unset.
# The last section runs the real gh against a merged PR of this repository.
#
# Requires jq, chflags, and an authenticated gh with network access.
#
# Run:
#   bash test-append-record.sh

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APPEND="$SCRIPT_DIR/append-record.sh"
REAL_PATH="$PATH"
REAL_HOME="$HOME"

tmpdir="$(mktemp -d)"
trap 'chflags -R nouchg,nouappnd "$tmpdir"; rm -rf "$tmpdir"' EXIT
mkdir "$tmpdir/bin"
export tmpdir

cat >"$tmpdir/bin/gh" <<'STUB'
#!/usr/bin/env bash
filter="${*: -1}"
case "$1 $2" in
"pr view")
  [[ -n "${STUB_STATE:-}" && "$4 $5" == "--repo o/r" ]] || { echo "stub: no such PR" >&2; exit 1; }
  jq -nr --arg s "$STUB_STATE" --arg h "$STUB_HEAD" "{state: \$s, headRefOid: \$h} | $filter"
  ;;
"api --paginate")
  [[ "$3" == "repos/o/r/compare/aaa...bbb" ]] || { echo "stub: no comparison $3" >&2; exit 1; }
  jq -nr "{commits: [{sha: \"b1\", commit: {message: \"first later commit\\n\\nbody\"}}, {sha: \"bbb\", commit: {message: \"second later commit\"}}]} | $filter"
  ;;
*)
  echo "stub: unexpected call: $*" >&2
  exit 97
  ;;
esac
STUB

# With SLOW_CAT set, holds the log open long enough for a signal to arrive during the append.
cat >"$tmpdir/bin/cat" <<'STUB'
#!/usr/bin/env bash
if [[ -n "${SLOW_CAT:-}" ]]; then
  : >"$tmpdir/cat-started"
  sleep 0.5
fi
exec /bin/cat "$@"
STUB

# With WAIT_FOR set, a run that has unlocked the log waits until that many runs have, and fails after 10 s.
cat >"$tmpdir/bin/chflags" <<'STUB'
#!/usr/bin/env bash
/usr/bin/chflags "$@" || exit
if [[ -n "${WAIT_FOR:-}" && "$1" == nouchg* ]]; then
  : >"$tmpdir/unlocked/$PPID"
  # Without a sleep, so that the runs go on to write at nearly the same moment.
  until
    arrived=("$tmpdir/unlocked"/*)
    [[ ${#arrived[@]} -ge $WAIT_FOR ]]
  do
    [[ $SECONDS -lt 10 ]] || { echo "stub: the other runs did not come" >&2; exit 1; }
  done
fi
STUB
chmod +x "$tmpdir/bin/"*
export PATH="$tmpdir/bin:$PATH"

fail=0
homes=0
log=""
code=0
D="$tmpdir/draft.json"

expect() {
  local name="$1" got="$2" want="$3"
  if [[ "$got" == "$want" ]]; then
    echo "ok   $name"
  else
    echo "FAIL $name: got [$got], want [$want]"
    fail=1
  fi
}

# new_home [<log-content>]: start from a fresh home, holding a locked log when content is given.
new_home() {
  homes=$((homes + 1))
  export HOME="$tmpdir/home.$homes"
  log="$HOME/.claude/review-telemetry/runs.jsonl"
  mkdir -p "$HOME"
  if [[ $# -gt 0 ]]; then
    mkdir -p "$(dirname "$log")"
    printf '%s' "$1" >"$log"
    chflags uchg "$log"
  fi
}

# write_draft <head_sha> <repo> <pr>: write $D, with head_sha and pr given as JSON.
write_draft() {
  printf '{"head_sha":%s,"record":{"repo":"%s","pr":%s}}\n' "$1" "$2" "$3" >"$D"
}

flags() { stat -f %Sf "$log"; }

# prs: the PR numbers of the log's records, in order, each followed by a space.
prs() { jq -c .pr "$log" | tr '\n' ' '; }

# run <args...>: run append-record.sh; sets $code and fills $tmpdir/stdout and $tmpdir/stderr.
run() {
  "$APPEND" "$@" >"$tmpdir/stdout" 2>"$tmpdir/stderr"
  code=$?
}

# expect_refused <name> <message> <args...>: the run exits nonzero, says <message>, and leaves a locked log as it was.
expect_refused() {
  local name="$1" message="$2"
  shift 2
  cat "$log" >"$tmpdir/before"
  run "$@"
  if [[ $code -ne 0 && "$(<"$tmpdir/stderr")" == *"$message"* && "$(flags)" == uchg ]] && cmp -s "$log" "$tmpdir/before"; then
    echo "ok   $name"
  else
    echo "FAIL $name: exit $code, flags [$(flags)], stderr [$(<"$tmpdir/stderr")]"
    fail=1
  fi
}

old='{"repo":"o/r","pr":1}'$'\n'

echo "== appended"

for state in MERGED CLOSED; do
  new_home "$old"
  printf '%s\n' '{"head_sha":"aaa","record":{"schema":4,"recorded_at":"2000-01-01T00:00:00Z","repo":"o/r","pr":7,"gaps":["a \"quote\", a \\ and a\nnewline","","日本語"],"x":null}}' >"$D"
  before="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  STUB_STATE=$state STUB_HEAD=aaa run "$D"
  after="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  expect "$state: exit 0" "$code" 0
  expect "$state: one line is added" "$(wc -l <"$log" | tr -d ' ')" 2
  expect "$state: the earlier line stays" "$(head -n 1 "$log")" '{"repo":"o/r","pr":1}'
  expect "$state: the record is the draft's, without head_sha" \
    "$(tail -n 1 "$log" | jq -cS 'del(.recorded_at)')" \
    "$(jq -cnS '{schema: 4, repo: "o/r", pr: 7, gaps: ["a \"quote\", a \\ and a\nnewline", "", "日本語"], x: null}')"
  at="$(tail -n 1 "$log" | jq -r .recorded_at)"
  expect "$state: recorded_at is the time of the append" \
    "$([[ ! "$at" < "$before" && ! "$at" > "$after" ]] && echo yes || echo "$at")" yes
  expect "$state: the line is printed" "$(<"$tmpdir/stdout")" "$(tail -n 1 "$log")"
  expect "$state: the log is locked" "$(flags)" uchg
done

if (echo '{}' >>"$log") 2>/dev/null; then got=written; else got=refused; fi
expect "a direct >> on the log is refused" "$got" refused

new_home
write_draft '"aaa"' o/r 7
STUB_STATE=MERGED STUB_HEAD=aaa run "$D"
expect "no log yet: exit 0" "$code" 0
expect "no log yet: the log holds the record" "$(jq -c .pr "$log")" 7
expect "no log yet: the log is locked" "$(flags)" uchg

new_home "$old"
chflags nouchg "$log"
chflags uappnd "$log"
STUB_STATE=MERGED STUB_HEAD=aaa run "$D"
expect "log under uappnd: exit 0" "$code" 0
expect "log under uappnd: its lines stay" "$(prs)" "1 7 "
expect "log under uappnd: only uchg is left" "$(flags)" uchg

new_home "$old"
chflags nouchg "$log"
mv "$log" "$HOME/target.jsonl"
chflags uappnd "$HOME/target.jsonl"
ln -s "$HOME/target.jsonl" "$log"
STUB_STATE=MERGED STUB_HEAD=aaa run "$D"
expect "log behind a symlink: exit 0" "$code" 0
expect "log behind a symlink: the target holds both records" "$(prs)" "1 7 "
expect "log behind a symlink: the target is locked" "$(stat -f %Sf "$HOME/target.jsonl")" uchg

new_home
mkdir "$tmpdir/no-chflags"
for tool in bash jq cat date dirname mkdir mktemp rm tail; do
  ln -s "$(command -v "$tool")" "$tmpdir/no-chflags/$tool"
done
ln -s "$tmpdir/bin/gh" "$tmpdir/no-chflags/gh"
PATH="$tmpdir/no-chflags" STUB_STATE=MERGED STUB_HEAD=aaa run "$D"
expect "no chflags: exit 0" "$code" 0
expect "no chflags: the log holds the record" "$(prs)" "7 "

new_home '{"repo":"o/r","pr":8}'$'\n''{"repo":"o/other","pr":7}'$'\n'
STUB_STATE=MERGED STUB_HEAD=aaa run "$D"
expect "records of another PR and of another repository's PR 7: exit 0" "$code" 0

new_home '{"repo":"o/r","pr":7}'$'\n'
STUB_STATE=MERGED STUB_HEAD=aaa run --again "$D"
expect "--again: exit 0" "$code" 0
expect "--again: both records are there" "$(prs)" "7 7 "

new_home '{"repo":"o/r","pr":null}'$'\n'
write_draft null o/r null
run --no-pr "$D"
expect "--no-pr, the repository's second run without a PR: exit 0" "$code" 0
expect "--no-pr: both records are there" "$(prs)" "null null "

echo "== refused"

new_home "$old"

write_draft '"aaa"' o/r 7
STUB_STATE=OPEN STUB_HEAD=aaa expect_refused "open PR" "o/r#7 is OPEN" "$D"
STUB_STATE=OPEN STUB_HEAD=bbb expect_refused "open PR whose head moved" "o/r#7 is OPEN" "$D"
STUB_STATE="" expect_refused "the PR cannot be read" "no such PR" "$D"
expect_refused "--no-pr with a PR" "record.pr is 7" --no-pr "$D"

STUB_STATE=MERGED STUB_HEAD=bbb expect_refused "the head moved" "the head of o/r#7 is bbb, not head_sha aaa" "$D"
expect "the head moved: the later commits are listed" "$(tail -n 2 "$tmpdir/stderr")" \
  $'b1 first later commit\nbbb second later commit'
STUB_STATE=MERGED STUB_HEAD=ccc expect_refused "the head moved and the commits cannot be listed" \
  "the head of o/r#7 is ccc, not head_sha aaa" "$D"

write_draft null o/r null
expect_refused "no PR without --no-pr" "pass --no-pr" "$D"

export STUB_STATE=MERGED STUB_HEAD=aaa
for bad in \
  '{"head_sha":"aaa","record":{"pr":7}}' \
  '{"head_sha":"aaa","record":{"repo":"","pr":7}}' \
  '{"head_sha":"aaa","record":{"repo":"r","pr":7}}' \
  '{"head_sha":"aaa","record":{"repo":"h/o/r","pr":7}}' \
  '{"head_sha":"aaa","record":{"repo":"o /r","pr":7}}' \
  '{"head_sha":"aaa","record":{"repo":"o/r\n","pr":7}}' \
  '{"head_sha":"aaa","record":{"repo":"o/r"}}' \
  '{"head_sha":"aaa","record":{"repo":"o/r","pr":"7"}}' \
  '{"head_sha":"aaa","record":{"repo":"o/r","pr":0}}' \
  '{"head_sha":"aaa","record":{"repo":"o/r","pr":-7}}' \
  '{"head_sha":"aaa","record":{"repo":"o/r","pr":7.5}}' \
  '{"record":{"repo":"o/r","pr":7}}' \
  '{"head_sha":"aaa","record":[]}' \
  '{"head_sha":"aaa","record":{"repo":"o/r","pr":7}} {"head_sha":"aaa","record":{"repo":"o/r","pr":null}}' \
  'not json' \
  ''; do
  printf '%s' "$bad" >"$D"
  expect_refused "draft [$bad]" "is not one JSON object" "$D"
  expect_refused "draft [$bad], with --no-pr" "is not one JSON object" --no-pr "$D"
done
expect_refused "missing draft file" "is not one JSON object" "$tmpdir/absent"

write_draft '"aaa"' o/r 1
expect_refused "the PR already has a record" "already holds a record of o/r#1" "$D"

new_home "$old"'{"repo":"o/r","pr":2'
write_draft '"aaa"' o/r 7
expect_refused "truncated last line" "runs.jsonl does not parse" "$D"
expect_refused "truncated last line, with --again" "runs.jsonl does not parse" --again "$D"
write_draft null o/r null
expect_refused "truncated last line, with --no-pr" "runs.jsonl does not parse" --no-pr "$D"

new_home '{"repo":"o/r","pr":1}'
expect_refused "last line without its newline" "runs.jsonl does not end with a newline" --no-pr "$D"

expect_refused "no draft argument" "usage: append-record.sh"
expect_refused "two draft arguments" "usage: append-record.sh" "$D" "$D"
expect_refused "unknown option" "usage: append-record.sh" --force "$D"

echo "== interrupted"

write_draft '"aaa"' o/r 7
for start in "existing log" "new log"; do
  if [[ "$start" == "existing log" ]]; then new_home "$old"; else new_home; fi
  rm -f "$tmpdir/cat-started"
  SLOW_CAT=1 "$APPEND" "$D" >/dev/null 2>&1 &
  pid=$!
  for ((i = 0; i < 500; i++)); do
    [[ -e "$tmpdir/cat-started" ]] && break
    sleep 0.01
  done
  kill -TERM "$pid"
  wait "$pid" 2>/dev/null
  code=$?
  expect "SIGTERM during the append, $start: the run is stopped" "$code" 143
  expect "SIGTERM during the append, $start: the log is locked" "$(flags)" uchg
  sleep 0.6 # until the stand-in cat has let go of the log
done

echo "== concurrent"

new_home "$old"
long="$(head -c 200000 /dev/zero | tr '\0' x)"
mkdir "$tmpdir/unlocked"
pids=()
for i in 11 12 13 14 15 16 17 18; do
  echo "{\"head_sha\":\"aaa\",\"record\":{\"repo\":\"o/r\",\"pr\":$i,\"p\":\"$long\"}}" >"$tmpdir/draft.$i"
  WAIT_FOR=8 "$APPEND" "$tmpdir/draft.$i" >/dev/null 2>"$tmpdir/stderr.$i" &
  pids+=("$i:$!")
done
appended="1"
unexplained=""
for entry in "${pids[@]}"; do
  if wait "${entry#*:}"; then
    appended+=" ${entry%%:*}"
  elif [[ "$(<"$tmpdir/stderr.${entry%%:*}")" != *"Operation not permitted"* ]]; then
    unexplained+=" ${entry%%:*}"
  fi
done
expect "at least one run appends" "$([[ "$appended" == "1" ]] && echo none || echo some)" some
expect "the log holds the records of the runs that exit 0, each on its own line" \
  "$(jq -R '(fromjson? // {pr: "damaged"}).pr' "$log" | sort -n | tr '\n' ' ')" "$appended "
expect "every other run says the log was locked" "$unexplained" ""
expect "the log is locked" "$(flags)" uchg

echo "== real gh"

export PATH="$REAL_PATH"
GH_TOKEN="$(HOME="$REAL_HOME" gh auth token)"
export GH_TOKEN
first=241ff57de933a4452f45e434f6ce9f4faac7ce1e
last=401131de060a3389a4c8745cdd7560a75beac37b
new_home "$old"
write_draft "\"$first\"" ultimatile/development-skills 386
expect_refused "merged PR, head_sha of an earlier commit" "not head_sha $first" "$D"
expect "merged PR, head_sha of an earlier commit: the later one is listed" "$(tail -n 1 "$tmpdir/stderr")" \
  "$last fix(quality-list): define a usable helper with all its conditions"
write_draft "\"$last\"" ultimatile/development-skills 386
run "$D"
expect "merged PR, head_sha of its head: exit 0" "$code" 0
expect "merged PR, head_sha of its head: the record is in the log" "$(prs)" "1 386 "

[[ $fail -eq 0 ]] && echo "All checks passed."
exit "$fail"
