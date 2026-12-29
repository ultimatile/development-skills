---
name: review-telemetry
description: Keep a normalized per-run record of reviewer-gate performance (findings and their triage, duplicates, cost) in the local telemetry log — drafted when a review pipeline run's PR is opened and appended once that PR is merged or closed, or both when a run without a PR ends.
---

# Review Telemetry

Record how each reviewer gate performed in a pipeline run, as one JSONL line. The accumulated log answers questions like "what does codex add over the code-review gate" and "does the PR gate ever surface non-duplicate findings" from operational data instead of anecdotes.

## Log location

```
~/.claude/review-telemetry/runs.jsonl
```

One line per pipeline run.

## Collect the run's facts

The recording session is the one that writes the draft. Reconstruct from the current conversation's triage records, from `git` / `gh` for repo facts, and from the recording session itself for the model and effort it runs under:

- repo, PR number, pipeline skill name, diff stats (`gh pr view <N> --repo <owner/name> --json additions,deletions,changedFiles`)

- `skills_version` — the development-skills state the gates ran under, attested by the recording session: run `git -C "${CLAUDE_SKILL_DIR}/" rev-parse --show-toplevel` and `git -C "${CLAUDE_SKILL_DIR}/" describe --tags --always --dirty`; the first names the repository the second describes, and once that repository is a development-skills checkout, the second's output is recorded verbatim. Where this file still shows the placeholder `$` followed by `{CLAUDE_SKILL_DIR}`, put there the directory holding this `SKILL.md`, taken from where this file was loaded. Run-level. Ask the user when you cannot vouch that what came back names the state the gates ran under.

- `fixer_model` and `fixer_effort` — the model and reasoning effort the run's triage and fix loops ran under, run-level. The recording session's transcript records them per message; read the pair of columns from it:

  ```bash
  jq -r 'select(.message.model != null and .message.model != "<synthetic>")
         | [.message.model, .effort] | @tsv' \
    "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects/$(pwd | tr './' '--')/$CLAUDE_CODE_SESSION_ID.jsonl" | sort -u
  ```

  The command reads Claude Code's transcript. Under another harness, take the two columns from that harness's own record of the model and the effort that produced the session's responses, wherever in its transcript it keeps them, and settle each field from its column as below; the model column holds the model id as that record writes it, an effort folded into the id included, and the effort column holds only what the harness records as effort on its own.

  Each field is settled from its own column, independently of the other. A column holding one value throughout gives the field that value; a column holding two or more, or any empty cell, gives `null` with `gaps` naming what the column held. An effort column is empty for a session the harness recorded without one, which is why the columns are read apart: the same run can settle its model and not its effort. Claude Code's transcript writes the model id without the harness's context-variant marker, so the bare id is what lands here. Ask the user when the transcript is not readable.

  The read covers one session, so it settles these fields only for a run whose loops all ran in it. A run resumed in a later session — the loops that answered an earlier gate ran before this transcript begins — has loops it never saw, and a single-valued column says nothing about them: there the fields are `null` with `gaps` naming which loops fell outside. A gate that ran elsewhere does not put the loops outside, since the triage and fixes answering it still run here. Judge that from the run's own history, which the recording session has.

- per gate: iterations run, config that varied (e.g. `/code-review` effort), the reviewer model per the normalization rules below, and every finding its triage gave a validity, or under the earlier single slot a disposition, with its slug, as `finding-triage`'s **The finding's slug** defines it. `iterations` and per-gate false-positive count are the cost proxies. Do not record wall-clock — gate elapsed time is reconstructed after the run, so a duration nobody clocked at execution time is unrecoverable, and it conflates compute with external-service poll-wait (Copilot arrives async) and human approval-wait, which say nothing about the gate's own cost.

