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

# The slugs of the bullets under the "**The local edits**:" heading, as a JSON
# array. Blank lines and indented continuation lines inside the list are
# skipped; the first other line after a bullet ends the list.
listed=$(awk '
  /^\*\*The local edits\*\*:$/ { on = 1; next }
  !on { next }
  /^- \*\*/ { seen = 1; line = $0; sub(/^- \*\*/, "", line); sub(/\*\*.*/, "", line); print line; next }
  /^$/ || /^[[:space:]]/ { next }
  seen { exit }
' "$triage" | jq -R . | jq -sc .)

# The `local_edits` literal inside the "## Reading the log" section only.
copy=$(awk -F"'" '
  /^## / { in_section = ($0 == "## Reading the log") }
  in_section && /^local_edits=/ { print $2; exit }
' "$telemetry")

fail=0
if [[ "$listed" == "[]" ]]; then
  echo "FAIL no local edits found under '**The local edits**:' in $triage"
  fail=1
fi
if [[ -z "$copy" ]] || ! jq -e 'type == "array" and all(.[]; type == "string")' <<<"$copy" >/dev/null 2>&1; then
  echo "FAIL no local_edits='[<strings>]' line found in the Reading the log section of $telemetry"
  fail=1
fi

if [[ "$fail" -eq 0 ]] && ! jq -en --argjson c "$copy" --argjson l "$listed" '($c | sort) == (($l + ["actionable"]) | sort)' >/dev/null; then
  echo "FAIL local_edits does not match finding-triage's local edits plus actionable"
  echo "  finding-triage + actionable: $(jq -cn --argjson l "$listed" '$l + ["actionable"] | sort')"
  echo "  local_edits:                 $(jq -cn --argjson c "$copy" '$c | sort')"
  fail=1
fi

if [[ "$fail" -eq 0 ]]; then
  echo "ok   local_edits matches finding-triage's local edits plus actionable"
  echo "All checks passed."
fi
exit "$fail"
