# Documentation surface

Every passage of documentation is a claim a later change can make false, so it has to belong where it sits. This item asks whether it does; whether the passage is true is `paired-artifact-drift`'s and `docstring-drift`'s question, and a true passage can still be a concern here.

**Passages.** A passage is a claim in a comment, a docstring, a prose document, help text, or a message the program prints. None is text an agent executes as instructions, such as a skill body or `CLAUDE.md`; a record of a decision or a change, such as an ADR, a changelog, or an issue or pull request body; or a license or attribution notice. An audit takes the passages its diff adds or rewords. Another rule that asks the questions below asks them of the passage it names, whether or not a diff touches it.

For each passage, name what its surface documents — the function a docstring sits on, the option a reference entry is for, the condition an error message reports and why the run met it — and ask these questions in order, reporting the passage under the first that holds. Is it:

1. **Off-subject** — not about what the surface documents, whether or not it is accurate and whether or not anything else states it? A sentence saying what another feature does with this subject is about the other feature; the sign of one is that every sibling surface could carry its own version of it. It is about this subject only where a claim this surface makes about its subject would be false without it, or where the code gives this subject a treatment its siblings do not get, such as a combination it rejects. Confirm either in the code, since a sentence that is wrong about the other feature can read as an exception to it; where the passage presents itself as either and the code you can read does not settle it, this question does not report it.
2. **Restated** — one of these, which the surface's reader already has?
   - a list that only names the members declared beside it, as a type's docstring naming its fields does, whether or not it is up to date;
   - a fact other documentation states on the surface the fact is about, where a reference to it would serve this reader. A reader who acts from this surface alone, such as one reading an error message or `--help`, is not served by a reference;
   - advice on what to change that follows from a condition this surface states, as "reorder the list" follows from the condition on its order.
3. **Perishable** — a reason given for the code that goes past the outside fact the code depends on, to what lies behind that fact or when it was observed, such as the directory layout of an upstream repository? What stays is that fact, the versions it holds for, a link to its report, and why it cannot be fixed where it arises; the rest goes to the commit message. Dating the observation does not answer the concern.

Typically none of the three: a precondition the types do not encode, an invariant a caller or a sibling module owns, the reason a construct that looks redundant must stay, why a fixture's parameters are what they are.

**Concern conditions:**

- A passage is off-subject
- A passage is restated; the concern names the statement that stays
- A passage is perishable; the concern names the part that stays, if any

**N/A:** the diff adds or rewords no passage.
