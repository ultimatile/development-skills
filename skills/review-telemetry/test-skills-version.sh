#!/usr/bin/env bash
# Contract: the `skills_version` command in this skill's "Collect the run's
# facts" section describes the repository holding the loaded skill when the
# skill-directory placeholder is filled with that directory, even through a
# symlink, and fails when the placeholder is filled with nothing. The second
# case is why the command writes the directory with a trailing `/`:
# `git -C ""` stays in the current directory and describes whatever
# repository that is, while `git -C "/"` fails.
#
# Usage: ./test-skills-version.sh   (exit 0 when both hold, nonzero otherwise)

set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
skill="$here/SKILL.md"
placeholder='${CLAUDE_SKILL_DIR}'

# The command as the skill writes it, inside its inline code span.
cmd=$(rg -o --no-filename 'git -C "\$\{CLAUDE_SKILL_DIR\}/?" describe[^`]*' "$skill" || true)
if [[ -z "$cmd" ]]; then
  echo "FAIL no skills_version command in $skill"
  exit 1
fi

fill() { printf '%s' "${cmd//"$placeholder"/$1}"; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
ln -s "$here" "$tmp/review-telemetry"

fail=0
want=$(git -C "$here" describe --tags --always --dirty)

if got=$(cd "$tmp" && eval "$(fill "$tmp/review-telemetry")" 2>&1) && [[ "$got" == "$want" ]]; then
  echo "ok   filled through a symlink, it describes this checkout ($got)"
else
  echo "FAIL filled through a symlink: got '$got', want '$want'"
  fail=1
fi

# Run from inside this checkout, where `git -C ""` would succeed.
if got=$(cd "$here" && eval "$(fill "")" 2>&1); then
  echo "FAIL filled with nothing, it succeeded: '$got'"
  fail=1
else
  echo "ok   filled with nothing, it fails"
fi

[[ "$fail" -eq 0 ]] && echo "All checks passed."
exit "$fail"
