# development-skills

End-to-end development workflow skills for Claude Code — from a GitHub issue to a merged PR.

## Skills

### Issue → Plan → Code

| Skill | Description |
| -- | -- |
| `research` | Hypothesis-driven investigation under the four-state decision discipline (confirmed / rejected / inconclusive / deferred). Classifies hypotheses as empirical (probe-verified) vs derivational (deduced in main context). |
| `tabulate-failure-scenarios` | Single source of truth for the Failure scenarios section formed for a change: what its rows record, which failure scenarios get a guard, and the fresh-context review that checks the section. |
| `codex-plan-review` | Review the implementation plan with Codex against the actual codebase before coding |
| `implement` | Execute a plan with drift surfacing and done-check before completion. |
| `research-and-implement` | End-to-end wrapper that runs `research` (Phase 1) then `implement` (Phase 2), with a branch and root baseline gate up front. |
| `read-issue` | Read a GitHub issue's title, body and every comment as one CommonMark document, each in a fenced code block under its own heading. |

### Issue & PR drafting

| Skill | Description |
| -- | -- |
| `file-issue` | Draft and file a GitHub issue following formatting conventions (semantic line breaks, LaTeX math, no local references), or file a body the caller has already written, such as a `research` plan. Includes an umbrella sub-issue variant (`Parent:` linkage, Goal/Scope/Out of scope/Acceptance shape) |
| `file-adr` | Draft an Architecture Decision Record (a timeless decision, distinct from an implementation schedule) and write the file under the project's ADR directory. Enforces classification against `file-issue` and a frozen-after-Acceptance discipline |
| `file-pullreq` | Draft and file a GitHub PR following the PR body skeleton, routed through the `gh-post` wrapper. Supports a gate mode that stops at user approval before posting |
| `gh-body-conventions` | Single source of truth for GitHub issue / PR body conventions — semantic line breaks, LaTeX-safe math, reference / exclusion policies, language defaults. Drafting and audit skills apply these conventions by reference. |
| `gh-body-audit` | Audit a drafted or filed GitHub issue / PR body against `gh-body-conventions` via a fresh-context subagent; any unresolved ⚠ blocks the caller |

### Documentation

| Skill | Description |
| -- | -- |
| `file-pubdoc` | Draft `README.md` or visitor-facing markdown (top-level `*.md`, `docs/**/*.md`) from the canonical skeleton, complementing the public-doc-durability audit |

### Code → Review → Ship

| Skill | Description |
| -- | -- |
| `stage-commit-push` | Stage, generate conventional commit message, commit, and push |
| `finding-triage` | Single source of truth for per-finding review triage — the validity and the response a finding is given, and how its response is selected — which the review and audit skills apply by reference |
| `diff-root` | Single source of truth for the diff root — the ref a change is measured from. Holds the consumer contract, where the root comes from, and the per-command range conversion. Root-using skills and their callers apply this definition by reference. |
| `codex-review` | Run OpenAI Codex review with triage before PR creation |
| `run-codex` | Run a Codex prompt or review non-interactively and report its outcome, the model that served it, and its result file |
| `copilot-review` | Create PR with GitHub Copilot review, poll for results, triage |
| `code-review-gate` | Run the built-in `/code-review` through a fallback lane chain; used by `review-pipeline` at Phase 0.5 |
| `review-pipeline` | Orchestrator — runs the full flow from local changes to reviewed PR |

### End-to-end composite

| Skill | Description |
| -- | -- |
| `reimre` | Full end-to-end wrapper — runs `research-and-implement` then `review-pipeline` back to back, with an automatic seam rule that skips the duplicate `done-check` at the boundary. Stops at the user-controlled merge gate inherited from `review-pipeline`. |
| `land-via-integration-branch` | Land a change too big for one PR as a sequence of PRs merging into a long-lived integration branch, under a four-gate cadence (per-commit done-check, per-unit codex review, pre-open code-review gate, per-PR-open codex review); a final PR merges the branch into main via `review-pipeline`. Use when the intermediate PRs intentionally break the project-wide build and therefore cannot land on main — typically a cross-component API migration where several components must move together. |

### Quality Gates

| Skill | Description |
| -- | -- |
| `quality-list` | Single source of truth for universal code-quality items |
| `authoritative-text-rules` | Single source of truth for audit items covering text the agent executes as instructions — skill bodies, rule definitions, agent-instruction files |
| `todo-check` | Preflight sweep of quality-list and authoritative-text-rules items, before / during implementation |
| `done-check` | Post-hoc audit against whichever rule sets the diff calls for, before declaring a task complete or requesting external review |

### Post-Ship Hygiene

| Skill | Description |
| -- | -- |
| `bug-to-contract` | Promote review findings and bug fixes into runtime contract tests |
| `finding-to-audit` | Promote review findings into pre-commit audit rules that catch issues at diff-inspection time |
| `gate-miss-to-issue` | Promote a late-caught defect — one an earlier gate should have caught — into a development-skills issue proposing a fix to that gate's procedure |
| `review-telemetry` | Append a normalized per-run record of reviewer-gate performance to a local log after a pipeline run — accumulates the data for evaluating the reviewer mix |
| `codex-contract-test-review` | Narrow Codex pass to verify a newly added contract test actually expresses the claimed contract |
| `driftreaper` | Audit docstrings for drift against actual code behavior |
| `breachreaper` | Audit existing code for stock-detectable API-contract breaches |
| `debtreaper` | Audit an existing test suite for structural debt — trivializing fixtures, tautological differentials, implementation-locked or assertion-less tests, name-claim mismatches |
| `docreaper` | Audit comments and docstrings for prose already carried by the code they annotate, identifying each comment's referent with tree-sitter (run via `uv`; the first run fetches grammars). Use when a codebase has accumulated comments that restate their own referent, duplicate each other, or lean on a change history the file does not hold |
| `dupreaper` | Audit a codebase for copies of the same code that have diverged, and rank what to fix or merge |

### Language-specific

| Skill | Description |
| -- | -- |
| `languages/Rust/cargo-mutants` | Configure and run cargo-mutants for Rust mutation testing |
| `languages/Rust/rust-ffi-rule` | Rules for implementing a Rust safe wrapper around an external (C / Fortran / FFI) call |
| `languages/Cpp/stdlib-audit` | Audit C++ source for known-bad standard library defaults via a TSV-driven, extensible rule table |

## Mods

A mod changes how Claude Code itself behaves.
Each one is a plugin of its own, and the skills work without it.

| Mod | Description |
| -- | -- |
| [`gate-lock`](mods/gate-lock/README.md) | Refuses to start a review gate while a different one, started by the same agent, is still running |

## Install

### development-skills

```bash
claude plugin marketplace add ultimatile/development-skills
claude plugin install development-skills
```

### gate-lock

```bash
claude plugin install gate-lock@development-skills
```

### gh-post

The skills that draft or post GitHub issue / PR bodies (`file-issue`, `file-pullreq`, `copilot-review`, `review-pipeline`, `research`, and their wrappers) route every body through the [`gh-post`](https://github.com/ultimatile/gh-post) wrapper. Install it and make sure `gh-post` is on `PATH`.

## Credits

The XML-block prompt structure used in `codex-plan-review` is inspired by the `gpt-5-4-prompting` skill from [openai/codex-plugin-cc](https://github.com/openai/codex-plugin-cc).

The falsifiable-hypothesis, disconfirming-probe, and four-state decision discipline in `research` and the rule in `implement` for a commit a pre-commit hook rejects are drawn from [Quaere](https://github.com/haru0416-dev/quaere).
