# ADR-0001 — A rule does not take the complement of a sound reading

Status: PROPOSED (2026-12-08)

Related: [`packages/sembr-core/src/spacing.ts`](../../packages/sembr-core/src/spacing.ts),
the rule table in
[`packages/markdownlint-rule-sembr/README.md`](../../packages/markdownlint-rule-sembr/README.md).

## Context

`SEMBR002` reports an ordinary space where French typography requires a non-breaking one.
Its list of marks lives in `spacing.ts`, in `sembr-core`, so that the formatter can use it too.

With that list in hand, the inverse rule took a dozen lines:
report a non-breaking space that no mark requires.
It shipped as `SEMBR006`, with a fix, and the formatter applied the fix.

The two rules do not ask the same thing of the list.

- `SEMBR002` needs the list to be *sound*: every space it flags is wrong.
  A mark missing from the list costs nothing.
- `SEMBR006` needs the list to be *complete*: every space it does not know must be wrong.
  A mark missing from the list becomes a false report, and the fix removes a correct space.

French typography requires a non-breaking space in places this package does not model.
Five such cases were run through `sembr-format` at a ceiling of 100. All five were rewritten,
and the rendered output was identical each time:

| source | after the reflow |
| --- | --- |
| `1 000 000` with U+202F | `1 000 000` with ordinary spaces |
| `10 km` with U+00A0 | `10 km` |
| `M. Dupont` with U+00A0 | `M. Dupont` |
| `n° 5` with U+00A0 | `n° 5` |
| `dit — et c'est net` with U+00A0 | `dit — et c'est net` |

U+202F is the standard French group separator.
A non-breaking space before a unit symbol, after `M.` and after `n°` is a textbook case.
The list of such cases has no end.

Two facts make it worse.

- The render check cannot see the damage.
  `render` collapses runs of `\s`, and `\s` matches U+00A0 and U+202F as it matches a space.
  So the check that enforces item 2 of the specification reports nothing here.
- The corpus of the author proves nothing.
  Its 42 documents hold no non-breaking space of any kind.

## Decision

No rule in this package reports the complement of a reading that was built to be sound.

`SEMBR006` is withdrawn and its number is retired.
The next rule is `SEMBR007`.
markdownlint does the same: nine of its 49 built-in numbers are retired, not reused.
A number that was published must not come back with another meaning.

The shared module stays.
`spacing.ts` holds the one list of marks, `SEMBR002` builds its fix from it,
and `sembr-format` applies the same substitution.

## Consequences

- This package does not report a non-breaking space pasted from a word processor or a web page.
  To find them, use `grep -P '\xa0|\x{202f}'`.
- On typography, the formatter only adds: it inserts the spaces a mark requires and removes none.
- The criterion extends to every rule.
  The formatter applies the repair of a rule only when that repair does not
  depend on where the lines fall.
  `SEMBR002` is the only rule that qualifies.
  Unwrapping repairs `SEMBR001` and `SEMBR004`, the reflow is `SEMBR003`,
  and `SEMBR005` has no repair.
- The inverse rule will look free again to the next reader of `spacing.ts`.
  This record is the answer.

## Rejected alternatives

- Keep the rule as a report, with no fix and no formatter pass.
  It still reports `1 000 000`.
  A false positive in CI costs more than the rule gives,
  and turning the rule off leaves a line of configuration about a rule nobody wanted.
- Narrow the rule to a non-breaking space with no mark, digit, abbreviation or `°` beside it.
  Each exception is a guess about a language, and the list has no end.
  When a guess is wrong, the fix destroys a correct space.
- Keep the rule and leave the formatter out.
  The false positives remain.
  And a document written by the formatter no longer satisfies every rule the package ships.
- Teach the formatter French typography: units, numerals, civilities and dashes.
  That is a typography engine.
  The scope of this package is what a machine can decide around a break.
