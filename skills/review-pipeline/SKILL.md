---
name: review-pipeline
description: Full review pipeline from local changes through PR, postmortem elevation, and umbrella drift join. Pauses at the user-controlled merge gate between Phase 4a and 4b.
---

# Review Pipeline

Where this file still shows the placeholder `$` followed by `{CLAUDE_SKILL_DIR}`, put there the directory holding this `SKILL.md`, taken from where this file was loaded.

Orchestrate the full flow from local changes through review, PR creation, user merge, postmortem elevation, and umbrella drift join. This skill ties together several sub-skills — invoke each by name.

The pipeline crosses a **user-controlled merge gate** (Phase 4a → 4b): the user, not Claude, merges the PR. Phases before the gate run on the PR branch; phases after run on `main` and tracking issues. Claude pauses at the `## ← user merges PR ←` section.

## Pipeline entry

This pipeline takes two inputs, stated before the first phase the run executes. A run entering at Phase 4a or 4b takes neither.

- **Root** — the branch this change merges into, as a bare branch name, supplied by the caller on `diff-root`'s terms. Every gate here is a coverage invocation in that skill's sense, so all of them take this one value: every `/done-check` invocation (Phase 0 and the fix-loop substep), Phase 0.5's `/code-review-gate`, Phase 1's `/codex-review`, and — when the run reads fix commits rather than working from review findings alone — Phase 3's `/bug-to-contract` and `/finding-to-audit`. Phase 2 opens the PR against that same branch. This pipeline resolves no root: with none supplied, ask.

- **Branch guard** — run the default-branch check in Rules.

## Phase 0: Done-check loop

1. Run `/stage-commit-push`.
2. Run `/done-check` against the current diff (committed + staged + unstaged + untracked), passing the root stated at pipeline entry.
3. Triage what it returned — both the `⚠` rows of the audit table and the cross-cutting concerns reported under it.
4. If done-check's step 5 gate is not yet satisfied over everything it returned:
   - Take each concern as done-check's step 5 directs
   - Run `/done-check` again (fresh, full audit — do not bias the next pass with the previous concerns list)
   - Re-triage
   - Run `/stage-commit-push`
5. Repeat until done-check's step 5 gate is satisfied over both domains — its rows and its cross-cutting concerns.

What binds this phase is that the audit closing it saw the diff that proceeds — step 4 secures that by re-running the audit after every fix.

## Phase 0.5: Claude code-review gate

1. Run `/stage-commit-push`.
2. Run `/code-review-gate` against the current diff, passing the root stated at pipeline entry, the absolute path of the working tree step 1 ran in as the review tree, and an effort chosen on the gate's terms.
3. Triage the output — record each finding's validity and response under the `finding-triage` SSOT.
4. Apply the **fix-loop substeps** (see Rules), re-running `/code-review-gate` with the inputs step 2 passed.

Step 4 gives this gate the same property Phase 0 has: the review closing it saw the diff that proceeds.

When that diff received a valid gate review (i.e. the gate was not waived), attribute each **Phase 1** reviewer finding to one of two provenances, and note it in the triage presentation. A finding already present in the diff this gate reviewed is by construction a penetration of it. A finding introduced by a Phase 1 fix is not: that fix loop runs the audit, commits, and re-runs its reviewer, never this gate, so the defect did not exist when this gate ran.

## Phase 1: Codex review loop

1. Ensure the diff Phase 0.5 reviewed is committed. Run `/stage-commit-push`.
2. Run `/codex-review` to review the branch diff, passing the root stated at pipeline entry
3. Triage the output — record each finding's validity and response under the `finding-triage` SSOT
4. Apply the **fix-loop substeps** (see Rules).

## Phase 2: Open the PR

1. Run `/file-pullreq` in standalone mode, passing the root stated at pipeline entry as the base branch.

## Phase 3: Postmortem elevation (pre-merge)

After Phase 2 opens the PR, before the user merges, fold review findings into durable artifacts:

