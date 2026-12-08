/**
 * Semantic line breaks over a whole document — the `format` behind `sembr-format`.
 *
 * The lint rule can only edit the line it reports on, so `--fix` breaks after a
 * sentence and leaves the rest of the old wrapping where it was. Reflowing means
 * unwrapping the block first, and that is a formatter's job, not a linter's.
 *
 * Each prose block is joined, split into sentences (via the shared `sentencesOf`,
 * so the result is a line the rule accepts), and each sentence wrapped at the
 * latest boundary of meaning that fits — a clause end if there is one within
 * reach, plain filling otherwise. Code, tables, headings and link definitions are
 * copied through untouched. `format` returns the reflowed text; `render` gives
 * the document as HTML — `cli.ts` compares the two and only writes when they
 * match.
 */
import { micromark, parse, postprocess, preprocess } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';
import type { Sentence, Span } from './prose/sentences.ts';
import {
  BOUNDARY,
  emphasisSpans,
  HARD_BREAK,
  LEADING_MARKUP as LEAD,
  midLineEnds,
  ORPHAN_PUNCTUATION,
  sentencesOf,
} from './prose/sentences.ts';
import { spaced } from './prose/spacing.ts';

/**
 * The settings: three numbers that decide where a line may break, and the one list that
 * decides where a sentence ends.
 *
 * - `width` is what a line aims at. `wrap` breaks when the next token would pass it, so
 *   no line it chose to break is longer than that.
 * - `packSentences` lets consecutive sentences share a line while they fit it. The engine
 *   takes the geometric permission, not the doctrine's name: `sembr-format` turns
 *   `SEMBR003`'s `style` into this boolean, so the vocabulary lives beside the rule that
 *   declares it and not in the wrapper.
 * - `minLine` is the shortest a line the **column** chose may be, at either end: the
 *   earliest such a break may fall, and the shortest remainder the stranded-tail repair
 *   will accept.
 *
 * `minLine` never bounds a break the *meaning* chose. A clause that ends after six
 * columns earns its own line — that is what semantic line breaks are — so the repair
 * lifts the floor when it has a real boundary to cut on, and keeps it when all it has is
 * a fill. The number exists to stop short lines nobody meant, not short lines.
 *
 * The hunt for a boundary goes backwards, never forwards, which is why the caller's
 * column limit should arrive here *as* the width rather than discounted by some margin.
 * Discounting looks prudent and costs: it leaves columns of the limit permanently
 * unused, breaking every `width` characters where the limit allowed more.
 *
 * **The spec does not forbid a break the column chose**, and this docblock said it did.
 * Its item 6 explicitly permits one "in order to clarify grammatical structure or satisfy
 * line length constraints", and the only MUST NOT touching any of this is item 2, the
 * rendered output. Preferring a boundary is this formatter's bias, and `STYLE-GUIDE.md`'s;
 * it is not a conformance requirement — which matters when the choice is between two bad
 * breaks rather than between a good one and a bad one.
 *
 * **There was a third number, a lookback bounding the backwards hunt, and it was two
 * mistakes.** Measured over a 42-document corpus at width 120: widening it from 30 to
 * 90 took breaks landing on a clause boundary from 48 % to 67 % and lines ending on a
 * function word — an article or a conjunction, where no clause ends, so the column chose
 * that break — from 174 to 46. It cost ten lines over the limit and no orphans at all.
 * So the bound was simply too tight, and past 90 the gain stops (44 at a lookback of
 * 110) while orphans return.
 *
 * The second mistake is why 90 is where it stops: at this width that is a floor of 30,
 * which is `minLine`. The floor and the repair's threshold forbid the same thing — a
 * line too short to be a line — one at the head, one at the tail. One number says it,
 * and the measured stopping point and the principled one coincide.
 *
 * `minLine` is absolute, so it is 30 % of a line at width 100 and 15 % at 200: these
 * defaults are tuned for widths near 100, and a width far from it wants its own.
 *
 * Two of them are the language's rather than the layout's, and they travel here because
 * every function that reads them already receives this object.
 *
 * - `abbreviations` **adds to** `DEFAULT_ABBREVIATIONS` rather than replacing it, as
 *   `SEMBR003`'s own parameter does. The rule and the formatter have to agree about where
 *   a sentence ends, or a configuration silently buys a break the reflow makes and the
 *   rule does not report.
 * - `spacing` applies `SEMBR002`'s substitution, so one pass leaves a French document
 *   satisfying both rules. Off, the ordinary spaces are kept — which is what a repository
 *   that writes `SEMBR002: false` has asked for.
 *
 * A line still comes out over the width when `wrap` refused to break a sentence at all —
 * every candidate was one the rule would flag, or none left a remainder worth having.
 * That is the one case the caller's limit is exceeded, and what `sembr-format` reports.
 */
