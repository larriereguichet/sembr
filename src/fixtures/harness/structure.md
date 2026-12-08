---
title: Invented, for the structures prose alone does not have
widths: [60, 100]
---

<!--
Invented apparatus, not a reference text, and **not a copy of this package's README** —
which it was, for one week, and which was wrong twice over.

A golden over a copy of a live document drifts from it in silence, and the copy had to be
read as a fixture by anyone running the report over `src/fixtures/*.md`. It also cost 519
lines to carry what fifty say.

What it holds is what the four prose fixtures do not: front matter, headings at three
levels, a table, fenced blocks including one holding a fence of the other kind, nested
lists with wrapped continuations, inline and reference links, a blockquote, an alert
marker, inline HTML, and code spans. The formatter has to walk all of it and change none
of it.

It also carries, **on purpose**, the lines the formatter cannot shorten: three long
emphasis spans and two long links. Those are the residue the golden harness counts, and
the number the emphasis work has to drive down — inherited from a copied document it would
have vanished the day the copy did.

**Why this is not merged with `short.md`:** they measure orthogonal axes, and the numbers
say so. Packing moves `short.md` by 23 lines at a width of 100 and 25 at 60; it moves this
file by **0 at either width**. So this one goes quiet unless the furniture or the residue
changes, and that is what lets a reviewer read which of the two moved. Merged, one set of
golden files would stir for two unrelated reasons.

The price of keeping the grid uniform is visible here: this file's two packed goldens are
byte-identical to its unpacked ones. Two files of no signal, kept rather than giving each
fixture its own list of runs.
-->

# A document with furniture

Prose first, so that the blocks below are surrounded rather than alone. A paragraph wraps,
a sentence ends, and the reflow decides where.

## A table, which is copied through untouched

| Construct | Reflowed | Why |
| --- | --- | --- |
| paragraph | yes | it is prose |
| table | no | a row is not a paragraph |
| fence | no | its contents are not prose |

## Fenced blocks

```sh
npx sembr-format README.md
```

A fence of one kind holding a fence of another is the case a hand-written tracker
desynchronises on:

````markdown
```sh
echo "still inside the outer fence"
```
````

## Lists, with continuations

1. A numbered item whose text is long enough to wrap under a narrow width, so that its
   continuation arrives indented and must not read as indented code.
2. A second item.
   - A nested bullet, also long enough to wrap when the width is narrow, which is the line
     a four-space rule used to exempt by mistake.
   - A short one.

## Links of both kinds

An inline [link to the specification](https://sembr.org) sits inside prose, and so does a
[reference one][spec], whose key lives below. This one cannot be shortened at any width:
[the long canonical URL of this package's own forge](https://codeberg.org/lutangar/markdownlint-rule-sembr).

And neither can [the tracker it keeps there](https://codeberg.org/lutangar/markdownlint-rule-sembr/issues).

[spec]: https://sembr.org

## A quotation and an alert

> A quoted paragraph is prose, and the marker repeats on every line it is wrapped onto.

> [!NOTE]
> An alert marker must stay alone on its line, or the alert stops being one.

## Inline HTML and code spans

A tag with attributes, <span data-kind="atom">like this one</span>, is one atom, and so is
a `code span : with a colon inside it`.

### Three lines the formatter cannot shorten

**This whole sentence is one emphasis span, and no width can break it while a span is an atom.**

*This one is italic rather than bold, and is just as unbreakable for the same reason.*

**A third, so that the counter the harness keeps has somewhere to fall from.**
