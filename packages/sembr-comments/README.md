# @larriereguichet/sembr-comments

Semantic line breaks inside code comments.
This package holds the **dialect** — what a docblock's prose is,
where its continuation marker sits, what must never be split — and nothing else yet.
The wrapping is `@larriereguichet/sembr-core`, unchanged and unaware of comments.

Private and unpublished: the dialect is here and tested, the host adapters are not written.

## What works today

The core geometry wraps comment prose through this dialect.
`src/dialect.test.ts` asserts it: a clause boundary takes the break, a `;` never opens a line,
an inline tag and a code span are never split,
and a `@param` is never left at the start of a line —
where it would stop being prose and become a block tag.

Each of those tests fails when the dialect answer it pins is wrong.
That was checked by breaking each answer in turn,
which is also the one claim the split into packages was made to be able to test:
the core carries no Markdown assumption.

## Which linter can host it

The dialect answers to no linter.
A host adapter turns a comment range into lines and hands them over.
The three candidates are not equivalent, and only one of them is a rule.

| Host | Shape | State |
| --- | --- | --- |
| ESLint | a custom rule, comments from `SourceCode`, a fixer over a range | writable, and the first one to write |
| Biome | `plugins` takes `.grit` files only — GritQL patterns, no JavaScript rule | not writable; read from the installed 2.5.14 schema, not from the docs |
| Prettier | a plugin defines a parser and a printer for a *language* | wrong shape: it owns the whole file's output, and comment text is one of the few things it keeps verbatim |

So the order is ESLint first, then a bin of this package's own —
which is what serves a repository formatted by Biome or Prettier,
since neither will host a rule for this.
A bin is also what `lint:fix` already expects, the Markdown side being one.

**A formatter that owns the file and a pass that rewrites comments must not disagree.**
Biome and Prettier both preserve comment text rather than reflowing prose inside it,
so a pass that only moves line breaks inside a comment should be stable under either.
That is the reason to believe it works and not a measurement:
it is the first thing the ESLint adapter's test suite owes,
over a file both formatters have already touched.

## What it still owes

- The comment **ranges**, from TypeScript's own scanner: a block comment,
  its `*` continuation markers stripped, reflowed, and written back.
- The **order**, from the Markdown side's own history: fixer, then reporter, then gate.
  The fixer is what a repository runs; the reporter is what tells it how much there is to do;
  the gate is last because a measure turned into a gate on day one blocks a push over a blemish.
- The **masking helper**, which both dialects now write out:
  the private-use placeholders and their round trip are the same mechanism in two files.
  It belongs in the core, and the Markdown dialect's positional backreference —
  the trap this one avoids with a named group — goes with it.