1. **`/bug-to-contract`** — for each finding from Phase 1 whose response is a local edit (not just fix commits), ask whether an implicit contract was violated and whether it is now tested.

2. **`/stage-commit-push`**.

3. **`/codex-contract-test-review`** — for each contract test added in step 1, run a narrow Codex pass: does the test express the claimed contract, and would it fail on the original buggy implementation?

   When it hands back, continue. When it escalates to the user, the pipeline waits there and continues as the user directs.

4. **`/finding-to-audit`** — for findings whose detection would have been **diff-inspectable** (import direction, `pub` widening, missing standard trait impl, debug artifacts, hardcoded values, FFI output dropped, etc.), promote to a pre-commit audit rule in the host `finding-to-audit` selects — a rule-set SSOT such as `quality-list` or `authoritative-text-rules`, or a domain-specific audit skill. By default this files an issue against the host skill's repository proposing the rule, reviewed there on its own timeline — so the elevation neither blocks this project's merge gate nor lands as an unreviewed edit to a shared audit surface.

5. **`/stage-commit-push`**.

A finding can map to either `bug-to-contract`, `finding-to-audit`, both, or neither. Use both when both apply.

**`/gate-miss-to-issue`** (process-postmortem) — when a defect surfaced only at Phase 1 review or by user pushback that an earlier gate should have caught, file the gate gap against `development-skills` (independent of the project merge gate, like `/finding-to-audit`). Skip when every defect was caught at its earliest gate.

## Phase 4a: PR description delta (pre-merge)

Skip when the work is not tied to an umbrella tracking issue. Trigger only when the merged-bound PR or its `Closes #N` references a sub-issue with a `Parent: #<umbrella>` line.

1. **Find the parent reference.** Read the sub-issue's body and comments with `"${CLAUDE_SKILL_DIR}/../read-issue/scripts/read-issue.sh" <leaf#>`; when the read exits nonzero, stop and report its message. Look for a `Parent:` line in the body.

   No `Parent:` line → skip Phase 4a and 4b entirely.

2. **Derive the plan-vs-actual delta.** Compare the sub-issue's Scope / Out of scope / Acceptance, as filed, against the merged-bound PR's actual diff and behavior, citing for each difference a later plan, or a post changing a plan, among the comments step 1 read, where one made it. Cover:

   - Scope additions (work that landed but was not in the original Scope) — was it justified, or scope creep?
   - Scope subtractions (Scope items that were deferred or dropped) — were they punted to a follow-up issue?
   - Out-of-scope churn (deferrals that became in-scope, or new deferrals discovered during implementation)
   - Acceptance criteria that were tightened, loosened, or reworded during review

   A "no delta" outcome (everything matched) is a valid answer — record it explicitly.

3. **Edit the PR description.** Append a `## Plan-vs-actual delta` section to the existing body — full delta with evidence and links to the relevant review iterations.

   Apply `gh-body-conventions` to the appended section.

   Discharge the appended section's evidence claims per `gh-body-conventions` § Evidence claims before running the check below.

   Before invoking `gh-post pr edit`, run `/gh-body-audit` against the **final body** (existing PR body concatenated with the appended delta section). Paragraph boundaries and reference patterns can cross the section seam, so auditing only the appended section would miss them. Pass artifact kind `pr`. Any ⚠ blocks `gh-post pr edit` on `gh-body-audit` step 4's terms.

   Write the final body to a temp file and invoke `gh-post pr edit <N> --repo <owner>/<repo> --body-file /tmp/<descriptive-name>.md`.

## ← user merges PR ←

Stop here. The user merges the PR via the GitHub UI or `gh pr merge`. Do not attempt the merge from Claude unless the user explicitly asks.

After the user confirms the merge has landed, continue to Phase 4b.

## Phase 4b: Umbrella drift join (post-merge)

Runs only after the user has merged.

