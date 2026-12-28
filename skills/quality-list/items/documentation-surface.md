# Documentation surface

Every passage of documentation is a claim a later change can make false, so it has to belong where it sits. This item asks whether it does; whether the passage is true is `paired-artifact-drift`'s and `docstring-drift`'s question, and a true passage can still be a concern here.

**Passages.** A passage is a claim in a comment, a docstring, a prose document, help text, or a message the program prints. None is text an agent executes as instructions, such as a skill body or `CLAUDE.md`; a record of a decision or a change, such as an ADR or a changelog; or a license or attribution notice. An audit takes the passages its diff adds or rewords. Another rule that asks the questions below asks them of the passage it names, whether or not a diff touches it.

For each passage, name what its surface documents — the function a docstring sits on, the option a reference entry is for, the condition an error message reports and why the run met it — and report it as the first of the three terms below that fits it, each question saying when its term does:

1. **Is it about what the surface documents?** A passage that is not is **off-subject**, whether or not it is accurate and whether or not anything else states it. A sentence saying what another feature does with this subject is about the other feature; the sign of one is that every sibling surface could carry its own version of it. It is about this subject only where a claim this surface makes about its subject would be false without it, or where the code gives this subject a treatment its siblings do not get, such as a combination it rejects. Confirm either in the code, since a sentence that is wrong about the other feature can read as an exception to it; where the passage presents itself as either and the code you can read does not settle it, this question does not report it.
2. **Does the surface's reader already have it?** A passage is **restated** when it is one of these:
   - a list of members that the declarations beside it already list, as a type's docstring listing its fields is;
   - a fact other documentation states, where a reference to it would serve this reader. A reader who acts from this surface alone, such as one reading an error message or `--help`, is not served by a reference;
   - advice on what to change that follows from a condition this surface states, as "reorder the list" follows from the condition on its order.
3. **Does it hold for as long as the code does?** A reason given for the code is **perishable** where it goes past the outside behavior the code copes with to how the outside thing is arranged or when it was observed, such as an upstream project's layout or the version that showed the behavior. The behavior the code copes with stays, and so does why it cannot be fixed where it arises; the rest goes to the commit message. Dating the observation does not answer the concern.

What passes all three is mostly what the code cannot show: a precondition the types do not encode, an invariant a caller or a sibling module owns, the reason a construct that looks redundant must stay, why a fixture's parameters are what they are.

**Concern conditions:**

- A passage is off-subject
- A passage is restated; the concern names the statement that stays
- A passage is perishable; the concern names the part that stays, if any

**N/A:** the diff adds or rewords no passage.
