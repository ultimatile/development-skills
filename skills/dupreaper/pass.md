# One pass of dupreaper

You are given a repository, the part of it this pass covers, a record of entries the user declined or postponed earlier, and whether the history is cut.
Find the groups of copies in your part, compare the copies in each group, and return entries.
Change nothing in the repository.

## Find the copies

Copies are places that do the same job, whether or not their text is alike: names, literals, spelling and decomposition may all differ.

1. List every function, helper, lambda and repeated block your part defines, by a script rather than by opening files you happen to choose, and name what each one is for in a few words ("largest entry-wise difference of two tensors", "parse a duration").
2. Group the items on that list by what they are for. Then search your part for the operations each group performs, and add the sites that write them inline in a longer body.
3. Search the rest of the repository for the job of each group, and of each item that is in no group, for a helper that already does it and for further copies. A group needs at least one copy in your part.

A text clone detector may suggest candidates.
A pair it reports is not an entry by itself, and a job it does not pair can still have copies.

Leave out a group when its copies would change for different reasons, or when what repeats is each test's own inputs or expected values.
Leave out of its group a copy that exists to check another independently, and keep the group's other copies.

## Compare the copies

For each group, list the differences that make its copies behave differently: conditions, bounds, tolerances, error handling, order.
A difference counts even when the inputs a copy is given today never reach it.
Sort each into one of three kinds:

- **required**: the copies work on different types or methods, and the difference follows from that;
- **intended**: a comment or a commit states the reason;
- **unexplained**: neither of these.

For an unexplained difference, search the history (`git log -L`, `git log -S`) for a fix that reached one copy and not the other, and show the effect of the difference by a run or a small reproduction outside the repository.
Say so where you could do neither.

When the history is cut, its oldest commit appears to add everything that already existed, so do not use that commit as evidence.

## Return

An entry is one of these, so one group can give several:

- one unexplained difference, put as a question to the owner, since the difference alone does not say which copy is right;
- one extraction, when one commit changed several of the group's copies for one reason, or when the group has three or more copies.

Return at most 10 entries, in this order:

1. unexplained differences, by the effect shown, with those whose effect you could not show last;
2. extractions where one commit changed several copies for one reason;
3. the other extractions.

For each entry, give:

- a one-line title;
- every copy as `file:line`, with the function or test case it is in;
- the commits that show it;
- for a difference: the difference, its effect and how you showed it, and the question;
- for an extraction: the shared form, where it would live, and the differences it has to keep.

After the entries, give every other group you compared, one line each with the reason it is not an entry, and then what you covered and what you did not reach.

Leave what the record holds out of both the entries and those other groups.
The record holds single differences and single extractions, so another difference in a recorded group, or its extraction, is still an entry.