1. **Sub-issue closing comment.** Post a compressed delta (≈ 5–10 lines) plus the merged PR link via `gh-post issue comment <leaf#> --repo <owner>/<repo> --body-file /tmp/<descriptive-name>.md`, then close the sub-issue with `gh issue close <leaf#>`.

2. **Umbrella body update.** Two independent axes:

   - **Progress reflection (default action).** If the umbrella tracks sub-items by status annotation (`- [x] foo` checkbox, `_[Promoted to #N.]_` / `_[Done in #M.]_` inline tag, `Phases | Status` table column, etc.), update the item the leaf was promoted from. The skill that filed the leaf already wrote the "promoted" annotation; the merge step closes the loop by switching it to "done". Skip only if the umbrella truly has no per-item status convention.
   - **Design-assumption change.** Edit additionally when the delta changes a parent-level design assumption — a new deferral that affects another phase, a scope shift that invalidates the Phases table, a decision that contradicts the umbrella's "Decisions captured" section.

   A clean implementation with no parent-level implications still gets the progress-reflection edit; the design-assumption axis can be skipped.

3. **Do not edit the sub-issue body.**

## Rules

- **Fix-loop substeps**: while any finding of the latest triage is not closed, as `finding-triage` defines closed, or a user's direction under **Oscillation detection** calls for an edit the run has not made, run these in order; each run through them is a pass, and a pass resumed after a halt is the same pass:

  1. **Oscillation check.** Take each finding of the latest triage whose response is a local edit through **Oscillation detection** before fixing; where that rule escalates on any of them, halt once each has been taken through it, and follow the escalation order below — do NOT fix or done-check.
  2. Take each finding that is not closed as its triage directs, taking one whose response becomes a local edit here through **Oscillation detection** before its edit. Then make each edit that a user's direction under **Oscillation detection** calls for and the run has not made. Wherever that rule escalates during this substep, halt there, presenting the edits this pass has made, and follow the escalation order below. If every finding of the latest triage is now closed and this pass has made no edit, the loop ends here; this takes precedence over the rules below against skipping done-check and codex review.
  3. Run `/done-check` in delta mode, against the previous audit's rows and concerns, with the root stated at pipeline entry.
  4. Run `/stage-commit-push`.
  5. Re-run the review (fresh, full review — no bias from previous iteration).
  6. Preserve the findings of the triage this pass answered whose response is still a local edit, and their topic classifications, for the next pass's oscillation check.
  7. Re-triage.

- **One gate at a time.** Here a run is one pass of a gate, which ends when it returns its findings or stops without them. Do not start a `/done-check`, `/code-review-gate` or `/codex-review` run while another such run is in progress, or while a finding of an earlier such run has not been taken as its triage directs, as `finding-triage` defines that. This holds also where the gate will run again on the final diff. A gate whose launch is refused because another review is still running has not run: start it once that review has ended and this rule allows, whatever its own skill says of a launch that fails.

- **Never skip done-check, including in fix loops.** Every fix commit is itself a diff that can introduce new drift — especially `completion-hygiene` and `paired-artifact-drift`.

- **A halted done-check stops the pipeline.** This binds every `/done-check` invocation here. A halted run emits no table. The step that invoked it does not complete: do not fix, do not commit, do not re-review. It has surfaced something to the user; that is where the pipeline waits.

- **Prerequisite change.** When a valid finding's fix is a change that must land on the root as a PR of its own before this change, ask the user whether to land it first, before the finding's response is acted on, including when a `/done-check` run takes it at its step 5. Where the user agrees, the finding takes the `finding-triage` response that direction meets. Once each such finding of the triage has been asked about, and the user has agreed for at least one, the run:

  1. files each prerequisite the user agreed to land first with `/file-issue`, or names an open issue that already carries it;
  2. posts a hand-off comment on the work's issue, filing that issue with `/file-issue` first where the work has none, and posting the comment as `research` Steps 6–7 post a plan on an existing single-scope issue; it names each prerequisite's issue, the edits this change still owes, and the root, says the current branch is superseded, and gives the restart below;
  3. ends the pipeline there, closing the PR where Phase 2 has opened one; this takes precedence over every rule here that would carry the run on.

  Once each prerequisite's PR merges or closes, the work restarts on a new branch the user cuts from the root, as `/reimre <N> root:<root>` where this run was under `reimre`, `<N>` being the work's issue.

