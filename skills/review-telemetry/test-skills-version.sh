#!/usr/bin/env bash
# Contract: each of the two `skills_version` commands in this skill's
# "Collect the run's facts" section (`rev-parse --show-toplevel` and
# `describe`) answers for the repository holding the loaded skill when the
# skill-directory placeholder is filled with that directory, even through a
# symlink, and fails when the placeholder is filled with nothing. The second
# case is why the commands write the directory with a trailing `/`:
# `git -C ""` stays in the current directory and answers for whatever
# repository that is, while `git -C "/"` fails.
#
# Usage: ./test-skills-version.sh   (exit 0 when all hold, nonzero otherwise)

set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
skill="$here/SKILL.md"
placeholder='${CLAUDE_SKILL_DIR}'

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
ln -s "$here" "$tmp/review-telemetry"

fail=0
for sub in rev-parse describe; do
  # The command as the skill writes it, inside its inline code span.
  cmd=$(rg -o --no-filename "git -C \"\\\$\\{CLAUDE_SKILL_DIR\\}/?\" $sub[^\`]*" "$skill" || true)
  if [[ -z "$cmd" ]]; then
    echo "FAIL no \`git -C ... $sub\` command in $skill"
    fail=1
    continue
  fi
  want=$(eval "${cmd//"$placeholder"/$here}")

  if got=$(cd "$tmp" && eval "${cmd//"$placeholder"/$tmp/review-telemetry}" 2>&1) && [[ "$got" == "$want" ]]; then
    echo "ok   $sub, filled through a symlink: $got"
  else
    echo "FAIL $sub, filled through a symlink: got '$got', want '$want'"
    fail=1
  fi

  # Run from inside this checkout, where `git -C ""` would succeed.
  if got=$(cd "$here" && eval "${cmd//"$placeholder"/}" 2>&1); then
    echo "FAIL $sub, filled with nothing, succeeded: '$got'"
    fail=1
  else
    echo "ok   $sub, filled with nothing, fails"
  fi
done

[[ "$fail" -eq 0 ]] && echo "All checks passed."
exit "$fail"
