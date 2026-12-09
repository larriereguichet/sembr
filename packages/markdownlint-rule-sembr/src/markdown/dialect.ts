/**
 * Describes Markdown to the geometry.
 * It is the only file in this package that names Markdown's syntax.
 *
 * `@larriereguichet/sembr-core` wraps prose without knowing its notation.
 * It asks a `Dialect` the questions it cannot answer, and `markdown` is this package's answer.
 *
 * The grammar lives here because a second host, code comments,
 * answers the same questions differently.
 * It must not inherit a `>` quote or a `~~~` fence.
 * The core keeps what holds in any notation: where a sentence ends, where a clause turns,
 * and which marks may not open a line.
 *
 * This file must not import `./document.ts`, whose header gives the reason.
 */

import type { Dialect, Masked } from '@larriereguichet/sembr-core/geometry';
import { blind } from '@larriereguichet/sembr-core/geometry';
import type { Span } from '@larriereguichet/sembr-core/sentences';
import { parse, postprocess, preprocess } from 'micromark';

/**
 * Matches a GitHub/GitLab alert marker, which must stay alone on its line to remain an alert.
 *
 * micromark does not implement that extension and reads `[!NOTE]` as paragraph text.
 * The render check cannot see a broken alert, so a line carrying one is copied through untouched.
 */
export const ALERT = /^\s*(?:>\s*)*\[!\w+\]\s*$/;

/**
 * Matches the blockquote markers and the list bullet that open a line: markup, not prose.
 * The rule and the formatter share it, so both separate markup from prose the same way.
 */
export const LEADING_MARKUP = /^(\s*(?:>\s*)*)((?:[-*+]|\d+[.)])\s+)?/;

/**
 * Matches a hard line break: two or more trailing spaces, or a trailing `\`.
 *
 * The break is the author's, and the rule and the formatter share this definition.
 * The formatter keeps the break: a flow segment ends there.
 * `SEMBR005` must not read such a line as one the column broke.
 * It would report a tell that no reflow can clear, because the reflow preserves the break.
 */
export const HARD_BREAK = / {2,}$|\\$/;

/**
 * Matches an atom: a code span, a link, an image or inline HTML.
 *
 * This module hides two kinds of span.
 *
 * An atom is never split.
 * No line can end inside one and leave the render unchanged.
 *
 * A molecule is an emphasis span.
 * It may be split at its internal spaces, into words and the atoms it contains:
 * `**du gras avec `du code` dedans**` holds one atom.
 * The geometry layer decides whether to split one, and `pieces` in `mask` performs the split.
 * Until then it behaves as an atom, and the sentence splitter reads it as one.
 *
 * The molecules come from `emphasisSpans`, which reads micromark's tokens.
 *
 * A code span is a backtick run closed by the next run of the same length,
 * so ``a `b` c`` is one atom.
 * The comment form comes before the declaration form,
 * which would otherwise end `<!-- a > b -->` at its first `>`.
 *
 * A tag runs to its `>`, attributes included.
 * Otherwise a break could fall inside the value of `<span data-x="a : b">`,
 * and the typography reading could write into it.
 * The form requires a letter or a `/` after `<`, so it does not match `a < b`.
 * `render` cannot catch a change inside an attribute value, because it collapses whitespace.
 */
const ATOM = /(`+)[\s\S]*?\1(?!`)|!?\[[^\]]*\]\([^)]*\)|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![\s\S]*?>|<[a-zA-Z/][^>]*>/g;

/**
 * Matches what the typography reading must not see.
 * It is not the same set as `ATOM`.
 *
 * `ATOM` hides a whole `[text](url)`, because a break must not fall inside it.
 * `SEMBR002` masks only `resource`, the `(destination)` half.
 * A link's text is prose: a sentence can end in it, and the rule reports a mark there.
 * So this pattern hides the destination alone,
 * or the formatter would leave marks that its own rule still reports.
 * The image form is kept whole and comes before the destination form:
 * the rule does not read an image's alt text as prose either.
 *
 * `][key]` is hidden too.
 * A full reference states its key in that second bracket, and the rule masks it as `reference`.
 * A non-breaking space written into a key stops the label matching its definition.
 *
 * A shortcut `[key]` is not hidden, because no regex tells it from bracketed prose.
 * A substitution inside one changes the render, so `sembr-format` refuses the file.
 *
 * The tag form runs to its `>`, as in `ATOM`.
 * `SEMBR002` masks `htmlText` whole and reports nothing inside a tag,
 * so an attribute value must be hidden from this reading as well.
 */
const NOT_TYPOGRAPHY =
  /(`+)[\s\S]*?\1(?!`)|!\[[^\]]*\]\([^)]*\)|\]\([^)]*\)|\]\[[^\]]*\]|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![\s\S]*?>|<[a-zA-Z/][^>]*>/g;

/**
 * Matches a code span.
 * `hideVerbatim` masks it to the same length, so column offsets survive.
 * The rule masks it the same way in `proseLines`.
 * Emphasis is left literal, as the rule leaves it.
 */
const CODE_SPAN = /(`+)[\s\S]*?\1(?!`)/g;

/**
 * Matches a token that is a whole block marker: a bullet `- + *`, a run of `=`, a `>` quote,
 * a `#` heading, an ordinal `1.`, or a fence of three backticks or `~~~`.
 *
 * Moved to a line start, such a token would open that block and change the render.
 * It is glued back inline, not escaped:
 * `1\.` would read to the sentence splitter as its own sentence.
 *
 * A run of `=` is listed because it underlines the line above it,
 * which then renders as a level-one heading.
 */
