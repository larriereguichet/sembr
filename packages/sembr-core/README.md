# @larriereguichet/sembr-core

Semantic line breaks, as geometry: where a line may break, in no particular notation.

This package knows sentences, clauses and columns.
It does not know Markdown, or TypeScript comments, or anything else that carries prose —
every notation-specific answer arrives as a `Dialect`,
which is the whole of its API surface besides the wrapping itself.

It exists because that distinction is real.
Deciding to break after `MERCHANTABILITY,` rather than after `PURPOSE AND`,
refusing a line that would open on a `»`, repairing a stranded tail,
keeping a packed group inside the ceiling: none of it changes when the notation does.
What changes is six or seven answers, and they belong to the host.

## The four modules

| Subpath | What it answers |
| --- | --- |
| `./geometry` | where a line may break: `engine`, the `Dialect` contract, `Settings`, `overLong` |
| `./sentences` | where a sentence ends and where a clause turns, abbreviations included |
| `./spacing` | French typography: the non-breaking spaces a mark takes, and the view that reading needs |
| `./styles` | the two doctrines — one sentence per line, or breaks only where one is needed |

There is no barrel and no default export.
Each import names the layer it reaches for,
which is also how a reader sees that nothing here depends on anything above it.

## Writing a dialect

`engine(dialect, settings)` returns the wrapping and the packing,
bound to one notation and one document's settings.
The seven answers a `Dialect` owes are documented one by one in
[`src/geometry.ts`](src/geometry.ts); five of them the engine calls itself,
and two are for the host's own driver.

A worked example that is not Markdown lives in `@larriereguichet/sembr-comments`,
whose dialect is about ninety lines and whose tests run this package's engine over it.

## Status

`0.1.0`, extracted from `markdownlint-rule-sembr@0.4.0`, where it had been the `prose/` layer.
It is a package rather than something inlined because nothing here bundles:
the host resolves it by name at run time, so it has to exist on the registry.

**What is published is JavaScript.**
Node refuses to strip types for any file under `node_modules` — by policy, not by version —
so `prepack` compiles `src/` to `dist/` with `tsc`,
and the published entry points name that output, types beside it.
Inside the workspace the entry points are the TypeScript itself,
so the tests and the lint read the sources rather than a build.
