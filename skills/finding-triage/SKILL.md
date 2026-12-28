---
name: finding-triage
description: Single source of truth for per-finding review triage — the validity and the response a finding is given, and how its response is selected — which the review and audit skills apply by reference.
---

# Finding Triage (SSOT)

Skills that triage review findings apply these fields by reference; do not copy their definitions into them, point at them by name.

A reviewer (Codex, Copilot, a fresh-context auditor) produces findings without the project context you hold — test results, design intent, scope constraints, conversation history. Triage is the step that gives a raw finding two fields: its **validity** and its **response**. This file is the catalogue of both fields and the rules that select a response; neither varies by reviewer.

## Scope: stateless, per-finding

Every value of either field is judged on **one finding in isolation** — no dependence on what other findings said or on prior iterations. Loop-level criteria that depend on history across review iterations (oscillation detection, re-triage carryover policy) are **out of scope for this SSOT** — they belong to whatever orchestrates the review loop. A standalone review run applies these per-finding classes without the loop machinery — which is exactly why the classes cannot live in the loop orchestrator alone.

## The two fields

Each finding holds exactly one validity and, as **Response** below states, at most one response. A finding may be *re-triaged* after investigation (e.g. `uncertain-validity` → `valid`), which can change either field, but at any moment it holds one value of each field it carries. What a value tells the run to do with a finding binds only while the finding holds that value.

### Validity

- **valid** — a real issue the reviewer correctly identified. A valid finding takes a response.

- **false-positive** — plausible but wrong given context the reviewer lacked (test results, deliberate design choice, a system constraint that rules out the hypothesized input). Dismiss **with explicit reasoning** stated to the user. Never silently override a finding: false-positive classification is itself a triage step the user can challenge. This should be rare enough to be worth paper-trailing. When the dismissal rests on the behavior of an external system (a markdown renderer, parser, compiler, ABI, API), verify it before dismissing per **Verifying external-system claims** below. A false-positive finding takes no response.

- **uncertain-validity** — you cannot yet tell whether the finding is real. The open question is **validity**. Investigate — read code, run a targeted probe — until it resolves to `valid` or `false-positive`. When the targeted probe judges an external-system-behavior claim, verify it per **Verifying external-system claims** below. Do not carry an unresolved `uncertain-validity` past the point where a fix would be committed.

- **invariant-premise-check** — the finding's *conclusion* may be correct, but its *premise* may be wrong. Applies to claims about mathematical properties, semantic validity, or precondition necessity. Before committing a fix, **verify the premise** — check whether the invariant the finding assumes actually holds, by reading code and tests and running targeted experiments. When the premise is an external-system-behavior claim, verify it per **Verifying external-system claims** below. Once the premise is verified, the finding resolves to `valid` (premise holds → it takes a response) or `false-positive` (premise fails → the finding's conclusion does not follow). The mechanism for verifying the premise is the caller's; this SSOT owns only the class.

### Response

A finding takes a response when its validity is `valid`; at any other validity it takes none, except `abandoned` below. A response that the user's direction or a caller's own rule gives the finding holds over any response another rule of this file would give it. That covers `defer`, `wontfix` and `abandoned`, each by its entry's conditions, and a local edit; a local edit given this way is recorded under the kind of the edit the direction or rule describes, and as `fix-in-place` where none of the other kinds fits it.

- **The local edits** are the responses **Response selection (valid findings)** below lists under that name, defines and selects among. `review-telemetry`'s log queries hold the one copy of that list that cannot point there, with the earlier single-slot `actionable` added to it; a change to the list changes that copy too, and the added `actionable` stays. A local edit is one the run makes directly, needing none of the non-local work that defines `opens-a-question` below, however many sites it touches. A run that judges the edit out of scope for the current task asks the user whether to make it in this run, and makes it only if the user says to.

- **opens-a-question** — the finding **is real**, but its resolution is **non-local**: it needs investigation or a design choice beyond a local edit. Both default reactions are wrong here:

  - "fix in place" is wrong — the fix is not local.
  - "escalate to the user" is wrong — the resolution is probe-able.

  The correct handling is to **re-enter `research`** with the work's issue number as its argument and the finding as what it investigates, or with the finding as the task where the work has no issue, then escalate only the genuinely user-owned residue (scope authority, taste, an external constraint).

- **defer** — the finding's fix is understood, and the user directs that it not be fixed in this run, by any direction other than one that meets `wontfix` below. A fix is understood, here and in `wontfix`, exactly when it is one of the local edits. Keep a follow-up for it and do not fix now; a follow-up is an issue or a note that carries the finding to a later fix. This response or `wontfix` takes the place of any local edit the finding held.

- **wontfix** — the finding's fix is understood, and the user directs both that it not be fixed in this run and that no follow-up be kept. The decision is the user's alone; the run records the response and the user's reasoning, which states what the fix would have cost. Both a reason to postpone and a reason to drop the fix can hold of one finding; where they do, the user's direction, not the reason, selects.

