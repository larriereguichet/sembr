/**
 * The geometry: where a line may break, whatever notation the text is written in.
 *
 * This layer knows sentences, clauses and columns, and does not know Markdown.
 * Everything specific to a notation arrives as a `Dialect`.
 * A second host, such as code comments, writes one and inherits every decision made here.
 */

import type { Sentence, Span } from './sentences.ts';
import { BOUNDARY, midLineEnds, ORPHAN_PUNCTUATION, sentencesOf } from './sentences.ts';
import { spaced } from './spacing.ts';

/**
 * The default settings.
 *
 * - `width` is the column a line aims at.
 *   `wrap` breaks before the token that would pass it, so no line it chose to break is longer.
 *   Pass the caller's column limit as it is, with no margin.
 *   The search for a boundary goes backwards from the width, so a margin only wastes columns.
 * - `packSentences` lets consecutive sentences share a line while they fit.
 *   The engine takes this boolean and not the doctrine's name.
 *   `packsSentences` in `./styles.ts` translates one into the other.
 * - `minLine` is the shortest line a break the column chose may leave, at either end.
 *   It never bounds a break the meaning chose:
 *   a clause that ends after six columns keeps its own line.
 *   It is absolute, 30 % of a line at width 100 and 15 % at 200,
 *   so the default suits widths near 100.
 * - `abbreviations` adds to `DEFAULT_ABBREVIATIONS` and does not replace it.
 *   The rule and the formatter must agree about where a sentence ends,
 *   or the reflow makes a break that the rule does not report.
 * - `spacing` applies the substitution of `./spacing.ts`, and keeps the ordinary spaces when off.
 *
 * Preferring a boundary is this formatter's bias, and the SemBr specification does not require it.
 * Item 6 permits a break "in order to clarify grammatical structure or
 * satisfy line length constraints".
 * The only MUST NOT that applies is item 2, about the rendered output.
 *
 * The backwards search has no bound of its own:
 * it goes back until the head would be shorter than `minLine`.
 * A tighter bound makes more breaks land where no clause ends.
 * Measured over a 42-document corpus at width 120, with a search 90 columns back against 30:
 * the breaks landing on a clause boundary went from 48 % to 67 %.
 *
 * A line can still come out over the width.
 * `wrap` emits a sentence unbroken when a rule would flag every break it could choose.
 * A host reports those lines as its residue.
 */
export const DEFAULTS: Settings = {
  width: 100,
  minLine: 30,
  packSentences: false,
  abbreviations: [],
  spacing: true,
};

/** The settled settings: every field is present. `settle` produces one from `Options`. */
export type Settings = {
  width: number;
  minLine: number;
  packSentences: boolean;
  abbreviations: readonly string[];
  spacing: boolean;
};

export type Options = Partial<Settings>;

/**
 * The two readings of a masked text, which a dialect returns from `mask`.
 *
 * - `restore` gives back every atom and molecule.
 *   Masked length is not rendered length, so everything that measures or emits goes through it.
 * - `pieces` breaks a molecule into its parts, or returns `undefined` for a token that stays whole.
 *   Only the engine calls it: the sentence splitter reads the masked text,
 *   where a molecule is one atom.
 */
export type Masked = {
  restore: (text: string) => string;
  pieces: (token: string) => string[] | undefined;
};

/**
 * One notation, as the seven answers the prose layer cannot give.
 *
 * `engine` calls all seven:
 *
 * - `hideTypography` and `mask` before the text is split into sentences;
 * - `opensBlock` while tokenising;
 * - `escapeLead` when a run becomes a line;
 * - `hideVerbatim`, `contentStart` and `unbreakable` when predicting a rule's verdict.
 *
 * Both `hide…` functions replace character for character.
 * Their callers read column offsets out of the result and apply them to the original,
 * so a substitution that changed a length would move every mark after it.
 * `blind` builds such a function from a pattern.
 */
