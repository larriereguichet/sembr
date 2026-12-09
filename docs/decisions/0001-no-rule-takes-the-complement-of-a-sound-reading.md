# ADR-0001 — A rule does not take the complement of a sound reading

Status: PROPOSED (2026-12-08)

Related: [`packages/sembr-core/src/spacing.ts`](../../packages/sembr-core/src/spacing.ts),
the rule table in
[`packages/markdownlint-rule-sembr/README.md`](../../packages/markdownlint-rule-sembr/README.md).

## Context

`SEMBR002` reports an ordinary space where French typography requires a non-breaking one.
Extracting it into what is now `sembr-core`'s `spacing.ts`,
so the formatter could apply the same substitution, made a second rule look free:
the same module already knew the six marks, so reporting the inverse —
a non-breaking space that **no** mark requires — was a dozen lines.
It shipped as `SEMBR006`, with a fix, and the formatter applied it.

**The insight that settles this is an asymmetry between the two readings.**
`missingSpaces` only has to be **sound**: every space it flags is genuinely wrong,
and a position it omits costs nothing.
Its complement has to be **complete**: every position it omits must be genuinely wrong.
The original reading was correct *because* it was partial,
and taking its complement turned an under-approximation into an over-approximation.

French typography requires a non-breaking space in positions this package has no model of.
Measured on the implementation as shipped, with `sembr-format` at a ceiling of 100 —
five constructed cases, five rewritten, and the rendered output identical in all five:

| source | after the reflow |
| --- | --- |
| `1 000 000` with U+202F | `1 000 000` with ordinary spaces |
| `10 km` with U+00A0 | `10 km` |
| `M. Dupont` with U+00A0 | `M. Dupont` |
| `n° 5` with U+00A0 | `n° 5` |
| `dit — et c'est net` with U+00A0 | `dit — et c'est net` |

U+202F as the group separator is the French standard;
a non-breaking space before a unit symbol and after `M.` or `n°` are textbook cases.
Enumerating them is a heuristic with an endless tail,
which is the thing the README already declines to attempt for where a break falls.

Two aggravating facts, both measured:

- **The render check cannot see it.** `render` collapses runs of `\s`,
  and `\s` matches U+00A0 and U+202F as it matches a space —
  the same property that licensed the formatter to apply `SEMBR002`'s substitution at all.
  So the one MUST NOT this package enforces on itself, item 2 of the specification, is silent here.
- **The author's own corpus proves nothing either way.** 42 documents,
  zero non-breaking spaces of any kind.
  The rule's justification was that the package is published and the author's
  exposure is not the readers'.
  That argument holds for not demanding a number;
  it does not license a predicate whose completeness cannot be shown.

## Decision

**No rule in this package reports the set-complement of a reading built to be sound.**

`SEMBR006` is withdrawn, and **its number is retired**: the next rule is `SEMBR007`.
That follows the authority this package takes its conventions from —
of 49 built-in markdownlint rules, nine numbers are retired rather than reused,
because a rule that was published and removed must not come back meaning something else.

The extraction that led here stays.
`sembr-core`'s `spacing.ts` keeps one statement of the marks, `SEMBR002` builds its fix from it,
and `sembr-format` applies the same substitution,
which is what took `SEMBR002: false` out of the lockstep configuration.

## Consequences

- A non-breaking space pasted out of a word processor or a web page goes
  **unreported** by this package.
  A reader who wants to find them has `grep -P '\xa0|\x{202f}'`,
  which is the honest tool for a defect nobody can characterise.
- The formatter stays **additive** on typography:
  it inserts the spaces a mark requires and removes nothing.
  That is now a property worth stating rather than an accident.
- The criterion generalises, which is the reason this is a record and not a changelog entry:
  **the formatter's business is breaks.**
  A rule's repair joins its pass only when that repair does not depend on where the lines fall.
  `SEMBR002` is the only rule in the set that meets it.
  `SEMBR001` and `SEMBR004` are repaired by unwrapping rather than by a fix;
  `SEMBR003` is the formatter's purpose; `SEMBR005` is deliberately unrepairable.
- The cost is paid once more in review:
  a future reading of this module will look like a free rule again,
  because the marks are right there.

## Rejected alternatives

- **Keep the rule, drop the fix and the formatter pass — report only.**
  It would still report `1 000 000` as a violation.
  A false positive in a linter a repository runs in CI costs more than the rule returns,
  and the usual answer, turning it off,
  leaves the configuration carrying a line about a rule nobody wanted.
- **Narrow the predicate to a provable subset** — a non-breaking space with no mark,
  digit, abbreviation or `°` on either side.
  Each exception is a guess about a language, the list has no end,
  and the failure mode of the guesses is the destructive one.
  A rule whose correctness rests on an exception list is below the bar the rest of the rules meet.
- **Keep the rule and leave the formatter out of it.**
  It halves the damage and keeps the false positives,
  and it breaks the property the extraction bought:
  that a document the formatter has written satisfies the rules the package ships.
- **Teach the formatter French typography properly** — units, numerals, civilities, dashes —
  so the complement becomes sound.
  That is a typography engine, not a line-break tool,
  and it is the opposite of the package's stated scope:
  what a machine can decide *around* the break.
