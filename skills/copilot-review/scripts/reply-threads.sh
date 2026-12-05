#!/usr/bin/env bash
# Post replies to PR inline review threads, each marked with its disposition.
#
# Usage:
#   ./reply-threads.sh OWNER/REPO PR < replies.jsonl
#
# Input (one JSON object per line; blank lines are skipped):
#   {"id": <head_id>, "disposition": <slug>, "body": <str>}
#     disposition  lowercase words joined by single hyphens, other than
#                  `actionable` and `valid`
#     body         one non-blank line, without `<!--`
#
# Each reply is built as
#
#   `<slug>` — <body>
#
#   <!-- disposition: <slug> -->
#
# and passed to `gh-post reply-inline`, which keeps the marker as the last
# line, where list-pr-threads.sh reads the slug back. A line whose disposition
# or body breaks these terms exits 2 before anything is sent.
#
# The two excluded slugs are a fixed rule about markers, not a check of the
# finding-triage vocabulary: `actionable` is retired, and `valid` never marks a
# reply, since a valid finding's slug is its response. The slug comes from an
# agent's triage that nothing else checks, so a reply carrying either would
# otherwise be posted. list-pr-threads.sh still reads `actionable` from markers
# posted earlier.

set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "usage: reply-threads.sh OWNER/REPO PR < replies.jsonl" >&2
  exit 2
fi

replies=$(mktemp)
trap 'rm -f "$replies"' EXIT

n=0
while IFS= read -r line || [[ -n "$line" ]]; do
  n=$((n + 1))
  [[ -z "${line//[[:space:]]/}" ]] && continue
  slug=$(jq -nr 'first(inputs | objects | .disposition | strings | select(. == "actionable" or . == "valid"))' <<<"$line" 2>/dev/null || true)
  if [[ -n "$slug" ]]; then
    echo "error: line $n: \`$slug\` is not a reply marker slug: \`actionable\` is retired, and a valid finding's slug is its response" >&2
    exit 2
  fi
  if ! jq -ce '
      select(
        (.disposition | type == "string" and test("\\A[a-z]+(-[a-z]+)*\\z"))
        and (.body | type == "string" and test("\\S") and (test("[\r\n]") | not) and (contains("<!--") | not))
      )
      | {id, body: "`\(.disposition)` — \(.body)\n\n<!-- disposition: \(.disposition) -->"}
    ' <<<"$line" >>"$replies" 2>/dev/null; then
    echo "error: line $n: expected a disposition slug and a one-line body without <!--" >&2
    exit 2
  fi
done

gh-post reply-inline "$1" "$2" <"$replies"
