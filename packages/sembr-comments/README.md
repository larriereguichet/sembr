# @larriereguichet/sembr-comments

Semantic line breaks inside code comments.

`sembr-comments-format` reflows the prose of every block comment in a TypeScript or JavaScript file.
A line then ends after a sentence, or after a clause when the sentence is long.
The wrapping comes from `@larriereguichet/sembr-core`;
this package adds what is specific to a comment.

It is a `0.x`: the reflow of block comments and the bin are stable,
and the options will still change.

## Install

```sh
pnpm add -D @larriereguichet/sembr-comments
```

`typescript` is a required peer dependency, in the `^5` range.
The bin finds the comments with TypeScript's parser and fails at start-up without it.

## Run it

```sh
pnpm exec sembr-comments-format --width 100 'src/**/*.ts'
pnpm exec sembr-comments-format --check --width 100 'src/**/*.ts'
```

| Flag | Effect |
| --- | --- |
| `--width N` | the column a line aims at; 100 when omitted |
| `--check` | writes nothing, and exits 1 if a file would change |
| `--help` | prints the usage |

The bin prints one line per file:

```text
src/docblock.ts: 12 comments, 135 → 138 lines, 0 → 0 over 100
```

The last two numbers are the comment lines longer than the width, before and after.
A line stays long when the sentence has no place to break that the conventions accept.
Rewrite that sentence by hand.

## What it guarantees

- The words never change.
  Only the line breaks move.
  The bin compares the words of the whole file before and after.
  When they differ, it leaves the file as it was and exits 1.
- Code is never touched.
  The text between two comments is copied as it is.
- A line that is not plain prose is copied as it is.
  That covers a `@param` or any other block tag, a list, a table row, a quote, a heading,
  and the contents of a fenced block.
- A code span is never split, nor an inline tag such as `{@link Foo}`.
  An emphasis run is split at a space only when it cannot fit on a line.
- A `@tag` never starts a line of prose, where it would become a block tag.

## What it leaves alone

- A comment of one or two lines.
- The first and last line of a block comment.
- Line comments.
  A run of `//` lines is not reflowed yet.

## Use it with a formatter

Run it beside your formatter, in either order.
Biome 2.5.14 leaves a reflowed file byte-identical.
Prettier keeps the text of a comment as written, so the same is expected; it has not been measured.

No linter hosts this as a rule today.
Biome's `plugins` accept GritQL patterns only, and Prettier does not rewrite comment text.
ESLint could host a rule with a fixer; none is written.

## API

```ts
import { reflowComments, reflowDocblock } from '@larriereguichet/sembr-comments/docblock';
import { commentRanges } from '@larriereguichet/sembr-comments/sources';

const reflowed = reflowComments(source, commentRanges(source), { width: 100 });
```

- `commentRanges(source)` returns the span of every comment, found with TypeScript's parser.
  A pattern cannot do this: a regex literal such as `/ab//cd/` looks like it holds a line comment.
- `reflowComments(source, ranges, options)` reflows the comments at those spans.
- `reflowDocblock(text, options)` reflows one block comment, given with its delimiters.

`typescript@7` is not supported.
It publishes its compiler API under `unstable/`.

## Not done yet

- Reading the width from the repository's configuration, such as Biome's `formatter.lineWidth`.
- Line comments.
- A report that counts what a reflow would change, without writing.