export type Dialect = {
  /** Hides every atom and molecule behind a placeholder, and returns both readings. */
  mask: (text: string) => { masked: string; view: Masked };
  /** Tells whether this token, moved to the start of a line, opens a block. */
  opensBlock: (token: string) => boolean;
  /** Escapes a block marker a reflow left at a body's start, so that it renders as itself. */
  escapeLead: (body: string) => string;
  /** Returns the line with its verbatim spans (code) blinded, length preserved. */
  hideVerbatim: (line: string) => string;
  /** Returns the line with everything the typography substitution must not read blinded. */
  hideTypography: (line: string) => string;
  /**
   * Returns the column where a line's prose begins, past the notation's own markers:
   * a quote marker or a list bullet in Markdown, a `*` continuation in a docblock.
   * The orphan check in `wouldResplit` reads the first character of the prose at that column.
   */
  contentStart: (line: string) => number;
  /**
   * Returns the spans of `text` a sentence boundary must not fall inside.
   * In Markdown that is an emphasis or strong span,
   * where a break would leave a delimiter unclosed on either line.
   * The list is passed to `sentencesOf` as it is.
   */
  unbreakable: (text: string) => Span[];
};

/**
 * Matches a token that opens on orphan punctuation, which must never open a wrapped line.
 * `SEMBR001` reads the first character of a line,
 * so `».` and `?)` are refused as a bare `»` is.
 * `tokenize` glues the token onto the word before, the space kept.
 */
const ORPHAN_LEAD = new RegExp(`^[${ORPHAN_PUNCTUATION}]`);

/** The rendered length of a run of tokens behind `prefix`. */
const rendered = (prefix: string, tokens: readonly string[]) => `${prefix}${tokens.join(' ')}`.length;

/** One side of a cut: the prefix it is rendered behind, and the columns it must stay within. */
type Side = { prefix: string; min: number; max: number };

/** No constraint on a side of a cut: any length, no prefix of its own. */
const ANY: Side = { prefix: '', min: 0, max: Number.POSITIVE_INFINITY };

/**
 * Finds the latest place to cut `tokens` so that both sides are acceptable.
 * Returns `tokens.length` when there is none.
 *
 * Each side states the prefix it is rendered behind and the range of columns it may span.
 * Bound both: a cut that checks only its head can leave a tail over the width.
 *
 * `head.min` also ends the scan, because the head only shrinks as the cut moves back.
 *
 * `onBoundary` requires the cut to fall after a token that matches `BOUNDARY`.
 * Only the last resort of the stranded-tail repair in `wrap` turns it off.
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
 * Binds one dialect and one document's settings, and returns `lines`.
 *
 * Both are fixed for a whole document, so no inner function takes them as arguments.
 * `lines` is the only function returned.
 * It owns the order of masking, packing and wrapping, so no host writes that sequence again.
 */
