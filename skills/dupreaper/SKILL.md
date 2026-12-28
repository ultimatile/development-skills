---
name: dupreaper
description: Audit a codebase for duplicated code, comparing the places that do the same job, and return a ranked list for the user to choose from — suspected missed fixes, where a fix reached one copy and not another, and extractions. Optional scope argument (file path, directory, or module); without arguments, audits the whole tree.
---

# dupreaper

Where this file still shows the placeholder `$` followed by `{CLAUDE_SKILL_DIR}`, put there the directory holding this `SKILL.md`, taken from where this file was loaded.

Find places that do the same job, compare them, and report where they have diverged and where they could share one form.
Do not edit the audited code.

## Step 1 — Determine scope

- **With argument**: audit only the specified file, directory, or module.
- **Without argument**: audit the whole tree.

## Step 2 — Read the record

Read the repository's record:

- `~/.claude/dupreaper/<owner>/<name>.md`, when its `origin` remote is on a hosting service such as GitHub;
- `~/.claude/dupreaper/<path>.md` otherwise, where `<path>` is what `git rev-parse --path-format=absolute --git-common-dir` prints, with each `/` in it replaced by `-`.

It holds the entries the user declined or postponed in earlier runs.
When the file does not exist, there are none.

Run `git rev-parse --is-shallow-repository`.
When it prints `true`, the history is cut.

## Step 3 — Dispatch the passes

Dispatch two fresh-context subagents at the same time, one covering the test code in scope and the other covering the rest of the scope.
When the scope holds only one of the two, dispatch that one.

Tell each to read `${CLAUDE_SKILL_DIR}/pass.md` and carry it out, and give it:

- the repository's path;
- its part: the test code or the rest, and the files or directories that hold it;
- the record's text;
- whether the history is cut.

## Step 4 — Report

Join the entries the passes return, in the order `pass.md` gives, and report an entry that both return once.
For each entry, search the repository's open issues, and name the issue beside the entry when one already tracks it.

Report the entries in two parts:

1. **Suspected missed fixes**: the entries about a difference, each ending in its question to the owner.
2. **Extractions**.

After them, report:

- the record's postponed entries that have a copy in scope, one line each. Read their copies first: when what an entry is about no longer holds, say so and remove it from the record;
- what the passes left out, with the reasons;
- what the passes covered, and what they did not reach;
- that the history is cut, when it is;
- that the list is not complete, and that copies written inline in a line or two are the likeliest to be missing.

## Step 5 — Record the answers

Ask the user which entries to take up, decline, or postpone.
An answer that a difference is intended declines its entry.

Write each declined or postponed entry to the record, creating the file and its directory when they do not exist:

```markdown
## <title>

- answer: <declined or postponed>, <date>
- reason: <the user's reason, when one was given>
- copies: <each copy's path, with the function or test case it is in>
- about: <the difference, or the extraction>
```

A new answer about a recorded entry replaces what the record holds for it, and taking the entry up removes it.
Do not record an entry the user did not answer about.

The audit ends here.
The work on an entry taken up comes after it, in a pull request of that entry's own.