- per finding, three distinct gate relations:

  - `duplicate_of_gate` — strictly an **instance re-report**: the same defect (same location, same fix) a gate already surfaced earlier in the run. `null` means the defect itself is new — the instance-level penetration signal.
  - `topic_opened_by` — the gate that **first surfaced this topic** in the run (the gate's own slug when it opened the topic). A new instance of an earlier gate's topic is `duplicate_of_gate: null` + `topic_opened_by: <earlier gate>` — value added, but no topic novelty.
  - `injected_at_gate` — the in-run gate whose **fix loop introduced** this defect (its slug), or `null` for the default: the defect was present in the original diff. Most findings are `null`. A non-null value marks a **fix-induced regression**.

**Do not fabricate.** A value neither the session nor the user can vouch for, and any value the conversation does not evidence (an iteration count lost to compaction, a config value you cannot reconstruct) is `null`, and the gap is named in the `gaps` array. Where the field's own normalization rule names a value other than `null` for that case, that value is written instead and this paragraph's `gaps` entry is not owed — the named value already says what the hole would have said. That waiver reaches only the entry this paragraph asks for; a `gaps` entry another rule asks for is still owed. A wrong number is worse than a hole — the log exists to be aggregated.

## Record shape

```json
{
  "schema": 4,
  "recorded_at": "<ISO8601 UTC>",
  "repo": "owner/name",
  "pr": 123,
  "pipeline": "review-pipeline",
  "skills_version": "2026.8.4-4-g7c1d9ab-dirty",
  "fixer_model": "claude-opus-5",
  "fixer_effort": "high",
  "diff": {"files": 6, "additions": 964, "deletions": 0},
  "gates": [
    {
      "gate": "done-check",
      "reviewer_model": "claude-opus-5",
      "iterations": 1,
      "findings": []
    },
    {
      "gate": "code-review",
      "config": {"effort": "medium"},
      "reviewer_model": null,
      "iterations": 1,
      "findings": [
        {
          "topic": "stale-docstring",
          "summary": "one-line description of the finding",
          "disposition": "fix-in-place",
          "duplicate_of_gate": null,
          "topic_opened_by": "code-review",
          "injected_at_gate": null
        }
      ]
    },
    {
      "gate": "codex-review",
      "reviewer_model": "gpt-5-codex",
      "iterations": 1,
      "findings": []
    }
  ],
  "gaps": ["code-review iteration 1 was run by the user, who did not state the reviewing model"]
}
```

Schema 1 records lack `topic_opened_by`; gate every query reading that field with `select(.schema >= 2)`. Schema ≤2 records lack `injected_at_gate`; gate every query reading that field with `select(.schema >= 3)`. Schema ≤3 records lack `skills_version`, `fixer_model`, `fixer_effort`, and `gates[].reviewer_model`; gate every query reading any of them with `select(.schema >= 4)`.

Normalization rules:

- `gates[].gate` slugs: `done-check`, `code-review`, `codex-review`, `copilot-pr`. One entry per gate, however many times it ran.
- Records predating the CodeRabbit lane's retirement carry values from it: the gate slug `coderabbit-pr`, and the `pipeline` values `review-pipeline-coderabbit` and `coderabbit-review`. They are history — read them, never write them. `coderabbit-pr`'s counts end at the retirement; a reader who takes that ending for a gate that went quiet misreads it.
- `review-pipeline` no longer invokes `copilot-review`. A record of a run through the current `review-pipeline`, whatever its `pipeline` value, lacks `copilot-pr` unless the run invoked `copilot-review` on its own, while a record of an earlier run through it carries the gate or, where the gate was skipped, names it in `gaps`; the skipped-gate rule below is what tells the two absences apart. A reader who takes either absence for a gate that went quiet misreads it.
- `findings[].disposition` is the slug the finding's triage recorded, verbatim, read as `finding-triage`'s **Reading a finding's response** reads a record of the run's history. A finding triaged under `finding-triage`'s two fields is recorded with the finding's slug as that file defines it. A finding triaged under the earlier single slot keeps that value, `actionable` included, whenever it is recorded, and is read per `finding-triage`'s **The finding's slug**. A `valid` finding whose triage recorded no response, which `finding-triage` counts as not yet triaged, is still recorded, with `null`, per **Do not fabricate**.
- `findings[].topic` is a short kebab-case slug at **class level**, reused across gates and runs for grouping; per-variant detail goes in the one-sentence `summary`. Splitting one class into per-variant slugs breaks every topic aggregation.
- `duplicate_of_gate` and `topic_opened_by` are written per their definitions in **Collect the run's facts**. Never encode class recurrence in `duplicate_of_gate` — that conflation is exactly what the two fields exist to prevent.
- `injected_at_gate` is written per its definition in **Collect the run's facts**. `plan-actual-drift` is the reserved class-level `topic` for a finding where the implementation diverged from the research plan. **Do not derive an escape-distance — how many gates had the defect in front of them and missed it — from this record.**
- A gate that ran and found nothing gets `"findings": []` — that zero is data. A gate that was skipped is omitted from the array and named in `gaps`. A gate the invoked pipeline does not have, and that did not run, is omitted with no `gaps` entry.
- `fixer_model` and `fixer_effort` are written per their definitions in **Collect the run's facts**. Neither is `config.effort`, a gate's own review-depth argument that stays in `config` — same word, different quantity.
- Each iteration's reviewing model comes from the first of these that yields one: the reviewer's own output names it; the invocation pinned one, recorded as written — an alias stays an alias and is its own token, never folded into `fixer_model`; the session ran it, including through a subagent inheriting its model, which makes it `fixer_model`, and none when that is itself `null`; or a person who ran it states it. An iteration matching none has no known model.
- `gates[].reviewer_model` is always written, and its value space is bounded: one model token, `"unobservable"`, or `null` — never a set encoded into a string. It takes the first branch that applies. **`"unobservable"`** — some iteration ran under a reviewer that exposes its model to nobody, `copilot-pr` being the case that reaches it. **`null`** — otherwise the gate is not attributable to one model, because some iteration's model is not known or the iterations did not all run under the same one. **A model token** — otherwise every iteration ran under that one model. Whatever the branch, `gaps` names every iteration whose model was knowable and went uncaptured.

## Draft

When the run's PR is opened, write its draft to a new file in `~/.claude/review-telemetry/drafts/`:

```json
{
  "head_sha": "<the PR's head commit>",
  "record": { "schema": 4, "repo": "owner/name", "pr": 123 }
}
```

- `record` is the whole record, in the **Record shape**, without `recorded_at`, which the append sets.
- `repo` and `pr` come from the PR's URL.
- `head_sha` is the head the record covers: `gh pr view <pr> --repo <owner/name> --json headRefOid --jq .headRefOid`.

A run with a PR and no draft of its own in that directory gets one when this skill is invoked. A run without a PR gets one when the run ends, with `null` for `pr` and `head_sha`.

## Append

Append once the PR is merged or closed, or right after the draft for a run without a PR:

1. Find the run's draft in `~/.claude/review-telemetry/drafts/` by its `repo` and `pr`, asking the user which one it is when several match and you did not write it. Bring its record up to date with what the run did after the draft was written, and fill in a field whose value only the merge settles.

2. Run the script:

   ```bash
   "${CLAUDE_SKILL_DIR}/scripts/append-record.sh" [--no-pr] [--again] <draft-file>
   ```

   - `--no-pr`: only for a run without a PR.
   - `--again`: only when the user agrees to a second record of the PR — duplicate runs skew per-gate aggregates.

   When it fails because the PR's head moved, and lists the commits since, bring the record up to date with them, `diff` included. Only then set `head_sha` to the new head, and run it again. Report any other failure to the user.

3. Show the user the line the script prints, for a final visual check, and delete the draft.

Where `chflags` exists, the script leaves the log under the `uchg` file flag, under which a write fails with `Operation not permitted`. The log's owner can clear the flag, so it stops a mistaken write, not a deliberate one. If the path is a symlink, the flag is on the target. To correct a record, unlock the log, change it, and re-lock:

```bash
chflags nouchg,nouappnd <log>
# change
chflags uchg <log>
```

## Reading the log

Aggregation one-liners for later analysis sessions. One derivation is prohibited; see the `injected_at_gate` normalization rule.

```bash
# The local edits `finding-triage` names, plus the earlier single-slot `actionable`, which
# reads as a local edit of unrecorded kind. The queries that need it take it with --argjson,
# so a query run without this line prints jq's --argjson error instead of a short count.
local_edits='["actionable","fix-in-place","generalize","delete","deduplicate"]'

# Instance-level penetration: new local-edit defects each gate added
jq -r --argjson le "$local_edits" '.gates[] | .gate as $g | (.findings // [])[] | select((.disposition | IN($le[])) and .duplicate_of_gate == null) | $g' \
  ~/.claude/review-telemetry/runs.jsonl | sort | uniq -c

# Topic novelty: new defect classes each gate opened
jq -r 'select(.schema >= 2) | .gates[] | .gate as $g | (.findings // [])[] | select(.topic_opened_by == $g) | [$g, .topic] | @tsv' \
  ~/.claude/review-telemetry/runs.jsonl | sort -u | cut -f1 | uniq -c

# Unswept-class pressure: instances of a class an earlier gate opened but did not exhaust
# (high counts indicate the opening gate or the fix loop under-generalizes)
jq -r 'select(.schema >= 2) | .gates[] | .gate as $g | (.findings // [])[] | select(.topic_opened_by != $g and .duplicate_of_gate == null) | "\($g) <- \(.topic_opened_by) [\(.topic)]"' \
  ~/.claude/review-telemetry/runs.jsonl | sort | uniq -c

# False-positive count per gate (the triage-cost signal)
jq -r '.gates[] | .gate as $g | (.findings // [])[] | select(.disposition == "false-positive") | $g' \
  ~/.claude/review-telemetry/runs.jsonl | sort | uniq -c

# Runs where a PR-side gate surfaced anything novel
# `-pr$` spans both PR-side gates, the retired `coderabbit-pr` included; swap it for
# `.gate == "copilot-pr"` when the question is about that gate alone
jq -c 'select(any(.gates[] | select(.gate | test("-pr$")) | (.findings // [])[]; .duplicate_of_gate == null))' \
  ~/.claude/review-telemetry/runs.jsonl

# Local-edit fix-induced regressions per injecting gate (the regeneration signal)
jq -r --argjson le "$local_edits" 'select(.schema >= 3) | .gates[] | (.findings // [])[]
  | select((.disposition | IN($le[])) and .injected_at_gate != null and .duplicate_of_gate == null)
  | .injected_at_gate' \
  ~/.claude/review-telemetry/runs.jsonl | sort | uniq -c | sort -rn

# Local-edit fix-loop-sourced plan drift, by injecting and surfacing gate; a recurring pair is the signal
# to add a plan-conformance recheck after the fix loops
jq -r --argjson le "$local_edits" 'select(.schema >= 3) | .gates[] | .gate as $g | (.findings // [])[]
  | select((.disposition | IN($le[])) and .topic == "plan-actual-drift"
           and .injected_at_gate != null and .duplicate_of_gate == null)
  | [.injected_at_gate, $g] | @tsv' \
  ~/.claude/review-telemetry/runs.jsonl | sort | uniq -c
```

Interpret only across many runs — single-run records are anecdotes by definition.