export function engine(dialect: Dialect, settings: Settings) {
  const { width, minLine } = settings;

  /**
   * Splits `text` into tokens for wrapping: words,
   * with anything that must not open a line glued to the word before.
   *
   * A molecule is one token unless it is too long.
   * `tooLong` is asked of the restored span, because only the caller knows the prefix of the line.
   * `view.pieces` then says whether the token may be split at all.
   * A molecule that fits stays whole and moves to the next line as an atom does.
   *
   * The delimiters of a split molecule stay on its first and last piece,
   * so a break never lands against one.
   * The pieces are glued like any other word:
   * a `;` inside a span is reattached to the word before it.
   */
  const tokenize = (text: string, view: Masked, tooLong: (span: string) => boolean) => {
    const tokens: string[] = [];
    const push = (token: string) => {
      if (tokens.length > 0 && (ORPHAN_LEAD.test(token) || dialect.opensBlock(token))) {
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
  };

  /**
   * Tells whether a conforming rule would refuse this finished line.
   * It checks two properties: the line opens on orphan punctuation, or a sentence ends inside it.
   *
   * It blinds only the dialect's verbatim spans.
   * A host's rule usually blinds more, such as link destinations and inline HTML.
   * So this check sees more than the rule does, and it can only over-flag.
   * Over-flagging falls back to a long line.
   * It never emits a line the rule rejects.
   *
   * A wrapped line is read without the rest of its sentence.
   * A boundary inside a parenthetical `( … ? … )` or after a bare abbreviation stays
   * mid-sentence in the whole block.
   * A wrapped line that starts just after it opens on a capital and reads as a fresh sentence.
   * The unbroken sentence keeps the context, so `wrap` falls back to it.
   *
   * When sentences are packed, the second property is not checked.
   * Every packed line holds a mid-line sentence end,
   * so checking it would make `wrap` emit every group unbroken.
   * The host's rule stands aside in that case too:
   * `markdownlint-rule-sembr` turns `SEMBR003` off under `semantic-breaks-only`.
   */
  const wouldResplit = (line: string): boolean => {
    const masked = dialect.hideVerbatim(line);
    // The orphan check reads the first character of the prose, past the dialect's markers.
    if (ORPHAN_PUNCTUATION.includes(masked[dialect.contentStart(masked)])) return true;
    if (settings.packSentences) return false;
    return midLineEnds(masked, settings.abbreviations, dialect.unbreakable(masked)).length > 0;
  };

  /**
   * Wraps one sentence, preferring the latest clause boundary that fits.
   * If a rule would flag any wrapped line, it emits the sentence unbroken.
   * A long line is valid semantic-line-break output,
   * and an unbroken sentence carries the context that stops the rule re-splitting it.
   *
   * Lines are built as runs of tokens, because the stranded-tail repair re-cuts two of them.
   * `tokenize` glues punctuation onto the word before with a space.
   * Splitting a finished line on spaces would undo that and could open the next line on a `».`.
   */
  const wrap = (text: string, firstPrefix: string, contPrefix: string, view: Masked): string[] => {
    // A span that cannot fit behind the continuation prefix cannot fit any line of this wrap.
    // Measure it behind that prefix, not against the width alone.
    const tokens = tokenize(text, view, (span) => contPrefix.length + span.length > width);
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

    // The stranded-tail repair.
    // The loop refuses a break earlier than `minLine`, so every run but the last spans at least
    // that. The last run takes the remainder, so a sentence that overruns by a few characters
    // ends on a fragment. "Short" is measured in columns, like every other bound here.
    //
    // The repair re-cuts the last two runs together, in three preferences.
    //
    // First, a clause boundary, with no `minLine` floor on the head.
    // A boundary the forward pass had already passed can then take the break:
    // `…MERCHANTABILITY,` gets it and not `…PURPOSE AND`.
    //
    // Failing that, the two runs joined, but only while they fit the width.
    // A short tail is a blemish. A line past the caller's limit fails a length check.
    // Measured over 42 documents at width 120,
    // the repair without that cap took lines over the limit from 17 to 56.
    //
    // Failing both, a fill.
    // Item 6 of the spec permits a break the column chose to satisfy a length constraint.
    // The strand it replaces is a column-chosen break too, so the option without an orphan wins.
    // A sentence with no internal punctuation is what reaches this case, and it is one to rewrite.
    const last = runs.length - 1;
    const strand = runs.length > 1 ? rendered(prefixAt(last), runs[last]) : minLine;
    if (strand < minLine) {
      const joined = [...runs[last - 1], ...runs[last]];
      // Both sides are bounded, and each is measured behind its own prefix.
      const tail = { prefix: contPrefix, min: minLine, max: width };
      // The head may go below `minLine` for a clause boundary (item 5 of the spec),
      // but never below the strand it replaces.
      const head = { prefix: prefixAt(last - 1), min: strand, max: width };
      const fits = rendered(head.prefix, joined) <= width;
      let cut = latestCut(joined, { head, tail });
      if (cut === joined.length && !fits) {
        // A fill gets no such allowance, so the head returns to `minLine`.
        // A sentence barely over the width has no room for both ends:
        // no cut exists and the strand stays.
        cut = latestCut(joined, { head: { ...head, min: minLine }, tail, onBoundary: false });
      }
      if (cut < joined.length) runs.splice(-2, 2, joined.slice(0, cut), joined.slice(cut));
      else if (fits) runs.splice(-2, 2, joined);
    }

    const lines = runs.map((run, i) => prefixAt(i) + dialect.escapeLead(run.join(' ')));
    if (lines.length > 1 && lines.some((line) => wouldResplit(line))) {
      return [firstPrefix + dialect.escapeLead(tokens.join(' '))];
    }
    return lines;
  };

  /**
   * Tells whether `raw` fits on the last line `open` will be wrapped onto.
   *
   * It measures the restored text, not the masked one.
   * `mask` puts a code span or an emphasis run behind a short placeholder,
   * so `**Google**` measures as three columns rather than ten.
   * `wrap` restores before measuring too.
   * The two must agree, or the packing overruns the width.
   */
  const fitsAfter = (open: string, raw: string, prefix: string, contPrefix: string, view: Masked): boolean => {
    if (view.restore(`${prefix}${open} ${raw}`).length <= width) return true;
    const lines = wrap(open, prefix, contPrefix, view);
    // A single line means the group did not fit at all, so there is no tail to fill.
    if (lines.length === 1) return false;
    return view.restore(`${lines.at(-1)} ${raw}`).length <= width;
  };

  /**
   * Packs the sentences of one run into the units `wrap` will see.
   *
   * Consecutive sentences share a unit while they fit the width,
   * so a break falls between two sentences only when one is needed.
   *
   * Greedy packing needs no ranking of boundaries.
   * A group either fits and is emitted whole, or holds a single sentence that overruns,
   * which `wrap` breaks at a clause.
   * So every break between groups falls at a sentence end,
   * and every break inside a group falls where `wrap` already prefers.
   *
   * A candidate is measured against the line the group will end on, not against the whole group.
   * Measured against the whole,
   * a group that has overrun once could never take another sentence,
   * however much room its last line has.
   * No rule reports that needless break, because `SEMBR003` stands aside under this doctrine.
   * `fitsAfter` asks `wrap` for that last line, and only when the group no longer fits one line.
   */
  const packSentences = (nodes: Sentence[], firstPrefix: string, contPrefix: string, view: Masked): string[] => {
    const raws = nodes.map((node) => node.raw.trim()).filter((raw) => raw !== '');
    const groups: string[] = [];
    for (const raw of raws) {
      const prefix = groups.length > 1 ? contPrefix : firstPrefix;
      const open: string | undefined = groups.at(-1);
      if (open !== undefined && fitsAfter(open, raw, prefix, contPrefix, view)) {
        groups[groups.length - 1] = `${open} ${raw}`;
      } else {
        groups.push(raw);
      }
    }
    return groups;
  };

  /**
   * Reflows one run of prose into its finished lines.
   *
   * It takes five steps: apply the typography the dialect says is readable,
   * mask what must not be split, split into sentences,
   * pack them if the settings say so, and wrap each unit.
   *
   * `firstPrefix` is rendered before the run's first line, `contPrefix` before every later one.
   *
   * `sentencesOf` is given an empty `unbreakable` list,
   * because the dialect has just masked every such span.
   * `dialect.unbreakable` is for a reader of an unmasked line: a host's rule, and `wouldResplit`.
   */
  const lines = (text: string, firstPrefix: string, contPrefix: string): string[] => {
    // Typography comes before masking, and is read through the dialect's own narrowing.
    // Masking hides an emphasis run as one atom, and a sentence can end inside one.
    // The non-breaking space must also be in place before `tokenize` splits,
    // so that the mark cannot land at the head of a line.
    const typeset = settings.spacing ? spaced(text, dialect.hideTypography(text)) : text;
    const { masked, view } = dialect.mask(typeset);
    const nodes = sentencesOf(masked, settings.abbreviations, []);
    const units = settings.packSentences
      ? packSentences(nodes, firstPrefix, contPrefix, view)
      : nodes.map((node) => node.raw);
    const out: string[] = [];
    let prefix = firstPrefix;
    for (const unit of units) {
      out.push(...wrap(unit, prefix, contPrefix, view));
      prefix = contPrefix;
    }
    return out;
  };

  return { lines };
}

/**
 * Settles the options a caller stated, reading each field past an explicit `undefined`.
 *
 * `{ ...DEFAULTS, ...options }` would keep an explicit `undefined` as a value.
 * Every `rendered(...) > undefined` is false, so the engine would wrap nothing and report nothing.
 */
export const settle = (options: Options = {}): Settings => ({
  width: options.width ?? DEFAULTS.width,
  minLine: options.minLine ?? DEFAULTS.minLine,
  packSentences: options.packSentences ?? DEFAULTS.packSentences,
  abbreviations: options.abbreviations ?? DEFAULTS.abbreviations,
  spacing: options.spacing ?? DEFAULTS.spacing,
});

/**
 * Builds a length-preserving blinding:
 * every match of `pattern` is replaced character for character.
 * The column offsets a caller reads out of the result still address the original.
 * Both of a dialect's `hide…` answers take this shape.
 */
export const blind =
  (pattern: RegExp) =>
  (line: string): string =>
    line.replace(pattern, (span) => 'x'.repeat(span.length));