export const DEFAULTS: Settings = {
  width: 100,
  minLine: 30,
  packSentences: false,
  abbreviations: [],
  spacing: true,
};

/**
 * Everything the engine needs, settled: no field is optional here, `reflow` having
 * already read each one past an explicit `undefined`.
 */
export type Settings = {
  width: number;
  minLine: number;
  packSentences: boolean;
  abbreviations: readonly string[];
  spacing: boolean;
};

/** What a caller may state, which is any part of it. */
export type Options = Partial<Settings>;

/**
 * **The masking, which is two readings of one text and not one.**
 *
 * `restore` gives back any atom or molecule, for anyone measuring or emitting — masked
 * length is not rendered length, so everything that measures goes through it.
 * `pieces` breaks a molecule into its parts, and belongs to the geometry layer alone:
 * the sentence splitter reads the masked text, where a molecule is one atom.
 *
 * This pair is the type a dialect publishes. A masking that answered only `restore`
 * would make every caller guess which spans it may split, and a masking that took the
 * width would put a layout number inside the splitter's view of the document.
 */
export type Masked = {
  restore: (text: string) => string;
  pieces: (token: string) => string[] | undefined;
};

/**
 * A GitHub/GitLab alert marker, which must stay alone on its line or the
 * alert stops being one. micromark does not implement that extension, so it
 * reads `[!NOTE]` as ordinary paragraph text and the render check cannot see the
 * damage — so a paragraph carrying one is copied through untouched.
 */
const ALERT = /^\s*(?:>\s*)*\[!\w+\]\s*$/;
/**
 * **The two kinds of span this module hides, and the whole difference between them.**
 *
 * An **atom** is never split: a code span, a link, an image, inline HTML. There is no
 * place inside one where a line could end and the document still render as it did, so a
 * break never falls there at any width.
 *
 * A **molecule** may be split, at its internal spaces, into words and the atoms it
 * contains: an emphasis span, and only that. `**du gras avec `du code` dedans**` is
 * literally made of parts, one of which is an atom. Splitting one is the geometry layer's
 * to decide and `mask`'s `pieces` to perform; until then it behaves as an atom, which is
 * what the sentence splitter reads.
 *
 * The regex below is the atoms. The molecules come from `emphasisSpans`, which reads
 * micromark's own tokens — so nothing here re-derives a delimiter run.
 *
 * A code span (a backtick run closed by the next run of the same length: ``a `b`
 * c`` is one atom, not three), a link or image, or inline HTML. The comment, PI
 * and declaration forms come before the bare-tag form, which would otherwise cut
 * `<!-- prettier-ignore -->` at its internal `!`.
 *
 * **A tag runs to its `>`, attributes and all.** It stopped at the first space, so
 * `<span data-x="a : b">` was masked only as far as its name: a break could fall inside
 * the value, and the typography reading could write into it. What keeps the form from
 * swallowing a clause is the character after `<`, which a tag opens with and `a < b` does
 * not — and which `render` would never have told us about, since it collapses the
 * whitespace that a value's literal meaning depends on.
 */
const ATOM = /(`+)[\s\S]*?\1(?!`)|!?\[[^\]]*\]\([^)]*\)|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![\s\S]*?>|<[a-zA-Z/][^>]*>/g;

/**
 * What the typography reading must not see, which is **not** `ATOM`.
 *
 * `ATOM` answers "what must not be split", so a whole `[text](url)` is one atom there and a
 * break never falls inside it. `SEMBR002` answers a different question and masks only
 * `resource`, the `(destination)` half: a link's text is prose, a sentence can end in it,
 * and the rule reports a mark there. Handed `ATOM`'s view, the substitution skipped every
 * mark inside a link text, so the formatter left a document its own rule still reported.
 *
 * Hence a narrow destination alternative here, with the image form kept whole and placed
 * first: an image's alt text is not prose to the rule either.
 *
 * `][key]` goes with it, for the same reason read from the other side: a full reference
 * states its key in that second bracket, the rule masks it as `reference`, and this view
 * did not — so the formatter wrote a non-breaking space into a link key, the label stopped
 * matching its definition, and the file was refused for a render change it had caused
 * itself. A shortcut `[key]` is not here and cannot be: no regex tells it from bracketed
 * prose, which is why that one form is still refused rather than reflowed.
 *
 * The tag form runs to its `>` for the reason `ATOM` states, and here the stakes are
 * higher: `SEMBR002` masks `htmlText` whole and reports nothing inside a tag, so the two
 * readings agree only once an attribute value is hidden from this one as well.
 */
