<!--
  Real prose, not invented examples: excerpts from the author's own practices
  library, the corpus these rules were first run against. An invented sentence
  agrees with the rule that produced it; this does not.

  English only. The French half is `corpus.fr.md`, and one language per file is
  what lets `SEMBR002` be asserted absent here: the ordinary space it reports
  before a `;` or a `:` does not occur in English prose.

  The header is an HTML comment because the rules skip an `htmlFlow` block
  whole, so no rule counts the prose explaining the fixture. Written as plain
  prose it would be counted with it.
-->

# Corpus

## Wrapped at a column

An interface is accessible when it works **by keyboard, by screen reader, and in any
condition** — low vision, no mouse, reduced motion, a small screen. Built in from the
start, it's cheap; retrofitted, it's a rewrite. The spine: **use the platform's semantics**,
reach for overrides only when they run out, and **verify with the real tools**.

Good code minimises the need for comments. It does not eliminate it. A comment earns
its place by recording **a decision that could have gone another way**; it fails when
it paraphrases the line below it.
