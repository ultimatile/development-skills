#!/usr/bin/env bash
# Contract: the `local_edits` list in this skill's "Reading the log" block holds
# exactly the local edits finding-triage lists under "The local edits", plus the
# earlier single-slot `actionable`. A jq literal cannot point at that list, so
# this test is what keeps the two in step.
#
# Usage: ./test-local-edits.sh   (exit 0 when they match, 1 otherwise)

set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
triage="$here/../finding-triage/SKILL.md"
telemetry="$here/SKILL.md"

# The slugs of the bullets under the "**The local edits**:" heading, up to the
# first blank line after the first bullet.
listed=$(awk '
  /^\*\*The local edits\*\*:$/ { on = 1; next }
  on && /^- \*\*/ { seen = 1; line = $0; sub(/^- \*\*/, "", line); sub(/\*\*.*/, "", line); print line; next }
  on && seen && /^$/ { exit }
' "$triage" | sort)

copy=$(awk -F"'" '/^local_edits=/ { print $2; exit }' "$telemetry" | jq -r '.[]' | sort)

fail=0
if [[ -z "$listed" ]]; then
  echo "FAIL no local edits found under '**The local edits**:' in $triage"
  fail=1
fi
if [[ -z "$copy" ]]; then
  echo "FAIL no local_edits='[...]' line found in $telemetry"
  fail=1
fi

expected=$(printf '%s\nactionable\n' "$listed" | sort)
if [[ "$fail" -eq 0 && "$copy" != "$expected" ]]; then
  echo "FAIL local_edits does not match finding-triage's local edits plus actionable"
  diff <(printf '%s\n' "$expected") <(printf '%s\n' "$copy") || true
  fail=1
fi

if [[ "$fail" -eq 0 ]]; then
  echo "ok   local_edits matches finding-triage's local edits plus actionable"
  echo "All checks passed."
fi
exit "$fail"
