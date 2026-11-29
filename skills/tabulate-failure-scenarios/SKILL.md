---
name: tabulate-failure-scenarios
description: Single source of truth for the Failure scenarios section formed for a change — what its rows record, which failure scenarios get a guard, and the fresh-context review that checks the section.
---

# Tabulate Failure Scenarios (SSOT)

Skills that form or judge a Failure scenarios section apply the definitions below by reference. Do not copy them into those skills — point at them by name.

## The section

A Failure scenarios section is formed for a change. It is a table with one row for each failure scenario the table's author identifies, a failure scenario being an input the change handles, or an operation someone performs on the change, together with one way it goes wrong. Its columns are **Scenario**, **Occurs**, **Severe**, **Detected**, **Covered**, and **Handling**. Each of the three axes, Occurs, Severe, and Detected, takes a value with the fact it rests on, judged on the change without any part of it that meets the Handling criteria below for any scenario the table lists, whether that part is code or instruction text, and whether the change already contains it or the table proposes it:

- **Occurs** — `ruled out` when a constraint makes the scenario impossible, the constraint cited in the row, for example a type, a caller contract, or a check that runs before the change sees the input. Otherwise `yes` when the run holds one of three kinds of evidence that the scenario happens in actual use: (1) a record of it happening that a reader of the table can open, for example an issue, a review finding, or a linked run; (2) a record of it happening that the reader cannot open, such as a local run transcript; (3) the fact that someone can produce it without departing from the procedure they follow. A user passing a wrong argument departs from no procedure; an agent altering a command a skill directs does, so that scenario needs a record. Otherwise `no`. A row whose Occurs rests on a record cites a record of the first kind, or states the fact a record of the second kind shows.
- **Severe** — `yes` when the failure's effect cannot be undone by the means available after the failure, for example a post to an external service, or a deleted file that no commit holds. Otherwise `no`.
- **Detected** — `yes` when the failure surfaces at the step where it happens, as an error or a visible wrong output; a failure a pipe or a discarded stream hides is not detected. Otherwise `no`.

**Covered** is `no` when Occurs is `ruled out`, or when Occurs is `no`, Severe is `no`, and Detected is `yes`. It is also `no` when the scenario is produced only on purpose, by someone who can produce it directly without passing through a guard against it, as a malicious user of a local tool can. Otherwise it is `yes`.

Something meets the **Handling criteria** for a scenario when it either supports the scenario's input or operation as it arrives, or detects the scenario and fails with a message that names it. For a scenario that arises from departing from instructions an agent executes, that support or detection must also be a mechanism that does not depend on the agent reading prose: for example, a script that detects its own failure and prints it as a status line, or a hook that detects the command shape and blocks it. Whether something meets them does not depend on any cell of the table.

**Handling** applies to a covered scenario, and is `none` otherwise. A covered row's Handling meets the Handling criteria for its scenario. When the change, through a part it contains or the system it runs on, already meets the Handling criteria for a covered scenario, that existing behavior is the row's Handling, and no guard is added for it.

A change that handles no input or operation says so in place of the table.

The section is **accurate** for the change when every Occurs, Severe, and Detected cell, and the fact each such cell rests on, is true; every Covered cell holds the value the Covered rule gives; its statement that the change handles no input or operation, where it makes one, is true; and every scenario that a scenario record of the first or second kind of Occurs evidence shows happening, and that the Covered rule makes covered, has a row.

The **scenario definitions** are this file's definitions of a failure scenario, of the three axes, of the Handling criteria, of Covered, of Handling, and of accurate, and its statement for a change that handles no input or operation. The **scenario records** are the records the run holds, other than review findings raised in the run, that the table cites, whose facts the table states, or that report a scenario happening; a record that a review finding cites is one the run holds from then on.

## Procedure

Write the section first. Then dispatch a fresh-context subagent once, with the section as written, the scenario definitions, the scenario records, the change as the caller describes it, the task, and the repository path. Ask it whether the section is accurate for the change, and whether any Handling contradicts how the system is actually used. Revise the section by each point it raises that is correct.