- **Done-check delta mode.** `done-check` defines the mode, what a delta report carries, and what its step 5 gate binds. Satisfy that gate before the subsequent `/stage-commit-push` rather than only the ⚠ the delta printed. Pay special attention to:

  - `paired-artifact-drift`: every comment / docstring / PR-body sentence touched by or referring to the fixed code must still be accurate. Accuracy is not the whole test: a fix that answers a reviewer by *qualifying* a documented behavior — admitting a case the doc did not — strands every unqualified statement of that behavior elsewhere, which an accuracy check over the fix's own text never looks at. Run the item's **Qualification completeness** sweep on those fixes. Fix loops generate this class, which the first-pass audit cannot pre-empt: the caveat does not exist yet for the earlier text to contradict.
  - `completion-hygiene`: pre-commit hooks catch lint / fmt / line count, but the fix may have added stray `dbg!` / `println!` / scratch test code.
  - `behavior-coverage`: a fix that edits a docstring / module doc stating a behavioral guarantee can silently widen it to sibling symbols, creating a per-symbol coverage obligation the previous audit never saw. Run the delta pass as a fresh `done-check` (subagent) invocation rather than informal doc-truth reasoning — confirming the broadened claim is *true* does not confirm each newly-covered symbol is *tested*.
  - The PR description: if a fix invalidates a claim in the description (e.g., "previously-missed mutant is now caught" became "now excluded"), update the description in the same iteration, re-discharge it per `gh-body-conventions` § Evidence claims, and re-run `/gh-body-audit` against the result before posting it.

- **Never skip codex review.** Even for small fixes, run the full loop.

- **Never inject previous review comments into the next review prompt.**

- **Every commit goes through `/stage-commit-push`.** Do not manually run git add/commit/push during the pipeline.

- **Pre-commit branch gate.** Before each `/stage-commit-push`, and at pipeline entry on the terms Pipeline entry states, verify the current branch is not the repo's default branch:

  ```
  default=$(git symbolic-ref --short refs/remotes/origin/HEAD | sed 's@^origin/@@')
  test -n "$default" || { echo "remote HEAD unset — run: git remote set-head origin -a"; exit 1; }
  test "$(git symbolic-ref --short HEAD)" != "$default"
  ```

  The first two lines are `diff-root`'s default-branch read, spelled out because this check runs it; that skill states why each is load-bearing. Halt and surface to the user if the branches are equal, or if the default branch does not resolve.

- **Triage is mandatory.** Never present raw review output to the user. Record every finding's validity and response under the `finding-triage` SSOT, and lead with the findings whose response is a local edit.

- **Select the response before fixing.** A finding triaged with a local edit that fits `invariant-premise-check` or `opens-a-question` re-triages to that value before **Oscillation detection** takes it. A finding that **Oscillation detection** gives an edit, a validity or a response takes it; any other finding whose response is a local edit takes the edit that response names, read as `finding-triage`'s **Reading a finding's response** states. For a premise check, if unsure, ask codex a single targeted question via `"${CLAUDE_SKILL_DIR}/../run-codex/scripts/run-codex.sh" prompt <prompt-file>` with a 600000 ms Bash timeout, `<prompt-file>` being a new file you write with the Write tool, inside a directory `mktemp -d` prints, holding the fix proposal and one specific question about the premise. When its status line reads `completed`, read its answer from the file the `result:` line names; otherwise, report what the script printed to the user and wait for their direction. The commit is owned by whichever `/stage-commit-push` step the current phase runs.

