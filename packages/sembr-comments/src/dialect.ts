/**
 * Code comments, as the geometry needs to know them — the second notation, and the proof
 * that the first one was not load-bearing.
 *
 * A docblock is prose behind a continuation marker. The sentences, the clauses, the marks
 * that may not open a line, the stranded-tail repair, the whole of the wrapping: all of it
 * is `@larriereguichet/sembr-core`, unchanged and unaware. What differs is this file, and
 * it is short — which is the claim the split was made to be able to test.
 *
 * **It answers to no linter.** A host adapter turns a comment range into lines and hands
 * them here; this file knows nothing of ESLint, Biome, Prettier or markdownlint. See the
 * README for which of those can host a rule today and which cannot.
 */

import type { Dialect, Masked } from '@larriereguichet/sembr-core/geometry';
import { blind } from '@larriereguichet/sembr-core/geometry';
import type { Span } from '@larriereguichet/sembr-core/sentences';

/**
 * The continuation marker: the indent, the `*` a docblock line carries, the space after
 * it. What reads this is the orphan check, which asks what the first character of the
 * *prose* is and would otherwise find the `*`.
 */
const CONTINUATION = /^\s*\*?[ \t]*/;

/**
 * What must never be split, and in a comment the list is short but sharper than Markdown's.
 *
 * A code span, because it is code. A `{@link Foo}` or `{@inheritDoc}`, because an inline
 * tag broken across lines stops resolving. An emphasis run, because a docblock renders as
 * Markdown in every editor that shows one.
 *
 * **An emphasis run is an atom here, where Markdown makes it a molecule.** Markdown can
 * split one at an internal space because `emphasisSpans` reads micromark's own tokens and
 * says exactly where the span is; nothing here parses, so a split inside a run could strand
 * a delimiter. The cost is a long line now and then, which is the safe direction.
 */
// The backreference is **named**, not positional, so composing this source into a larger
// alternation below cannot silently rebind it — the trap the Markdown dialect's `\1` sets
// for anyone who prepends an alternative to it.
const ATOM = /(?<fence>`+)[\s\S]*?\k<fence>(?!`)|\{@[^}]*\}|\*\*[^*]+\*\*|(?<![\w*])\*[^*\n]+\*(?![\w*])/g;

/**
 * What the typography substitution must not read: the atoms, plus a block tag's name.
 * `@param` and `@returns` are not prose, and a French document's space before a `:` has no
 * business inside one.
 */
const NOT_TYPOGRAPHY = new RegExp(`${ATOM.source}|${CONTINUATION.source}@\\w+`, 'g');

/**
 * A token that must not be left at the start of a line, because there it stops being
 * prose.
 *
 * A lone `*` opens a continuation and the comment's own closing delimiter ends the block,
 * so either one alone on a line rewrites the block's own structure — and this very
 * docblock proved the point, having terminated itself on the first attempt at writing that
 * delimiter down. `@param` becomes a block tag, the hazard with no escape, which is why
 * gluing and not escaping is this dialect's answer to everything. The rest are Markdown's
 * list, heading, quote and fence markers, a docblock's prose being rendered as Markdown.
 */
const OPENS_BLOCK = /^(?:\*+\/?|@\w+|[-+*]|=+|\d{1,9}[.)]|#{1,6}|>+|`{3,}|~{3,})$/;

// The same private-use delimiters the Markdown dialect uses, for the same reason: a bare
// index would be indistinguishable from a number, and `12 mois` would restore as whatever
// atom happened to be twelfth.
const OPEN = '\uE000';
const CLOSE = '\uE001';
const PLACEHOLDER = new RegExp(`${OPEN}(\\d+)${CLOSE}`, 'g');

/**
 * Hide every atom behind a placeholder, so the sentence splitter reads prose and nothing
 * else — `!` in `overdueMinors !== 0` is a sentence end to it.
 *
 * **No molecules, so no fixpoint and no `pieces`.** Markdown's masking nests — an emphasis
 * run inside a link, masked twice, unwound in a loop — because it may split a run into
 * words. Here every atom is whole and the atoms do not nest, so one pass hides them and one
 * pass gives them back. `pieces` answers `undefined` always, which is the geometry's
 * instruction to move the token to the next line rather than break it.
 */
function mask(text: string): { masked: string; view: Masked } {
  const kept: string[] = [];
  const masked = text.replace(ATOM, (span) => `${OPEN}${kept.push(span) - 1}${CLOSE}`);
  return {
    masked,
    view: {
      restore: (t) => t.replace(PLACEHOLDER, (_, i) => kept[Number(i)]),
      pieces: () => undefined,
    },
  };
}

/**
 * The comment dialect, as one object: what a host adapter hands the core.
 *
 * `escapeLead` is the identity, and that is a decision rather than a gap. Markdown escapes
 * a stray `#` with a backslash; a comment has no escape for `@param`, the one lead that
 * really changes meaning — so `opensBlock` glues every hazard back onto the word before it
 * and nothing is ever left needing an escape. One mechanism instead of two.
 *
 * `unbreakable` is empty for the reason `ATOM` states: an emphasis run is already an atom
 * here, so no span needs protecting from a sentence boundary falling inside it.
 */
export const comments: Dialect = {
  mask,
  opensBlock: (token) => OPENS_BLOCK.test(token),
  escapeLead: (body) => body,
  hideVerbatim: blind(ATOM),
  hideTypography: blind(NOT_TYPOGRAPHY),
  contentStart: (line) => CONTINUATION.exec(line)?.[0].length ?? 0,
  unbreakable: (): Span[] => [],
};
