/**
 * Markdown, as the geometry needs to know it —
 * and the only file in this package that names the notation's furniture.
 *
 * `@larriereguichet/sembr-core` wraps prose without knowing what notation carries it:
 * it asks a `Dialect` the handful of questions it cannot answer itself,
 * and `markdown` below is this package's answer to them.
 * Everything that follows is one of those answers, or a parse Markdown alone needs:
 * the block model `reflow` walks, and the render that no edit may change.
 *
 * The grammar lives here rather than in the core because a second host — code comments —
 * answers the same questions differently and must not inherit a `>` quote or a `~~~` fence.
 * What stayed in the core is what is true of prose in any notation: where a sentence ends,
 * where a clause turns, which marks may not open a line.
 */

import type { Dialect, Masked } from '@larriereguichet/sembr-core/geometry';
import { blind } from '@larriereguichet/sembr-core/geometry';
import type { Span } from '@larriereguichet/sembr-core/sentences';
import { parse, postprocess, preprocess } from 'micromark';

/**
 * A GitHub/GitLab alert marker, which must stay alone on its line or the alert stops being one.
 * micromark does not implement that extension,
 * so it reads `[!NOTE]` as ordinary paragraph text and the render check cannot see the damage —
 * so a paragraph carrying one is copied through untouched.
 */
export const ALERT = /^\s*(?:>\s*)*\[!\w+\]\s*$/;

/**
 * Blockquote markers and list bullets: markup, not the sentence.
 * One definition so the rule and the formatter carve markup from prose the same way.
 */
export const LEADING_MARKUP = /^(\s*(?:>\s*)*)((?:[-*+]|\d+[.)])\s+)?/;

/**
 * A hard line break: two or more trailing spaces, or a trailing `\`.
 *
 * **It is the author's break, and both tools owe it the same answer.** The formatter keeps it —
 * a flow segment ends there — and `SEMBR005` must not read the line as one the column broke,
 * or it reports a tell no reflow can ever clear, since the reflow is what preserves it.
 * Shared rather than copied for exactly that reason.
 */
export const HARD_BREAK = / {2,}$|\\$/;

/**
 * **The two kinds of span this module hides, and the whole difference between them.**
 *
 * An **atom** is never split: a code span, a link, an image, inline HTML.
 * There is no place inside one where a line could end and the document still render as it did,
 * so a break never falls there at any width.
 *
 * A **molecule** may be split, at its internal spaces, into words and the atoms it contains:
 * an emphasis span, and only that.
 * `**du gras avec `du code` dedans**` is literally made of parts, one of which is an atom.
 * Splitting one is the geometry layer's to decide and `mask`'s `pieces` to perform;
 * until then it behaves as an atom, which is what the sentence splitter reads.
 *
 * The regex below is the atoms.
 * The molecules come from `emphasisSpans`, which reads micromark's own tokens —
 * so nothing here re-derives a delimiter run.
 *
 * A code span (a backtick run closed by the next run of the same length:
 * ``a `b` c`` is one atom, not three), a link or image, or inline HTML.
 * The comment, PI and declaration forms come before the bare-tag form,
 * which would otherwise cut `<!-- prettier-ignore -->` at its internal `!`.
 *
 * **A tag runs to its `>`, attributes and all.** It stopped at the first space,
 * so `<span data-x="a : b">` was masked only as far as its name:
 * a break could fall inside the value, and the typography reading could write into it.
 * What keeps the form from swallowing a clause is the character after `<`,
 * which a tag opens with and `a < b` does not —
 * and which `render` would never have told us about,
 * since it collapses the whitespace that a value's literal meaning depends on.
 */
const ATOM = /(`+)[\s\S]*?\1(?!`)|!?\[[^\]]*\]\([^)]*\)|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![\s\S]*?>|<[a-zA-Z/][^>]*>/g;

/**
 * What the typography reading must not see, which is **not** `ATOM`.
 *
 * `ATOM` answers "what must not be split",
 * so a whole `[text](url)` is one atom there and a break never falls inside it.
 * `SEMBR002` answers a different question and masks only `resource`, the `(destination)` half:
 * a link's text is prose, a sentence can end in it, and the rule reports a mark there.
 * Handed `ATOM`'s view, the substitution skipped every mark inside a link text,
 * so the formatter left a document its own rule still reported.
 *
 * Hence a narrow destination alternative here, with the image form kept whole and placed first:
 * an image's alt text is not prose to the rule either.
 *
 * `][key]` goes with it, for the same reason read from the other side:
 * a full reference states its key in that second bracket, the rule masks it as `reference`,
 * and this view did not — so the formatter wrote a non-breaking space into a link key,
 * the label stopped matching its definition,
 * and the file was refused for a render change it had caused itself.
 * A shortcut `[key]` is not here and cannot be: no regex tells it from bracketed prose,
 * which is why that one form is still refused rather than reflowed.
 *
 * The tag form runs to its `>` for the reason `ATOM` states,
 * and here the stakes are higher:
 * `SEMBR002` masks `htmlText` whole and reports nothing inside a tag,
 * so the two readings agree only once an attribute value is hidden from this one as well.
 */
const NOT_TYPOGRAPHY =
  /(`+)[\s\S]*?\1(?!`)|!\[[^\]]*\]\([^)]*\)|\]\([^)]*\)|\]\[[^\]]*\]|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![\s\S]*?>|<[a-zA-Z/][^>]*>/g;