const NOT_TYPOGRAPHY =
  /(`+)[\s\S]*?\1(?!`)|!\[[^\]]*\]\([^)]*\)|\]\([^)]*\)|\]\[[^\]]*\]|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![\s\S]*?>|<[a-zA-Z/][^>]*>/g;

// Placeholder delimiters are private-use characters: a bare index would be
// indistinguishable from a number, and `12 mois` would restore as whatever atom
// happened to be twelfth.
const OPEN = '';
const CLOSE = '';
const PLACEHOLDER = new RegExp(`${OPEN}(\\d+)${CLOSE}`, 'g');

/**
 * Hide every atom and molecule behind a placeholder: the molecules first, so a break never
 * strands a `**…**` delimiter, then the atoms outside them. The splitter does not know
 * Markdown — `!` in `overdueMinors !== 0` reads to it as a sentence end.
 *
 * **A molecule is an atom for meaning and a sequence of parts for geometry**, and the two
 * readings are what this returns: `restore` for anyone measuring or emitting, `pieces` for
 * the only layer entitled to break one. The splitter sees the atom it has always seen —
 * masking less would change what it reads, and a span whose interior ends on `?` holds one
 * sentence alone and a mid-block boundary in context, so a predicate up here cannot tell.
 * `wrap` decides, where the width and the prefix are known.
 *
 * A molecule's own atoms are masked before it is kept, which is what makes splitting it on
 * spaces safe: a code span or a link inside it is one placeholder and carries no space of
 * its own. The fixpoint below unwinds both levels.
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
   * The parts a masked token splits into, when it holds one molecule with a space in it,
   * and nothing otherwise.
   *
   * The delimiters come along glued to the first and last word, because that is where they
   * sit — which is why no break can land against one, and why nothing here re-derives a
   * delimiter run micromark already found.
   *
   * **The span is rarely the whole token.** The 1791 declaration's subtitle is
   * `*…législature*.`, the full stop outside the emphasis and against it, so a token is
   * the placeholder plus whatever punctuation leans on either side. That punctuation
   * rides on the piece it was already touching. One span per token, or the split would
   * have to guess which of two atoms the surrounding characters belong to.
   *
   * **Empty pieces are dropped, as the top-level tokenising drops them.** A run of two
   * spaces inside a span made one, and an empty piece is whitespace at the end of a line:
   * two spaces left a trailing space the formatter had introduced, three left two — a hard
   * break, so the render moved and the file was refused where before it reflowed.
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
 * A token whose first character is orphan punctuation must never open a wrapped
 * line — SEMBR001 reads that first character, so `».` and `?)` are as unwelcome
 * as a bare `»`. It is glued onto the word before, the space kept.
 */
const ORPHAN_LEAD = new RegExp(`^[${ORPHAN_PUNCTUATION}]`);
/**
 * A token that is a whole block marker — a bullet `- + *`, a run of `=`, a `>` quote, a
 * `#` heading, an ordinal `1.`, a ``` or `~~~` fence — would start that block if a reflow
 * moved it to a line start, changing the render. Glued back inline, not escaped: `1\.`
 * would read to sentence-splitter as its own sentence.
 *
 * **A run of `=` underlines the line above it**, which is the one form this list was
 * missing while carrying `-`, that character's level-two form. Measured: a `=` between two
 * atoms wide enough to take their own lines came out alone, and the paragraph above it
 * rendered as a level-one heading.
 */
