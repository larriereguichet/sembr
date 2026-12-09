# @larriereguichet/sembr-comments

Semantic line breaks inside code comments.
This package holds the **dialect** — what a docblock's prose is,
where its continuation marker sits, what must never be split — and nothing else yet.
The wrapping is `@larriereguichet/sembr-core`, unchanged and unaware of comments.

Private and unpublished: the dialect is here and tested, the host adapters are not written.

## What works today

`reflowDocblock(text)` reflows the prose of one block comment,
and `reflowComments(source, ranges)` does it over a whole file given where the comments are.
The wrapping is the core's, unchanged:
`src/dialect.test.ts` runs its engine over this dialect and asserts a clause boundary takes the
break, a `;` never opens a line, an inline tag and a code span are never split,
and a `@param` is never left at the start of a line.

**A comment has no render to check against**, which is how the Markdown side proves an edit safe,
so two invariants stand in its place and `src/docblock.test.ts` asserts both over this
package's own sources at four widths:

- the words never change — only where the line breaks and the marker carrying it;
- a line that is not plain prose is byte-identical.

The second is a refusal, not a cleverness: a docblock renders as Markdown,
this module has no block model for it,
so it reflows runs of plainly prose lines and stops at the first line that is not.
A `@param`, a list, a table row, a quote, a heading and a fence's contents are all copied through.
A list left long is a blemish; a list joined onto one line reads differently.

Every one of those guards was checked by breaking it:
disabling the prose refusal fails seven tests,
disabling the fence tracking fails exactly one, dropping a single word from a run fails five.

**Measured on this repository's own eleven source files**, at width 100:
mid-line sentence ends in docblock prose go from **111 to 15**,
and lines over 100 columns from **0 to 0** — this code is already inside the ceiling,
so length is not what the tool is for here.
The figure comes from a probe, not from a command the repository can run,
because the piece below is missing.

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

- **A lexer, which is the one thing standing between this and a bin.**
  Finding a comment in a source file is not a regex: `/` is ambiguous,
  and a `/**` inside a template literal is not a comment at all —
  a template literal is the only string that may carry a raw newline,
  so "a `/*` at the start of a line" is safe everywhere else and unsafe there.
  Three candidates, none free: `typescript@7`'s API,
  which its own package exports under `unstable/` and labels so; a second,
  older `typescript` for the parser alone; or `oxc-parser`,
  which returns comment spans directly and is Rust.
  The reflow takes the ranges as an argument precisely so this stays one function.
- The **order**, from the Markdown side's own history: fixer, then reporter, then gate.
  The fixer is what a repository runs; the reporter is what tells it how much there is to do;
  the gate is last because a measure turned into a gate on day one blocks a push over a blemish.
- The **masking helper**, which both dialects now write out:
  the private-use placeholders and their round trip are the same mechanism in two files.
  It belongs in the core, and the Markdown dialect's positional backreference —
  the trap this one avoids with a named group — goes with it.