/**
 * A code span, masked to the same length so column offsets survive —
 * the way the rule masks it in `proseLines`.
 * Emphasis is left literal, as the rule leaves it.
 */
const CODE_SPAN = /(`+)[\s\S]*?\1(?!`)/g;

/**
 * A token that is a whole block marker — a bullet `- + *`, a run of `=`, a `>` quote,
 * a `#` heading, an ordinal `1.`, a ``` or `~~~` fence —
 * would start that block if a reflow moved it to a line start, changing the render.
 * Glued back inline, not escaped: `1\.` would read to sentence-splitter as its own sentence.
 *
 * **A run of `=` underlines the line above it**,
 * which is the one form this list was missing while carrying `-`, that character's level-two form.
 * Measured: a `=` between two atoms wide enough to take their own lines came out alone,
 * and the paragraph above it rendered as a level-one heading.
 */
const BLOCK_MARKER = /^(?:[-+*]|=+|>+|#{1,6}|\d{1,9}[.)]|`{3,}|~{3,})$/;

// Placeholder delimiters are private-use characters: a bare index would be
// indistinguishable from a number, and `12 mois` would restore as whatever atom
// happened to be twelfth.
const OPEN = '\uE000';
const CLOSE = '\uE001';
const PLACEHOLDER = new RegExp(`${OPEN}(\\d+)${CLOSE}`, 'g');

/**
 * The `[start, end)` offsets of every emphasis and strong span in `text`,
 * read from micromark's own event stream — the parser the lint rule already binds to.
 * A real parse, not a delimiter count: `5 * 3` carries no span, `*Attention*` one,
 * and `config_prod` is a word, not an underscore emphasis.
 */
export function emphasisSpans(text: string): Span[] {
  // A leading run of 4+ spaces reads as an indented code block and would hide the
  // emphasis; a wrapped list continuation arrives indented, so parse from the
  // first non-space and shift the offsets back onto the original text.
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
  // Outermost only: an emphasis nested in a strong is carried inside its atom.
  const encloses = (o: Span, s: number, e: number) => o[0] <= s && o[1] >= e && (o[0] < s || o[1] > e);
  return spans.filter((span) => !spans.some((other) => encloses(other, span[0], span[1])));
}

/**
 * Hide every atom and molecule behind a placeholder: the molecules first,
 * so a break never strands a `**…**` delimiter, then the atoms outside them.
 * The splitter does not know Markdown — `!` in `overdueMinors !== 0` reads to it as a sentence end.
 *
 * **A molecule is an atom for meaning and a sequence of parts for geometry**,
 * and the two readings are what this returns: `restore` for anyone measuring or emitting,
 * `pieces` for the only layer entitled to break one.
 * The splitter sees the atom it has always seen — masking less would change what it reads,
 * and a span whose interior ends on `?` holds one sentence alone and a mid-block boundary in
 * context, so a predicate up here cannot tell.
 * `wrap` decides, where the width and the prefix are known.
 *
 * A molecule's own atoms are masked before it is kept,
 * which is what makes splitting it on spaces safe:
 * a code span or a link inside it is one placeholder and carries no space of its own.
 * The fixpoint below unwinds both levels.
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
  // Fixpoint: emphasis is masked before the link around it, so an atom for
  // `[**gras**](url)` holds the emphasis placeholder inside it and one pass would
  // leave that inner placeholder in the output. Expand until nothing changes —
  // source never carries a private-use char, so a no-op pass is the end.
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
   * The parts a masked token splits into,
   * when it holds one molecule with a space in it, and nothing otherwise.
   *
   * The delimiters come along glued to the first and last word,
   * because that is where they sit — which is why no break can land against one,
   * and why nothing here re-derives a delimiter run micromark already found.
   *
   * **The span is rarely the whole token.**
   * The 1791 declaration's subtitle is `*…législature*.`,
   * the full stop outside the emphasis and against it,
   * so a token is the placeholder plus whatever punctuation leans on either side.
   * That punctuation rides on the piece it was already touching.
   * One span per token, or the split would have to guess which of two atoms the
   * surrounding characters belong to.
   *
   * **Empty pieces are dropped, as the top-level tokenising drops them.**
   * A run of two spaces inside a span made one,
   * and an empty piece is whitespace at the end of a line:
   * two spaces left a trailing space the formatter had introduced, three left two —
   * a hard break, so the render moved and the file was refused where before it reflowed.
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
 * Escape a block marker a reflow left at a body's start so it renders as itself,
 * not a new block: `\## ` is not a heading, `\>> ` not a quote.
 * A `>` run opens a quote with or without a trailing space (escaped unconditionally);
 * a bullet or `#` needs the space (a lookahead).
 * A number is glued by `opensBlock` instead — `1\.` would read as its own sentence to SEMBR003.
 */
function escapeLead(body: string): string {
  return body.replace(/^>+/, '\\$&').replace(/^([-+*]|#{1,6})(?=\s|$)/, '\\$1');
}

/**
 * Markdown's answers, as one object: what the core receives,
 * and what a second notation would have to supply in its place.
 */
export const markdown: Dialect = {
  mask,
  opensBlock: (token) => BLOCK_MARKER.test(token),
  escapeLead,
  hideVerbatim: blind(CODE_SPAN),
  hideTypography: blind(NOT_TYPOGRAPHY),
  contentStart: (line) => LEADING_MARKUP.exec(line)?.[0].length ?? 0,
  unbreakable: emphasisSpans,
};
