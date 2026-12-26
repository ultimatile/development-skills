# gate-lock

A Claude Code mod that keeps review gates from overlapping.

`done-check`, `code-review` and `codex-review` each review the current change.
A fix for one gate's findings changes what the next gate would review, so a review started early describes a change that no longer exists.
While one of these gates is running, the mod refuses to start a different one and tells Claude to wait for the result.

It does not refuse:

- a gate that runs alone, such as a Codex review of a small change;
- a second run of the gate that is already running, since `done-check` can start two auditors;
- a gate that another agent of the session starts.

It does not check that the findings of a finished gate were answered.

## Install

```bash
claude plugin marketplace add ultimatile/development-skills
claude plugin install gate-lock@development-skills
```

The status line shows `gate-lock` once the mod is loaded, and the running gate while there is one.

## Commands

| Command | Effect |
| -- | -- |
| `/gate-lock` | Lists the gates that are running, and the last 20 that were released or refused |
| `/gate-lock clear` | Releases every gate |

## When it lets a gate through

The mod lets a gate start whenever it cannot tell that another is running.
That covers a gate it does not recognize, a gate that has been running for more than 30 minutes, and a fault in the mod itself.
A restart of Claude Code also begins with no gate running.

The mod recognizes a gate by the text with which the skills of this repository launch it, and by the variations of that text seen in use.
It lets a launch that is written in any other way through on purpose; such a form is added once it turns up in use.
A command that contains such text for another purpose, such as a search for it, can count as a gate while it runs.
