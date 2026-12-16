#!/usr/bin/env bash
# Contract: each of the two `skills_version` commands in this skill's
# "Collect the run's facts" section (`rev-parse --show-toplevel` and
# `describe`) is written exactly as the loop below lists it, and answers for
# the repository holding the loaded skill when the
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

# The "## Collect the run's facts" section only, where the skill runs them.
section=$(awk '/^## / { on = ($0 == "## Collect the run'"'"'s facts") } on' "$skill")

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
ln -s "$here" "$tmp/review-telemetry"

fail=0
# Each command the skill must run, as the skill must write it.
for sub in 'rev-parse --show-toplevel' 'describe --tags --always --dirty'; do
  # The whole inline code span that holds the command, as the skill writes it.
  # It is run with the placeholder set as a shell variable, so the path reaches
  # git as data whatever characters it holds.
  verb=${sub%% *}
  span=$(rg -o "\`[^\`]*git -C \"\\\$\\{CLAUDE_SKILL_DIR\\}/?\" $verb[^\`]*\`" <<<"$section" || true)
  cmd=${span#\`}
  cmd=${cmd%\`}
  if [[ -z "$cmd" ]]; then
    echo "FAIL no \`git -C ... $verb\` command in that section of $skill"
    fail=1
    continue
  fi
  if [[ "$cmd" != "git -C \"$placeholder/\" $sub" ]]; then
    echo "FAIL the skill's $verb command reads '$cmd', not 'git -C \"$placeholder/\" $sub'"
    fail=1
    continue
  fi
  want=$(git -C "$here" $sub)

  if got=$(cd "$tmp" && CLAUDE_SKILL_DIR="$tmp/review-telemetry" && eval "$cmd" 2>&1) && [[ "$got" == "$want" ]]; then
    echo "ok   $sub, filled through a symlink: $got"
  else
    echo "FAIL $sub, filled through a symlink: got '$got', want '$want'"
    fail=1
  fi

  # Run from inside this checkout, where `git -C ""` would succeed.
  if got=$(cd "$here" && CLAUDE_SKILL_DIR="" && eval "$cmd" 2>&1); then
    echo "FAIL $sub, filled with nothing, succeeded: '$got'"
    fail=1
  else
    echo "ok   $sub, filled with nothing, fails"
  fi
done

[[ "$fail" -eq 0 ]] && echo "All checks passed."
exit "$fail"
