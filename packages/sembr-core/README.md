# @larriereguichet/sembr-core

The engine of semantic line breaks: it decides where a line of prose may break.

It knows sentences, clauses and line width.
It knows no notation: not Markdown, not code comments.
A host package describes its notation in a `Dialect`, and the engine does the wrapping.

Two hosts use it: [`markdownlint-rule-sembr`](../markdownlint-rule-sembr)
for Markdown and [`@larriereguichet/sembr-comments`](../sembr-comments) for code comments.
Install one of those unless you are writing a host of your own.

## Modules

| Subpath | What it holds |
| --- | --- |
| `./geometry` | `engine`, the `Dialect` contract, `Settings` and `settle` |
| `./sentences` | where a sentence ends and where a clause ends, abbreviations included |
| `./spacing` | French typography: the non-breaking space each mark takes |
| `./styles` | the two styles: a break after every sentence, or a break only where one is needed |

The package has no root export. Import each module by its subpath.

## Write a dialect

```ts
import { engine, settle } from '@larriereguichet/sembr-core/geometry';

const { lines } = engine(dialect, settle({ width: 100 }));
const wrapped = lines(text, firstPrefix, continuationPrefix);
```

A `Dialect` has seven members. [`src/geometry.ts`](src/geometry.ts) documents each one.
The dialect of `@larriereguichet/sembr-comments` is a short, complete example.

## Status

`0.2.0`. The code comes from `markdownlint-rule-sembr@0.4.0`.

The published package is JavaScript with type declarations, compiled by `tsc` at `prepack`.
Node does not strip types from a file under `node_modules`, so the TypeScript sources cannot ship.
Inside this workspace, the entry points are the TypeScript sources.