- **abandoned** — the user directs that no further work be done on the finding in this run, and either its validity is `uncertain-validity` or `invariant-premise-check`, or it is `valid` and its resolution is not a local edit. The decision is the user's alone; the run records the response and the user's reasoning, and keeps a follow-up where the user directs that one be kept. While a finding holds it, what the finding's validity directs is suspended; it takes the place of `opens-a-question` where the finding held that.

## Reading a finding's response

A step that decides how a finding is handled — by acting on its response, weighing it, carrying it forward or routing on it — and reads a response that **Response selection (valid findings)** gave before the run has acted on it, before its edit is made or before `research` is entered for an `opens-a-question`, reads Response selection's output on its inputs as they stand. The recorded response is that output only while its inputs are known to be unchanged; otherwise, a missing record included, the step selects again.

Every other response is read as recorded: one the user's direction gave; one a caller's own rule gave; one another section of this file gives; one the run has acted on, which records what was done; and any response a record of the run's history keeps, such as a telemetry line, which holds what the triage gave.

## Recording the fields

A triage that a runner presents or returns carries, for each finding, its validity and, where it has one, its response. Beside a local edit it always carries the edit itself — what changes, and where — and with it, for an edit **Response selection (valid findings)** gave, the reason the disputed content is or is not load-bearing, as that section defines load-bearing, or, for an edit the user's direction or a caller's own rule gave, that direction or rule. A response selected again under **Reading a finding's response** replaces the recorded one, with its own reason. A `valid` finding with no response recorded is not yet triaged.

## The finding's slug

A record that holds one slug per finding — a telemetry line, a reply marker — records the finding's response where it has one, and its validity otherwise; a `valid` finding with no response recorded has no slug. A record made before findings carried two fields holds one of the earlier single-slot values, each read as the same slug, except that `actionable` reads as a local edit whose kind was not recorded.

## Closed findings

A finding is **closed** while it holds a closing value and the run has done what that value directs, a closing value being validity `false-positive` or response `defer`, `wontfix` or `abandoned`.

## Taking a finding as its triage directs

Taking a finding as its triage directs follows it through every re-triage that work produces, and ends when the finding is closed or the edit that resolves it has been made.

## Response selection (valid findings)

A valid finding whose resolution is non-local takes `opens-a-question`, and any other takes the local edit the rules below select — per-finding and stateless, like every value above.

**Inputs**: the finding; the target text, with the change, the code and the other documentation it concerns; the evidence the run has already produced (test results, executed probes); and the predicate below.

**Predicate**:

- **load-bearing** — does the target text, taken as a whole across every copy the finding concerns, genuinely require the disputed content (e.g. the coverage an enumeration claims, the statement divergent copies make, the behavior a description asserts)? Judge the need for the content itself, not whether deleting one copy happens to leave it stated elsewhere.

**Axes**:

- **severity** — exclusive tiers; take the first that applies. `critical`: the specified behavior is wrong on the happy path. `may-fail`: a failure mode exists. `consistency-only`: behavior is identical under every admissible reading; only descriptions can drift. Severity does not choose the edit — the selection below is severity-independent. Severity bears instead on declining the fix: a finding at `critical` does not ordinarily warrant `wontfix`.
- **case-space** — `bounded` / `unbounded`; defined whenever the finding is a coverage-gap claim — the rule's domain may be stated as an enumeration, stated as a prose predicate, or left implicit (`n-a` for findings that claim no coverage gap). A domain not shown bounded (finite, closed membership) is classified `unbounded`; an implicit domain is never shown bounded.

**The local edits**:

- **fix-in-place** — a local edit to the target text; the edit the finding asks for is the usual one.
- **generalize** — restate the coverage intensionally: replace an enumeration with its defining predicate, or correct a stated predicate so it covers the domain.
- **delete** — remove the claim that generates the disputed surface, together with the references to it.
- **deduplicate** — collapse copies into one statement plus references.

**Selection — which edit.** Dispatch on the finding's class; take the first branch that fits. Where an edit fits more than one of the kinds above, the kind the branch names is the one recorded:

- **Unneeded documentation** — the questions of `quality-list`'s `documentation-surface` item report the disputed passage, whatever the finding says of it. The item's concern is recorded as the reason the content is or is not load-bearing, and what stays carries any correction the finding calls for. Take the first that fits:

  - off-subject, about a behavior of a feature that still exists, which nothing else documents, where the passage predates the change or the change makes the behavior → `fix-in-place`: move it to the surface it is about;
  - off-subject or perishable → `delete`;
  - restated → `deduplicate`, what the reader already has being the statement that stays.

  A finding that the text and the code disagree takes this branch only where the text is what is wrong. A finding that a behavior lacks a test does not take it, except where nothing but a passage deleted here calls for the test: then none is added.