const BLOCK_MARKER = /^(?:[-+*]|=+|>+|#{1,6}|\d{1,9}[.)]|`{3,}|~{3,})$/;

/**
 * Tokens for wrapping: words, with anything that must not open a line reattached.
 *
 * **An emphasis span is one token until it cannot be one.** `tooLong` is the caller's
 * question, asked of the restored span, because only the caller knows the width and the
 * prefix the line will carry; `view.pieces` is the masking's answer about which tokens may
 * be split at all. A span that fits is left whole and moves to the next line as any atom
 * does, so nothing moves for spans that do not need it.
 *
 * The delimiters ride on the first and last word, since that is where they sit, so a break
 * can never land against one. The orphan and block-marker gluing then runs over the pieces
 * like any other word: a `;` inside a span is reattached to the word before it.
 */
function tokenize(text: string, view: Masked, tooLong: (span: string) => boolean = () => false) {
  const tokens: string[] = [];
  const push = (token: string) => {
    if (tokens.length > 0 && (ORPHAN_LEAD.test(token) || BLOCK_MARKER.test(token))) {
      tokens[tokens.length - 1] += ` ${token}`;
    } else {
      tokens.push(token);
    }
  };
  for (const masked of text.split(' ').filter((t) => t !== '')) {
    const restored = view.restore(masked);
    const pieces = tooLong(restored) ? view.pieces(masked) : undefined;
    for (const piece of pieces ?? [masked]) push(view.restore(piece));
  }
  return tokens;
}

/**
 * Escape a block marker a reflow left at a body's start so it renders as itself,
 * not a new block: `\## ` is not a heading, `\>> ` not a quote. A `>` run opens a
 * quote with or without a trailing space (escaped unconditionally); a bullet or
 * `#` needs the space (a lookahead). A number is glued by BLOCK_MARKER instead —
 * `1\.` would read as its own sentence to SEMBR003.
 */
function escapeLead(body: string): string {
  return body.replace(/^>+/, '\\$&').replace(/^([-+*]|#{1,6})(?=\s|$)/, '\\$1');
}

/**
 * A code span, masked to the same length so column offsets survive — the way the
 * rule masks it in `proseLines`. Emphasis is left literal, as the rule leaves it.
 */
const CODE_SPAN = /(`+)[\s\S]*?\1(?!`)/g;

/**
 * The rule's own verdict on one finished line: would SEMBR001 (a line opening on
 * orphan punctuation) or SEMBR003 (a sentence ending mid-line) flag it? Close to
 * how the rule checks — it masks code spans only, where the rule also masks link
 * destinations and inline HTML; that is the safe direction (this sees more, so it
 * can only over-flag and fall back to a long line, never emit a line the rule
 * rejects). So `wrap` enforces the lockstep by construction rather than predicting
 * sentence-splitter's context behaviour.
 *
 * A boundary inside a parenthetical `( … ? … )` or a bare abbreviation stays
 * mid-sentence in the whole block, but a wrapped line that starts on it reads the
 * fragment as a fresh sentence (it opens on a capital); the same line unbroken
 * keeps the context, so the fallback is to stop wrapping this sentence.
 *
 * **Under `semantic-breaks-only` the SEMBR003 half is suspended, because the rule is.**
 * Every packed line holds a mid-line sentence end by definition, so leaving it in made the
 * bail-out fire on each one and emit the whole group unbroken — a 98-column line under a
 * width of 60. Deferring to a rule that stands aside is deferring to nothing.
 */
function ruleFlags(line: string, { packSentences: packing, abbreviations }: Settings): boolean {
  const masked = line.replace(CODE_SPAN, (span) => 'x'.repeat(span.length));
  const prefix = LEAD.exec(masked)?.[0].length ?? 0;
  if (ORPHAN_PUNCTUATION.includes(masked[prefix])) return true; // SEMBR001
  if (packing) return false;
  return midLineEnds(masked, abbreviations).length > 0; // SEMBR003, read as the rule reads it
}

/** The rendered length of a run of tokens behind `prefix`. */
const rendered = (prefix: string, tokens: readonly string[]) => `${prefix}${tokens.join(' ')}`.length;

/** No constraint on a side of a cut: any length, no prefix of its own. */
/** One side of a cut: the prefix it is rendered behind, and the columns it must stay within. */
type Side = { prefix: string; min: number; max: number };

const ANY: Side = { prefix: '', min: 0, max: Number.POSITIVE_INFINITY };

/**
 * The latest place to cut `tokens` so that **both sides** are acceptable, or
 * `tokens.length` for "there is none" — which means fill to the width when wrapping, and
 * leave the runs as they are when repairing.
 *
 * A cut has two sides, so each is described the same way: the prefix it will be rendered
 * behind, and the range of columns it may span. Bounding only the head is what let the
 * repair emit a 108-column tail under a 100-column ceiling, from a 9-column head — both
 * sides of one cut, only one of them checked.
 *
 * `head.min` is also the scan's lower bound, so it ends the loop rather than skipping a
 * candidate: the head only shrinks as the cut moves back.
 *
 * `onBoundary` requires the cut to fall where the sentence turns. True for every call but
 * one, the repair's last resort, where there is no boundary to be had and the only
 * remaining choice is between two breaks the column picked.
 */
function latestCut(
  tokens: string[],
  { head, tail = ANY, onBoundary = true }: { head: Side; tail?: Side; onBoundary?: boolean },
): number {
  for (let i = tokens.length - 1; i > 0; i--) {
    const left = rendered(head.prefix, tokens.slice(0, i));
    if (left < head.min) break;
    if (left > head.max) continue;
    const right = rendered(tail.prefix, tokens.slice(i));
    if (right < tail.min || right > tail.max) continue;
    if (!onBoundary || BOUNDARY.test(tokens[i - 1])) return i;
  }
  return tokens.length;
}

/**
 * Wrap one sentence, preferring the latest clause boundary that fits — then, if any
 * wrapped line is one the rule would flag, emit the sentence unbroken. A long line is
 * valid semantic-line-break output, and an unbroken sentence carries the context that
 * stops the rule re-splitting it.
 *
 * Lines are built as token runs rather than strings because the stranded-tail repair
 * below has to re-cut two of them, and `tokenize` glues punctuation onto the word
 * before with a space — so splitting a finished line back on spaces would un-glue it
 * and could open the next line on a `».`.
 */
function wrap(text: string, firstPrefix: string, contPrefix: string, view: Masked, settings: Settings): string[] {
  const { width, minLine } = settings;
  // A span that cannot fit behind the continuation prefix cannot fit any line this wrap
  // produces, so that is the question `tokenize` is given. Measured behind the prefix and
  // not against the width alone: a 97-column span under a 4-column list marker overran by
  // one and stayed whole when the mechanism could have broken it.
  const tokens = tokenize(text, view, (span) => contPrefix.length + span.length > width);
  /** A run's index decides its prefix, and that is the only thing that decides it. */
  const prefixAt = (i: number) => (i === 0 ? firstPrefix : contPrefix);
  const runs: string[][] = [];
  let current: string[] = [];
  for (const token of tokens) {
    if (current.length > 0 && rendered(prefixAt(runs.length), [...current, token]) > width) {
      const cut = latestCut(current, {
        head: { ...ANY, prefix: prefixAt(runs.length), min: minLine },
      });
      runs.push(current.slice(0, cut));
      current = current.slice(cut);
    }
    current.push(token);
  }
  if (current.length > 0) runs.push(current);

  // A stranded tail. The wrapping loop refuses a break earlier than `minLine`, so every
  // run but the last spans at least that; the last takes the remainder unconstrained, so
  // a sentence overrunning by a few characters ends on a fragment — SemBr's own
  // objection to a column-chosen break, made by the formatter meant to end it.
  //
  // **Short is measured in columns, like every other bound here.** A token count would
  // be a second notion of the same thing in a second unit: at width 80 a three-token
  // tail can span twelve columns where the loop guarantees thirty.
  //
  // Re-cut the last two runs together, in three preferences.
  //
  // **A clause boundary**, with no floor on the head this time, so one the forward pass
  // had already spent can still take the break: that is how `…MERCHANTABILITY,` gets it
  // instead of `…PURPOSE AND`.
  //
  // **Failing that, leave the two joined — but only while they fit the width.** A tail a
  // few columns short is a blemish; a line past the caller's limit is a check that fails,
  // and MD013 does not care which the formatter preferred. Measured over 42 documents at
  // width 120: without that cap the repair took lines over the limit from 17 to 56, and
  // 30 of those carried internal punctuation, so they were not the rewrite-this-sentence
  // case the report is for — just a bad trade made silently.
  //
  // **Failing both, fill.** The instinct is that a break the column chose is forbidden —
  // it is not, item 6 of the spec permits one to satisfy a length constraint — and in any
  // case the strand it would replace is a column-chosen break too, the remainder of the
  // forward fill. With no boundary to be had and the limit in the way, both remaining
  // options are the column's, so the one without an orphan wins. A sentence holding no
  // internal punctuation at all is what reaches here, and it is one to rewrite.
  const last = runs.length - 1;
  const strand = runs.length > 1 ? rendered(prefixAt(last), runs[last]) : minLine;
  if (strand < minLine) {
    const joined = [...runs[last - 1], ...runs[last]];
    // Both sides bounded, both behind their own prefix. A head-only bound emitted a
    // 108-column tail under a 100-column ceiling, from a 9-column head; and measuring the
    // tail bare while the strand was measured behind its prefix made the two disagree by
    // the continuation marker, in a list or a blockquote, in both directions.
    const tail = { prefix: contPrefix, min: minLine, max: width };
    // The head may go below `minLine` for a real boundary — a clause ending after six
    // columns earns its own line, which is item 5 of the spec and not a concession — but
    // never below the strand it replaces. Without that floor the repair traded a
    // 21-column tail for a 9-column head: shorter than what it set out to remove.
    const head = { prefix: prefixAt(last - 1), min: strand, max: width };
    const fits = rendered(head.prefix, joined) <= width;
    let cut = latestCut(joined, { head, tail });
    if (cut === joined.length && !fits) {
      // A fill earns no indulgence, so the head returns to `minLine`. With no room for
      // both ends — a sentence barely over the width — there is no cut at all, and the
      // strand stands as the least bad of three bad options.
      cut = latestCut(joined, { head: { ...head, min: minLine }, tail, onBoundary: false });
    }
    if (cut < joined.length) runs.splice(-2, 2, joined.slice(0, cut), joined.slice(cut));
    else if (fits) runs.splice(-2, 2, joined);
  }

  const lines = runs.map((run, i) => prefixAt(i) + escapeLead(run.join(' ')));
  if (lines.length > 1 && lines.some((line) => ruleFlags(line, settings))) {
    return [firstPrefix + escapeLead(tokens.join(' '))];
  }
  return lines;
}

/**
 * The sentences of one run, packed into the units `wrap` will see.
 *
 * Consecutive sentences are packed while they fit the width, so a break between two of
 * them happens **only when one is needed** — which is the whole of that doctrine. The
 * caller decides whether to pack at all; this function only packs, where it used to take
 * the doctrine's name and return its input unchanged in half its calls.
 *
 * Packing greedily is also why no ranking of boundaries is needed, and I expected to owe
 * one. A group either fits, and is emitted whole with no break at all, or holds a single
 * sentence that overruns, which `wrap` then breaks at a clause. So every break between
 * groups falls at a sentence end by construction, and every break inside a group falls
 * where `wrap` already prefers.
 *
 * **A candidate is measured against the line the group will *end* on, not against the
 * whole group.** Measured against the whole, a group that once overran could never take
 * another sentence however much room its last line had: a break landed between two
 * sentences where none was needed, which is the one thing this doctrine is defined as not
 * doing — and nothing lints it, `SEMBR003` standing aside here by design. The tail is
 * asked of `wrap`, not predicted, because `wrap` is what will produce it; and only when
 * the whole group no longer fits one line, which is the common case and the cheap test.
 */
function packSentences(
  nodes: Sentence[],
  firstPrefix: string,
  contPrefix: string,
  view: Masked,
  settings: Settings,
): string[] {
  const raws = nodes.map((node) => node.raw.trim()).filter((raw) => raw !== '');
  const groups: string[] = [];
  for (const raw of raws) {
    const prefix = groups.length > 1 ? contPrefix : firstPrefix;
    const open: string | undefined = groups.at(-1);
    if (open !== undefined && fitsAfter(open, raw, prefix, contPrefix, view, settings)) {
      groups[groups.length - 1] = `${open} ${raw}`;
    } else {
      groups.push(raw);
    }
  }
  return groups;
}

/**
 * Does `raw` fit behind the last line `open` will be wrapped onto?
 *
 * **Measured restored, not masked.** `mask` stands a code span or an emphasis run behind a
 * placeholder — a private-use delimiter, the atom's index, a private-use delimiter — so
 * `**Google**` measures as three columns rather than ten, and a group that fit on paper
 * came out 124 columns wide. `wrap` restores before measuring too; this has to agree with
 * it or the packing undoes the ceiling.
 */
function fitsAfter(
  open: string,
  raw: string,
  prefix: string,
  contPrefix: string,
  view: Masked,
  settings: Settings,
): boolean {
  if (view.restore(`${prefix}${open} ${raw}`).length <= settings.width) return true;
  const lines = wrap(open, prefix, contPrefix, view, settings);
  const tail = lines.at(-1);
  // A single line means the group did not fit at all, so there is no tail to fill.
  if (lines.length === 1) return false;
  return view.restore(`${tail} ${raw}`).length <= settings.width;
}

/**
 * Emit one paragraph block as semantic lines, forced breaks preserved.
 *
 * The block is split into flow segments at forced breaks — a hard line break, and
 * a GitHub/GitLab alert marker (`[!NOTE]`), which must stay alone or it stops
 * being one. Each segment is joined and reflowed; `sentencesOf` has already
 * stitched every seam the rule would re-split on (abbreviations, emphasis spans,
 * closing delimiters), so each node is one line, wrapped where it is too long.
 */
function emit(block: string[], settings: Settings): string[] {
  const [lead = '', quote = '', bullet = ''] = LEAD.exec(block[0]) ?? [];
  const cont = quote + ' '.repeat(bullet.length);
  const out: string[] = [];
  let run: string[] = [];
  const flush = () => {
    if (run.length === 0) return;
    // **One decision, one place.** Whether a run opens on the block's marker or on the
    // continuation depends only on whether anything has been emitted yet — and the packer
    // and the wrapper must measure behind the same prefix. They did not: `groupSentences`
    // always got `lead` where `wrap` got `cont` after a hard break or an alert marker, and
    // the two agreed numerically only because `lead` and `cont` are the same *length* by
    // construction. An accord by coincidence, one prefix change from a silent packing
    // error.
    let prefix = out.length === 0 ? lead : cont;
    // **The spacing is applied before masking, and read through `NOT_TYPOGRAPHY`.** `mask`
    // hides an emphasis run as one atom and `SEMBR002` reads inside one — a sentence can
    // end there — so the masked block is the wrong view for typography. Before masking, so
    // the non-breaking space is in place when `tokenize` splits and the mark cannot land
    // at the head of a line.
    const joined = run.join(' ');
    const typeset = settings.spacing
      ? spaced(
          joined,
          joined.replace(NOT_TYPOGRAPHY, (span) => 'x'.repeat(span.length)),
        )
      : joined;
    const { masked, view } = mask(typeset);
    const nodes = sentencesOf(masked, settings.abbreviations);
    const units = settings.packSentences
      ? packSentences(nodes, prefix, cont, view, settings)
      : nodes.map((node) => node.raw);
    for (const unit of units) {
      out.push(...wrap(unit, prefix, cont, view, settings));
      prefix = cont;
    }
    run = [];
  };
  block.forEach((line, index) => {
    if (ALERT.test(line)) {
      flush();
      out.push(line);
      return;
    }
    // The first line loses its whole marker (indent + quote + bullet). A
    // continuation loses only its indent and blockquote `>` (group 1) — never a
    // leading `12.` or `3)`, which is prose here: an ordered list cannot
    // interrupt a paragraph, so micromark kept this line inside the paragraph
    // range at all only because its `403. `/`2023) ` is not a list marker.
    const [, quote = ''] = LEAD.exec(line) ?? [];
    const content = index === 0 ? line.slice(lead.length) : line.slice(quote.length).trim();
    run.push(content.replace(HARD_BREAK, '').trimEnd());
    const hard = HARD_BREAK.exec(line);
    if (hard) {
      flush();
      if (out.length > 0) out[out.length - 1] += hard[0];
    }
  });
  flush();
  return out.length > 0 ? out : block;
}

/**
 * The reflowable prose of `text`: the 1-based line ranges micromark parses as a
 * leaf paragraph. Everything else — headings, code, tables, thematic breaks,
 * HTML, link definitions — is not a paragraph, so the block model is the
 * renderer's and cannot drift from it. A hard break or an alert inside a
 * paragraph is a forced break `emit` keeps, not a reason to skip the block.
 */
function paragraphs(text: string): Span[] {
  const events = postprocess(
    parse({ extensions: [gfm()] })
      .document()
      .write(preprocess()(text, undefined, true)),
  );
  const ranges: Span[] = [];
  for (const [kind, token] of events) {
    if (kind === 'enter' && token.type === 'paragraph') {
      ranges.push([token.start.line, token.end.line]);
    }
  }
  return ranges;
}

/**
 * The reflowed text, and the 1-based line numbers of its output that came from a
 * paragraph — the lines a reflow could have shortened.
 *
 * `format` is this without the second half, which is the whole public API. The CLI wants
 * both, and asking a second time cost a **fourth micromark parse per file**: `format`
 * parses once to find the paragraphs, then `render` twice for the SemBr rule-2 check, and
 * a separate `proseLineNumbers(formatted)` parsed the output again to recover a block
 * model this function had already walked. Measured over 46 files: 585 ms of a 5.0 s pass,
 * and removing it took the pass to 4.5 s.
 */
export function reflow(source: string, options: Options = {}): { text: string; prose: Set<number> } {
  // `{ ...DEFAULTS, ...options }` would read an explicit `undefined` as a value: every
  // `rendered(...) > undefined` is false, so the formatter wrapped nothing and reported
  // nothing — the same silent no-op `cli.ts`'s `count` guards the flags against, on the
  // package's exported API. A caller writing `format(src, { width: opts.width })` with
  // the option absent got a reflow that did nothing.
  const settings = {
    width: options.width ?? DEFAULTS.width,
    minLine: options.minLine ?? DEFAULTS.minLine,
    packSentences: options.packSentences ?? DEFAULTS.packSentences,
    abbreviations: options.abbreviations ?? DEFAULTS.abbreviations,
    spacing: options.spacing ?? DEFAULTS.spacing,
  };
  // Split on every line ending micromark recognises — CRLF, a lone CR, LF — so
  // the line array matches micromark's own line counting (a lone `\r` would
  // otherwise shift paragraph line numbers off the array). Rejoin with the
  // document's dominant ending, so a CRLF file is not silently rewritten to LF.
  const lines = source.split(/\r\n|\r|\n/);
  const crlf = (source.match(/\r\n/g) ?? []).length;
  const cr = (source.match(/\r(?!\n)/g) ?? []).length;
  const lf = (source.match(/(?<!\r)\n/g) ?? []).length;
  const eol = crlf > 0 && crlf >= cr && crlf >= lf ? '\r\n' : cr > lf && cr > 0 ? '\r' : '\n';
  const out: string[] = [];
  const prose = new Set<number>();
  let start = 0;
  // YAML front matter (micromark has no front-matter extension wired here): a
  // `---` on line 1 whose next line opens a YAML key, to its closing `---` or the
  // YAML `...` terminator. The key test tells it from a `---` thematic break above
  // prose; blank lines belong in front matter, so the span runs to the close.
  if (/^---\s*$/.test(lines[0] ?? '') && /^[\w.$-]+\s*:(\s|$)/.test(lines[1] ?? '')) {
    const close = lines.findIndex((line, index) => index >= 1 && /^(---|\.\.\.)\s*$/.test(line));
    if (close > 0) {
      for (; start <= close; start++) out.push(lines[start]);
    } else {
      // Opens like front matter but never closes. micromark reads the keys as a
      // paragraph, so reflowing them would merge separate keys onto one line —
      // broken YAML the render check cannot see (no front-matter extension). Copy
      // the contiguous key block verbatim instead, up to the first blank line.
      for (; start < lines.length && lines[start].trim() !== ''; start++) out.push(lines[start]);
    }
  }
  const body = lines.slice(start);
  const reflow = new Map(paragraphs(body.join('\n')).map((range) => [range[0], range]));
  for (let i = 0; i < body.length; ) {
    const range = reflow.get(i + 1); // paragraph line numbers are 1-based into body
    if (!range) {
      out.push(body[i]);
      i++;
      continue;
    }
    const before = out.length;
    out.push(...emit(body.slice(range[0] - 1, range[1]), settings));
    for (let line = before + 1; line <= out.length; line++) prose.add(line);
    i = range[1];
  }
  return { text: out.join(eol), prose };
}

/** The reflowed text. `reflow` also says which of its lines were prose. */
export const format = (source: string, options?: Options): string => reflow(source, options).text;

/**
 * How many lines of `text` are longer than `ceiling` and are a reflow's business — which
 * is to say, how many it could not shorten.
 *
 * Beside `reflow`, which produces the `prose` this reads, and **exported** because two
 * callers need the same number: `sembr-format` prints it, and the golden harness asserts it
 * over the whole corpus. It lived in the bin, where the shipped measure had no test of its
 * own and the harness wrote a second copy that split on `\n` alone — the one mistake the
 * paragraph below exists to forbid.
 *
 * The block model is micromark's, and `reflow` hands it over rather than being asked again:
 * only a paragraph line counts. Three hand-written tests stood here before and each was
 * wrong in turn — a fence tracker that a `~~~` inside a ``` block desynchronised, a `|`
 * check, and a four-space rule that exempted the continuation lines of a nested list, the
 * very lines a reflow produces. Asking the renderer is shorter and right.
 *
 * The split matches `format`'s own, because `format` preserves CRLF: splitting on `\n`
 * alone left a `\r` on every line of such a document and counted each one column too long,
 * and read a lone-CR document as a single line.
 *
 * **This is still not MD013's count, and the two can disagree.** MD013 also exempts, unless
 * `strict`, a line carrying no space past the limit — a long URL — and honours
 * `headings: false`. So read the number as "lines this tool could not shorten", and
 * `markdownlint` as the one that decides whether they fail.
 */
export const overLong = (text: string, prose: Set<number>, ceiling: number): number =>
  text.split(/\r\n|\r|\n/).filter((line, index) => prose.has(index + 1) && line.length > ceiling).length;

/** The document as the reader sees it: insignificant whitespace collapsed. */
export const render = (markdown: string): string =>
  micromark(markdown, { extensions: [gfm()], htmlExtensions: [gfmHtml()] })
    .split(/(<pre[\s\S]*?<\/pre>)/)
    .map((part, index) => (index % 2 === 1 ? part : part.replace(/\s+/g, ' ')))
    .join('');
