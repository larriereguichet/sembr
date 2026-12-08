<!--
Invented prose, written for one property the other fixtures do not have: **short adjacent
sentences**.

The two doctrines differ only where a group can form, and a group needs sentences short
enough to share a line. All four reference texts are long-sentence prose, so measured over
them `semantic-breaks-only` changed **five lines at a width of 100, all of them in
`corpus.md`, and nothing at all at 60** — counted index-wise, line against line, over the
committed goldens. An axis with next to no signal, and both of this package's recorded
packing failures out of reach: a group that came out at 124 columns under a ceiling of 120,
and `wrap`'s bail-out coming out at 98 columns under a width of 60.

So the sentences below are two or three clauses each, with clause punctuation for
`latestCut` to find, and one long enough that a group holding it must overrun and be broken
rather than packed. English, so that `SEMBR002` is structurally silent and this fixture
measures the geometry alone.
-->

# A short note

The tool reads a file. It writes the same file. Nothing else moves.

A break is cheap. A wrong break is not, because the reader pays for it twice: once in the
sentence that reads wrong, and once more in the diff that follows.

Width is a bound, not a target. Meaning picks the place. The column only ever asks whether
a break is needed at all, and that question has a yes and a no.

- A clause ends. The next one begins. The list item is prose too.
- Two short items pack. One long item does not, and the one above is deliberately long
  enough to prove it under any ceiling this package ships with or any narrower one a test
  might choose.

> A quoted sentence is short. So is the one after it. The marker repeats on every line.
