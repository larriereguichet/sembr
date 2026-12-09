# @larriereguichet/sembr-comments

Semantic line breaks inside code comments.
It holds the **dialect** — what a docblock's prose is, where its continuation marker sits,
what must never be split — the reflow over a file, and the bin that writes it back.
The wrapping itself is `@larriereguichet/sembr-core`, unchanged and unaware of comments.

`0.1.0`, and a `0.x` on purpose: the block-comment reflow and the bin are solid,
the surface will still move — a reporter, line comments,
and the width read from the repository's own configuration are all ahead of it.

**`typescript` is a peer on `^5`, and it is not optional.** The lexing needs a parser;
the install warns if the range is unmet, and the bin fails at import rather than guessing.
A repository whose comments are worth reflowing almost certainly has TypeScript already,
and the one that does not should see the complaint rather than a stack trace.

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

**Measured one way on both sides, over all 31 source files**, at width 100,
before and after applying it: mid-line sentence ends in comment prose go from **394 to 125**,
and comment lines over 100 columns from **0 to 0**.

Two earlier figures in this file were wrong and are worth the warning.
111 → 15 compared 11 files found by a regex against 17 found by the parser.
197 → 75 was honest arithmetic over a population the glob had silently halved:
`packages/*/src/**/*.ts` matches only what sits in a subdirectory of `src/`.
One method on both sides, and the same set of files, or the figure flatters.

The residue of 125 is `wrap` emitting a sentence unbroken when every candidate break is one a rule
would flag — legitimate output, and the reason the bin now prints `A → B over W` on every file.
It is not a count of lines over the ceiling; that one is zero.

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
**Measured for Biome**, 2026-12-09:
this repository's own 17 source files were reflowed by the bin,
and `biome format` then left every one of them byte-identical —
so the two can run in either order, and `biome check` accepts the result as already formatted.
Biome 2.5.14 with `@larriereguichet/biome-config`,
which is the configuration the repositories that would use this share.

Prettier is still only an expectation:
it preserves comment text rather than reflowing prose inside it,
so the same should hold, and nobody has run the pair.

## Running it

```sh
pnpm exec sembr-comments-format --width 100 src/**/*.ts
pnpm exec sembr-comments-format --check --width 100 src/**/*.ts
```

`--check` writes nothing and exits 1 if a file would change.
A file is **refused and never written** if the reflow would change its words.
That guard has no test and cannot have one:
the only input that trips it is one the reflow or the lexer gets wrong,
which is a bug to fix rather than a fixture to keep.
The detector behind it is tested; the wiring is not, and the code says so where it sits.

`commentRanges` parses with `typescript`, a **peer** on `^5`, and a regex is why:
`/` opens a literal or divides, and only a parser that knows what came before can tell —
scanned linearly, `/ab//cd/` reads as a slash, a word and a line comment.
The stable parser API is the 5.x line; `typescript@7` is the native port,
whose compiler API its own package publishes under `unstable/`.
Biome cannot supply it either way: its npm package ships a binary, with no `main` and no `exports`.

## What it still owes

- **The width, which is a flag and should be the repository's own.**
  For a repository formatted by Biome the coherent source is `formatter.lineWidth`,
  which means walking `biome.json` and its `extends` the way the Markdown side walks markdownlint's
  files — a second config reader, and the first took two review rounds to get right.
- **Line comments.** Only block comments are reflowed, and a run of `//` lines is prose too.
- The **rest of the order**, from the Markdown side's own history: fixer, then reporter, then gate.
  The fixer is what a repository runs; the reporter is what tells it how much there is to do;
  the gate is last because a measure turned into a gate on day one blocks a push over a blemish.
- The **masking helper**, which both dialects now write out:
  the private-use placeholders and their round trip are the same mechanism in two files.
  It belongs in the core, and the Markdown dialect's positional backreference —
  the trap this one avoids with a named group — goes with it.
