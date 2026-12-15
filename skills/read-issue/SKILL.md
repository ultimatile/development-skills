---
name: read-issue
description: Read a GitHub issue's title, body and every comment as one CommonMark document, each in a fenced code block under its own heading.
---

# Read Issue

## Invocation

Where this file still shows the placeholder `$` followed by `{CLAUDE_SKILL_DIR}`, put there the directory holding this `SKILL.md`, taken from where this file was loaded.

```bash
"${CLAUDE_SKILL_DIR}/scripts/read-issue.sh" <number> [--repo OWNER/REPO]
```

## Output

A CommonMark document whose headings hold only fixed text, logins and timestamps. Everything written in the issue sits in a fenced code block:

- `# issue`.
- `## title`, then the title in a fenced code block with the info string `text`.
- `## body`, then the body in a fenced code block with the info string `markdown`.
- For each comment, `## comment by <login> at <timestamp>`, then the comment in a fenced code block with the info string `markdown`.

Each fence is a run of backticks whose length is the larger of three and one more than the longest run of backticks in its content, so no line of the content closes it. The content inside a fence is printed unchanged.

## Failure

When the script cannot read its filter file or `gh` cannot read the issue, the script exits nonzero, prints the failing command's message on stderr, and prints nothing on stdout.
