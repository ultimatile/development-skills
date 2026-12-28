# One pass of dupreaper

You are given a repository, the part of it this pass covers, a record of entries the user declined earlier, and whether the history is cut.
Find the groups of copies in your part, compare the copies in each group, and return entries.
Change nothing in the repository.

## Find the copies

Copies are places that do the same job, whether or not their text is alike: names, literals, spelling and decomposition may all differ.

1. List every function, helper, lambda and repeated block your part defines, by a script rather than by opening files you happen to choose, and name what each one is for in a few words ("largest entry-wise difference of two tensors", "parse a duration").
2. Group the items on that list by what they are for.
3. For the job of each group, and of each item that is in no group, search your part for sites that write it inline in a longer body, and the rest of the repository for a helper that already does it and for further copies. A group needs at least one copy in your part.

A text clone detector may suggest candidates.
A pair it reports is not an entry by itself, and a job it does not pair can still have copies.

Copies in untracked files, generated files and vendored code do not count.
Leave out a group when what repeats is each test's own inputs or expected values.
Leave out of its group a copy that exists to check another independently, and keep the group's other copies.

## Compare the copies

For each group, list the differences that make its copies behave differently: conditions, bounds, tolerances, error handling, order.
A difference counts even when the inputs a copy is given today never reach it.

Then read the history of the group's copies (`git log -L`, `git log -S`) for the commits that changed several of them, for a fix that reached one copy and not the other, and for the reason of each difference.
When the history is cut, each commit at a cut appears to add everything that already existed, so do not use those commits as evidence.
The file that `git rev-parse --git-path shallow` names lists them.

Sort each difference into one of three kinds:

- **required**: the copies work on different types or methods, and the difference follows from that;
- **intended**: a comment or a commit says why the copies should differ;
- **unexplained**: neither of these.

Show the effect of each unexplained difference by a run or a small reproduction outside the repository.
Where you could not show the effect, say so.

## Return

An entry is one of these, so one group can give several:

- one unexplained difference, put as a question to the owner, since the difference alone does not say which copy is right;
- one extraction, when one commit changed several of the group's copies for one reason, or when the group has three or more copies. Neither makes an entry when the differences and the history show that the copies change for different reasons.

Return at most 10 entries, in this order:

1. unexplained differences, by the effect shown, with those whose effect you could not show last;
2. extractions where one commit changed several copies for one reason;
3. the other extractions.

For each entry, give:

- a one-line title;
- every copy as `file:line`, with the function or test case it is in;
- the commits that show it;
- for a difference: the difference, the fix that reached only some of the copies or that you found none, its effect and how you showed it, and the question;
- for an extraction: the shared form, where it would live, and the differences it has to keep.

After the entries, give what you left out, one line each with the reason: every group that gave no entry, and every entry past the limit of 10.
Then give what you covered and what you did not reach.

Leave what the record holds out of both the entries and those lines.
A declined entry covers only the difference or the extraction it is about, and only between the copies it names, wherever they are now: anything else in the same group is still an entry.
