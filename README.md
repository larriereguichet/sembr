# sembr

Semantic line breaks: the practice, and the hosts that enforce it.

A line breaks where the meaning turns — after a sentence, after a clause —
rather than where a column runs out.
[sembr.org](https://sembr.org) is the specification.

This repository holds three packages, and the split is the point:
deciding *where a line may break* has nothing to do with the notation the prose is written in,
so it is one package and every notation is another.

| Package | What it is |
| --- | --- |
| [`@larriereguichet/sembr-core`](packages/sembr-core) | the geometry: sentences, clauses, columns, and no notation at all |
| [`markdownlint-rule-sembr`](packages/markdownlint-rule-sembr) | the Markdown host: five markdownlint rules, `sembr-format`, `sembr-report` |
| [`@larriereguichet/sembr-comments`](packages/sembr-comments) | code comments: the dialect, the reflow, and `sembr-comments-format` |

Start at [`packages/markdownlint-rule-sembr`](packages/markdownlint-rule-sembr),
which is the published package and carries the commands, the rules and the traps.

## The seam

A host supplies a `Dialect` — seven answers,
listed in [`geometry.ts`](packages/sembr-core/src/geometry.ts) — and gets the wrapping for free.
Markdown's answers know about blockquote markers and emphasis spans;
a code comment's know about `*` continuation markers and `@param`.
Neither is in the core.

That claim is testable rather than asserted:
[`sembr-comments`](packages/sembr-comments/src/dialect.test.ts)
runs the core's own engine over a dialect that is not Markdown,
and each of its tests fails when the dialect answer it pins is wrong.

## The gauges

```sh
pnpm install
pnpm test   # vitest, every package
pnpm lint   # tsc, then biome, then markdownlint over this repository's own Markdown
```

The Markdown host's own output is frozen as 24 golden files —
six fixtures by two doctrines at two widths —
so a change that moves a single byte of formatter output says so.
