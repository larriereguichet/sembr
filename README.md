# sembr

Semantic line breaks: tools that check them and apply them.

A line ends where the meaning turns: after a sentence, or after a clause in a long sentence.
It does not end where a column runs out.
[sembr.org](https://sembr.org) is the specification.

This repository holds three packages.

| Package | What it is |
| --- | --- |
| [`markdownlint-rule-sembr`](packages/markdownlint-rule-sembr) | for Markdown: five markdownlint rules, `sembr-format` and `sembr-report` |
| [`@larriereguichet/sembr-comments`](packages/sembr-comments) | for code comments: `sembr-comments-format` |
| [`@larriereguichet/sembr-core`](packages/sembr-core) | the engine both use: sentences, clauses and line width |

Start with [`markdownlint-rule-sembr`](packages/markdownlint-rule-sembr).
Its README has the commands, the rules and the traps.

## How the packages fit

The core decides where a line may break.
It knows no notation.
Each of the other two packages gives it a `Dialect`: seven answers about its notation,
listed in [`geometry.ts`](packages/sembr-core/src/geometry.ts).
The Markdown dialect knows blockquote markers and emphasis spans.
The comment dialect knows the `*` at the start of a docblock line, and `@param`.

## Work on it

```sh
pnpm install
pnpm test   # vitest, every package
pnpm lint   # tsc, then biome, then markdownlint over the Markdown of this repository
```

The output of `sembr-format` is pinned by 24 golden files: six fixtures, two styles, two widths.
A change that moves one byte of that output fails a test.