- **Oscillation detection.** A conceptual topic is not the same literal comment but the same underlying question — e.g., "is this input valid?", "does this property hold?", "should this parameter accept both values?". A topic concerns one artifact, the content in question wherever an edit moves, rewrites or removes it; the same question about other content is another topic. A user's direction under this rule is the user's direction on a topic in answer to an escalation under this rule, or a reply of the user's that overrides a settlement. A topic is settled in this run only by a derivation below or by a user's direction under this rule, and a later settlement of a topic replaces its earlier one, after which neither the replaced settlement nor a direction that made it calls for an edit. An edit a settlement calls for is made once, whichever finding or substep makes it; where an edit made since the settlement has changed the content its topic concerns, stop fixing and escalate to the user instead of making it, presenting the settlement and that edit. The record of a settlement is the messages that state it: the run's message stating a derivation, or the user's direction together with the record of the escalation or settlement it answers. The triage that a user's direction to keep the text as it stands gives a finding taken through this rule is validity `false-positive` where the direction holds the finding wrong, and otherwise the `finding-triage` response the direction meets, as a direction on every finding of the topic, citing the direction; a follow-up the direction already keeps serves it.

  When a finding whose response is a local edit, taken through this rule, concerns a settled topic, compare it with the settlement's record, unless the settlement is a derivation made in this pass from that finding. If an edit made since the settlement has taken the settled option out of the text, or the finding names a state or an option the settlement did not weigh, or a fact that changes how an option it weighed fares in a state it weighed, stop fixing and escalate to the user, presenting the settlement and that edit or what the finding adds. Otherwise the settlement stands, and the finding takes it, citing it: where the settlement is the user's direction to keep the text as it stands, the finding takes the triage that direction gives it; otherwise it takes the settled option as its edit where the text does not yet hold that option, and is `false-positive` where it does.

  When a finding whose response is a local edit, taken through this rule, concerns a topic not settled, and the findings substep 6 preserved from the previous pass of this phase's fix loop include one on that topic, derive the contract of the artifact the topic concerns. The options include the text as it stands and the edit that the response of each finding on the topic in the latest triage names, where that response is a local edit, and the run may add options of its own that are local edits as `finding-triage` defines them. A finding whose response leaves the local edits, or whose validity leaves `valid`, takes its new triage and counts in neither here. The states include those named by the topic's findings in the latest triage whose response is a local edit and in that preserved set and those the artifact's own text distinguishes, and the run may add states of its own. Evaluate each option for truth, usefulness and harm in each state. If some option is at least as good as every other on each of the three in every state, the topic is settled on one such option, derived from the topic's findings in the latest triage whose response is a local edit: each takes that option as its edit, or is `false-positive` with the derivation as its reasoning where the option is the text as it stands. State the options and states weighed, the evaluation, and the option settled on in the next message to the user. If no option is, stop fixing and escalate to the user, stating the options and states weighed and the evaluation.

  An answer to an escalation under this rule that does not yet direct how the topic is resolved continues the escalation order. Once the user has directed each topic the escalation raised, the halted loop resumes at substep 2 unless a direction ends it, and the halted triage's findings on each topic a user's direction under this rule has settled since the halt are taken through this rule again before the rest of that substep.

  **Escalation order.** Before presenting the fix-direction question (panic vs allow vs convert vs ...), FIRST ask whether the original plan scope is correct. Ask in this order:

  1. **Is this question even single-actionable inside the current plan?** Does the disagreement among reviewers concern an upstream undecided design question (consumer semantics, system invariant, layout authority, etc.) that the plan implicitly assumed?
  2. **If yes upstream**: rescope. Close the current PR, refile the upstream design question as a separate issue, and let the current API decision fall out of that resolution. This is the right move even when the current fix is technically correct in isolation.
  3. **If no upstream issue**: present what is known, what is uncertain, and ask the user to choose among the surviving fix options.

  The "no-clarifying-questions" mode does NOT override this rule.