- **Coverage-gap claim** (case-space is defined), `bounded` → add the missing case (`fix-in-place`) when load-bearing is true; `delete` the claim that declares the domain when it is false.

- **Coverage-gap claim**, `unbounded` → never add the case, at any severity. `generalize` when load-bearing is true; `delete` when it is false. When `generalize` is selected but the defining predicate is not derivable from the finding and the target text, the response is `opens-a-question` instead.

- **Drift between copies of one rule** — the same rule stated in more than one place, whether or not the drift affects behavior → `deduplicate` when load-bearing is true (the collapsed statement carries the corrected content); `delete` when it is false. Rewriting the divergent copies in place is not an outcome.

- **Otherwise** (a statement misdescribes the behavior it annotates, a wrong action, a typo) → `fix-in-place`: correct it, when load-bearing is true; `delete` when it is false.

The selected edit is applied in the current run, subject to the question the local edits put to the user for an out-of-scope edit; a re-triage that gives the finding a response other than a local edit, or another validity, exits instead. Declining the fix is such an exit; this section does not settle which response a declined finding takes, and the entries under **Response** above govern that question.

The regeneration signal — whether the target sentence was written to answer a prior finding — is iteration history, out of scope here per **Scope: stateless, per-finding**.

## Findings judged against a plan's Failure scenarios section

This section applies to the findings of a review of a plan that carries `research`'s Failure scenarios section. A finding that asks for a guard, a validation, or other defensive handling only against scenarios the section's table lists as Covered `no` is `false-positive`: those rows record the deliberate design choice, and the reasoning cites them. A finding that asks for such handling against a scenario the table does not list, which is every scenario when the section states that the change handles no input or operation, and against no scenario the table lists as covered, is `valid` with response `opens-a-question` when it shows one of the scenario records, as `tabulate-failure-scenarios` defines them, of the first or second kind of Occurs evidence, that reports the scenario happening: whether that scenario gets a row, and with which Covered value, is the plan's decision. Without such a record it is `false-positive`: the plan deliberately handles only the scenarios its section identifies, and the reasoning states that the finding shows no record of this one happening. A finding that shows the section is not accurate for the change, as `tabulate-failure-scenarios` defines accurate, takes neither `false-positive` above: the section is the plan's premise, so the finding is `valid` with response `opens-a-question`. Every other finding is triaged by the fields above.

## Pre-existing instances do not license dismissal

A finding is not given validity `false-positive`, or response `defer`, `wontfix` or `abandoned`, merely because the surrounding code already exhibits the same flaw. Pre-existing instances of a problem are unextracted debt, not a convention that licenses adding another — "matches the surrounding code" describes the debt, it does not dismiss the finding. Dismissal still requires the value's own bar: for `false-positive`, context that makes *this* finding wrong; for `defer`, `wontfix` and `abandoned`, the user's direction the entry names.

## opens-a-question vs uncertain-validity

The two differ in **what is known**, and sit on different fields:

- `uncertain-validity`, a validity — "**is the finding real?**" Validity unknown.
- `opens-a-question`, a response — "the finding **is** real, but its **resolution is non-local**." Validity known.

A finding can pass through both in sequence: its validity resolves from `uncertain-validity` to `valid`, then, if the fix turns out non-local, its response is `opens-a-question`.

## The tell for opens-a-question

An `opens-a-question` finding often first reads as a **user gate** — "ask the user to decide X." The diagnostic: a *genuine* user gate stays a gate after investigation, whereas an `opens-a-question` **dissolves the moment someone investigates** — it was never user-owned. If the escalation would evaporate once a probe runs, route it through `research`, not straight to the user.

## Verifying external-system claims

What follows binds a verdict that rests on a claim about an **external system's behavior** (a markdown renderer, parser, compiler, ABI, API, runtime), whichever validity or response that verdict carries.

**Requirement.** Before committing a verdict that rests on such a claim, run the finding's input through that system's **authoritative implementation** (`gh api /markdown` for GitHub rendering; the actual compiler / parser / runtime otherwise). A local proxy (a regex standing in for a renderer, a reimplemented parser) or a hand-derivation is built from your own mental model of how the system behaves — the same model that produced your reading — so it can only confirm that reading; only the authoritative implementation can test whether the reading holds.

**Scope.** This fires only for claims about an external system's *behavior*, and only at the point a verdict is committed (a fix shipped, a finding dismissed) — not for intermediate reasoning.

**When the authoritative implementation is unavailable or too costly to run.** Cost decides whether you can pay to confirm; it never makes a proxy into sufficient evidence. If you cannot run the authoritative implementation, the claim does not resolve via a proxy: the finding stays unresolved rather than advancing to a committed verdict, and whether the verification is worth its cost — or whether an alternative authoritative source exists — escalates to the user.