const BLOCK_MARKER = /^(?:[-+*]|=+|>+|#{1,6}|\d{1,9}[.)]|`{3,}|~{3,})$/;

// The placeholder delimiters are private-use characters.
// A bare index would be indistinguishable from a number,
// and `12 mois` would restore as atom number 12.
const OPEN = '\uE000';
const CLOSE = '\uE001';
const PLACEHOLDER = new RegExp(`${OPEN}(\\d+)${CLOSE}`, 'g');

/**
 * Returns the `[start, end)` offsets of every outermost emphasis and strong span in `text`.
 *
 * The spans come from micromark's event stream, the parser the lint rule already uses.
 * A parse is not a delimiter count: `5 * 3` carries no span, `*Attention*` carries one,
 * and `config_prod` is a word.
 */
export function emphasisSpans(text: string): Span[] {
  // A leading run of four or more spaces parses as an indented code block
  // and would hide the emphasis. A wrapped list continuation arrives indented,
  // so parse from the first non-space and shift the offsets back.
  const indent = text.length - text.trimStart().length;
  const written = parse()
    .document()
    .write(preprocess()(text.slice(indent), undefined, true));
  const events = postprocess(written);
  const spans: Span[] = [];
  for (const [kind, token] of events) {
    if (kind === 'enter' && (token.type === 'emphasis' || token.type === 'strong')) {
      spans.push([token.start.offset + indent, token.end.offset + indent]);
    }
  }
  // Outermost only: an emphasis nested in a strong is carried inside the outer span.
  const encloses = (o: Span, s: number, e: number) => o[0] <= s && o[1] >= e && (o[0] < s || o[1] > e);
  return spans.filter((span) => !spans.some((other) => encloses(other, span[0], span[1])));
}

/**
 * Hides every atom and molecule of `text` behind a placeholder.
 *
 * The sentence splitter does not know Markdown:
 * it reads the `!` in `overdueMinors !== 0` as a sentence end.
 * Molecules are hidden first, so a break never strands a `**…**` delimiter.
 * The atoms outside them follow.
 *
 * The view returned serves two readers.
 * `restore` is for anyone who measures or emits a line.
 * `pieces` is for `wrap`, the only layer allowed to break a molecule.
 * Whether to break one depends on the width and the prefix, which `wrap` alone knows.
 * The splitter always sees a molecule as one atom.
 *
 * The atoms inside a molecule are masked before the molecule is kept.
 * Each is then one placeholder with no space in it, so splitting the molecule on spaces is safe.
 */
function mask(text: string): { masked: string; view: Masked } {
  const kept: string[] = [];
  const molecules = new Set<number>();
  const hide = (span: string) => `${OPEN}${kept.push(span) - 1}${CLOSE}`;
  let masked = '';
  let cursor = 0;
  for (const [start, end] of emphasisSpans(text).sort((a, b) => a[0] - b[0])) {
    const span = text.slice(start, end).replace(ATOM, hide);
    molecules.add(kept.length);
    masked += text.slice(cursor, start) + hide(span);
    cursor = end;
  }
  masked += text.slice(cursor);
  masked = masked.replace(ATOM, hide);
  // Emphasis is masked before the link around it, so the atom for `[**gras**](url)`
  // holds an emphasis placeholder, and one pass would leave it in the output.
  // Expand until nothing changes: source never carries a private-use character.
  const restore = (t: string): string => {
    let text = t;
    let previous: string;
    do {
      previous = text;
      text = text.replace(PLACEHOLDER, (_, i) => kept[Number(i)]);
    } while (text !== previous);
    return text;
  };
  /**
   * Returns the parts of a masked token that holds exactly one molecule with a space in it.
   * Any other token returns `undefined`.
   *
   * The delimiters stay glued to the first and last word, so no break can land against one.
   *
   * The span is rarely the whole token:
   * in `*…législature*.` the full stop sits outside the emphasis and against it.
   * Punctuation on either side stays on the piece it touches.
   * A token holding two spans is not split,
   * because the characters between them have no certain owner.
   *
   * Empty pieces are dropped, as the top-level tokenising drops them.
   * A run of spaces inside a span would otherwise leave trailing whitespace on a line,
   * and two trailing spaces are a hard break.
   */
  const pieces = (token: string): string[] | undefined => {
    const found = [...token.matchAll(PLACEHOLDER)];
    if (found.length !== 1) return undefined;
    const [match] = found;
    const span = kept[Number(match[1])];
    if (!molecules.has(Number(match[1])) || !span.includes(' ')) return undefined;
    const words = span.split(' ').filter((word) => word !== '');
    words[0] = token.slice(0, match.index) + words[0];
    words[words.length - 1] += token.slice(match.index + match[0].length);
    return words;
  };
  return { masked, view: { restore, pieces } };
}

/**
 * Escapes a block marker that a reflow left at the start of a body, so it renders as itself:
 * `\## ` is not a heading and `\>> ` is not a quote.
 *
 * A `>` run opens a quote with or without a trailing space, so it is always escaped.
 * A bullet or a `#` run needs the space, so it is escaped only before whitespace or the line end.
 * An ordinal is glued by `opensBlock` instead: `1\.` would read to `SEMBR003` as its own sentence.
 */
function escapeLead(body: string): string {
  return body.replace(/^>+/, '\\$&').replace(/^([-+*]|#{1,6})(?=\s|$)/, '\\$1');
}

/** Markdown's answers to the core. A second notation supplies its own `Dialect` in their place. */
export const markdown: Dialect = {
  mask,
  opensBlock: (token) => BLOCK_MARKER.test(token),
  escapeLead,
  hideVerbatim: blind(CODE_SPAN),
  hideTypography: blind(NOT_TYPOGRAPHY),
  contentStart: (line) => LEADING_MARKUP.exec(line)?.[0].length ?? 0,
  unbreakable: emphasisSpans,
};
