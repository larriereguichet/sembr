/**
 * The dialect of code comments: what `@larriereguichet/sembr-core` must know to reflow a docblock.
 *
 * A docblock is prose behind a continuation marker.
 * The core finds the sentences and the clauses and wraps the lines.
 * This file tells it what a comment may not split and what may not open a line.
 *
 * It depends on no linter.
 * A host adapter finds the comments and passes their lines here.
 */

import type { Dialect, Masked } from '@larriereguichet/sembr-core/geometry';
import { blind } from '@larriereguichet/sembr-core/geometry';
import type { Span } from '@larriereguichet/sembr-core/sentences';

/**
 * The continuation marker: the indent, the `*` of a docblock line, and the space after it.
 * `contentStart` uses it to find the first character of the prose.
 */
const CONTINUATION = /^\s*\*?[ \t]*/;

/**
 * The spans the core must not read as prose:
 *
 * - a code span, because it is code;
 * - an inline tag such as `{@link Foo}`, which stops resolving when it is broken across lines;
 * - an emphasis run, because editors render a docblock as Markdown.
 *
 * The backreference is named.
 * A positional `\1` would point at the wrong group as soon as `NOT_TYPOGRAPHY` composes this
 * source into a larger alternation.
 */
const ATOM = /(?<fence>`+)[\s\S]*?\k<fence>(?!`)|\{@[^}]*\}|\*\*[^*]+\*\*|(?<![\w*])\*[^*\n]+\*(?![\w*])/g;

/**
 * What the typography substitution must not touch: every `ATOM`, and the name of a block tag.
 * A French space before a `:` does not belong inside `@param`.
 */
const NOT_TYPOGRAPHY = new RegExp(`${ATOM.source}|${CONTINUATION.source}@\\w+`, 'g');

/**
 * Matches a token that changes the structure of the comment when it starts a line:
 *
 * - a lone `*`, which reads as a continuation marker;
 * - the closing delimiter, which ends the block;
 * - a `@tag`, which becomes a block tag;
 * - a Markdown list, heading, quote or fence marker, because the prose renders as Markdown.
 *
 * A comment has no escape for a `@tag`.
 * So the core glues each of these tokens to the word before it.
 */
const OPENS_BLOCK = /^(?:\*+\/?|@\w+|[-+*]|=+|\d{1,9}[.)]|#{1,6}|>+|`{3,}|~{3,})$/;

/**
 * Matches the `ATOM` spans that are molecules: an emphasis run, which may be split at its spaces.
 * A code span and an inline tag are atoms.
 * No line may end inside one.
 */
const EMPHASIS = /^(?:\*\*[^*]+\*\*|\*[^*\n]+\*)$/;

// Private-use delimiters around the index.
// A bare index would be confused with a number in the prose, such as the `12` of `12 mois`.
const OPEN = '\uE000';
const CLOSE = '\uE001';
const PLACEHOLDER = new RegExp(`${OPEN}(\\d+)${CLOSE}`, 'g');

/**
 * Hides every `ATOM` span behind a placeholder, so that the sentence splitter reads prose only.
 * Without it, the `!` of `a !== b` would end a sentence.
 *
 * The spans do not nest, so one pass hides them and `restore` gives them back in one pass.
 */
function mask(text: string): { masked: string; view: Masked } {
  const kept: string[] = [];
  const molecules = new Set<number>();
  const masked = text.replace(ATOM, (span) => {
    const index = kept.push(span) - 1;
    if (EMPHASIS.test(span)) molecules.add(index);
    return `${OPEN}${index}${CLOSE}`;
  });
  /**
   * Returns the words of a token that holds one emphasis run with a space in it.
   * Returns `undefined` for any other token, and the core then moves the token whole.
   *
   * The delimiters stay on the first and last word, so no break lands against one.
   * Punctuation around the run stays on the word it touches.
   * Empty pieces are dropped, or two spaces inside a run would end a line with whitespace.
   */
  const pieces = (token: string): string[] | undefined => {
    const found = [...token.matchAll(PLACEHOLDER)];
    if (found.length !== 1) return undefined;
    const [match] = found;
    const index = Number(match[1]);
    const span = kept[index];
    if (!molecules.has(index) || !span.includes(' ')) return undefined;
    const words = span.split(' ').filter((word) => word !== '');
    words[0] = token.slice(0, match.index) + words[0];
    words[words.length - 1] += token.slice(match.index + match[0].length);
    return words;
  };
  return {
    masked,
    view: { restore: (t) => t.replace(PLACEHOLDER, (_, i) => kept[Number(i)]), pieces },
  };
}

/**
 * The comment dialect, as the object a host adapter passes to the core.
 *
 * `escapeLead` is the identity because a comment has no escape for a `@tag`.
 * `opensBlock` covers the same hazard by gluing the token to the word before it.
 *
 * `unbreakable` is empty because `hideVerbatim` already blanks every emphasis run,
 * so no sentence end can be found inside one.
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
