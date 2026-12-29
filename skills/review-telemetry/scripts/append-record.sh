#!/usr/bin/env bash
# Append a review run's record to the telemetry log, unless the run's PR is still open.
#
#   append-record.sh [--no-pr] [--again] <draft-file>
#
# The draft is {"head_sha": <the PR head the record covers>, "record": {"repo": "owner/name", "pr": <number>, ...}}.
#
#   --no-pr  the run has no PR: record.pr is null, and head_sha is not read.
#   --again  append even though the log already holds a record of the PR.
#
# Exits 0 after printing the appended line, and nonzero otherwise.

set -euo pipefail

usage() {
  echo "usage: append-record.sh [--no-pr] [--again] <draft-file>" >&2
  exit 2
}

refuse() {
  echo "append-record.sh: not appended: $1" >&2
  exit 1
}

no_pr=""
again=""
while [[ "${1:-}" == --* ]]; do
  case "$1" in
  --no-pr) no_pr=1 ;;
  --again) again=1 ;;
  *) usage ;;
  esac
  shift
done
[[ $# -eq 1 ]] || usage
draft="$1"

jq -es 'length == 1 and (.[0] | (.record | type == "object"
    and (.repo | type == "string" and test("\\A[^/\\s]+/[^/\\s]+\\z"))
    and has("pr") and (.pr | . == null or (type == "number" and . > 0 and . == floor)))
  and (.record.pr == null or (.head_sha | type == "string")))' "$draft" >/dev/null ||
  refuse "$draft is not one JSON object with a record.repo of the form owner/name, a record.pr that is a PR number or null, and, with a PR number, a head_sha"

repo="$(jq -r .record.repo "$draft")"
pr="$(jq .record.pr "$draft")"

if [[ "$pr" == null ]]; then
  [[ -n "$no_pr" ]] || refuse "record.pr is null; for a run that has no PR, pass --no-pr"
else
  [[ -z "$no_pr" ]] || refuse "--no-pr was passed, but record.pr is $pr"
  covered="$(jq -r .head_sha "$draft")"
  view="$(gh pr view "$pr" --repo "$repo" --json state,headRefOid --jq '"\(.state) \(.headRefOid)"')"
  read -r state head <<<"$view"
  [[ "$state" == MERGED || "$state" == CLOSED ]] || refuse "$repo#$pr is $state, not merged or closed"
  if [[ "$head" != "$covered" ]]; then
    echo "append-record.sh: not appended: the head of $repo#$pr is $head, not head_sha $covered; commits since:" >&2
    gh api --paginate "repos/$repo/compare/$covered...$head" \
      --jq '.commits[] | "\(.sha) \(.commit.message | split("\n")[0])"' >&2
    exit 1
  fi
fi

log="$HOME/.claude/review-telemetry/runs.jsonl"
if [[ -e "$log" ]]; then
  recorded="$(jq -s --arg repo "$repo" --argjson pr "$pr" \
    'map(select(.repo == $repo and .pr == $pr)) | length' "$log")" || refuse "$log does not parse"
  [[ -z "$(tail -c 1 "$log")" ]] || refuse "$log does not end with a newline"
  [[ "$pr" == null || "$recorded" == 0 || -n "$again" ]] ||
    refuse "$log already holds a record of $repo#$pr; to append another, pass --again"
fi

line="$(mktemp)"
trap 'rm -f "$line"' EXIT
jq -c --arg now "$(date -u +%Y-%m-%dT%H:%M:%SZ)" '.record + {recorded_at: $now}' "$draft" >"$line"

# Without chflags, as on Linux, the log stays unlocked.
set_flags() {
  ! command -v chflags >/dev/null || chflags "$1" "$log"
}

mkdir -p "$(dirname "$log")"
trap 'set_flags uchg; rm -f "$line"' EXIT
[[ -e "$log" ]] || : >>"$log"
set_flags nouchg,nouappnd
# One write per record: bash's printf splits a long line, and concurrent appends would interleave.
cat "$line" >>"$log"
set_flags uchg

cat "$line"
