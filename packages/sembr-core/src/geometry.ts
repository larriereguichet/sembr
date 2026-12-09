/**
 * The geometry: where a line may break, and nothing about the notation it is written in.
 *
 * This layer knows sentences, clauses and columns.
 * It does not know Markdown, and that is the seam:
 * everything notation-specific arrives as a `Dialect`, so a second host — code comments,
 * say — writes one of those and inherits every decision made here.
 * The three questions the engine asks its dialect are the three places this file would
 * otherwise have had to name Markdown.
 */

import type { Sentence, Span } from './sentences.ts';
import { BOUNDARY, midLineEnds, ORPHAN_PUNCTUATION, sentencesOf } from './sentences.ts';
import { spaced } from './spacing.ts';

/**
 * The settings: three numbers that decide where a line may break,
 * and the one list that decides where a sentence ends.
 *
 * - `width` is what a line aims at. `wrap` breaks when the next token would pass it, so
 * no line it chose to break is longer than that.
 * - `packSentences` lets consecutive sentences share a line while they fit it. The engine
 * takes the geometric permission, not the doctrine's name:
 * `sembr-format` turns `SEMBR003`'s `style` into this boolean,
 * so the vocabulary lives beside the rule that declares it and not in the wrapper.
 * - `minLine` is the shortest a line the **column** chose may be, at either end: the
 * earliest such a break may fall, and the shortest remainder the stranded-tail repair will accept.
 *
 * `minLine` never bounds a break the *meaning* chose.
 * A clause that ends after six columns earns its own line —
 * that is what semantic line breaks are —
 * so the repair lifts the floor when it has a real boundary to cut on,
 * and keeps it when all it has is a fill.
 * The number exists to stop short lines nobody meant, not short lines.
 *
 * The hunt for a boundary goes backwards, never forwards,
 * which is why the caller's column limit should arrive here *as* the width rather
 * than discounted by some margin.
 * Discounting looks prudent and costs: it leaves columns of the limit permanently unused,
 * breaking every `width` characters where the limit allowed more.
 *
 * **The spec does not forbid a break the column chose**, and this docblock said it did.
 * Its item 6 explicitly permits one "in order to clarify grammatical structure or satisfy line
 * length constraints", and the only MUST NOT touching any of this is item 2, the rendered output.
 * Preferring a boundary is this formatter's bias, and `STYLE-GUIDE.md`'s;
 * it is not a conformance requirement —
 * which matters when the choice is between two bad breaks rather than
 * between a good one and a bad one.
 *
 * **There was a third number, a lookback bounding the backwards hunt, and it was two mistakes.**
 * Measured over a 42-document corpus at width 120:
 * widening it from 30 to 90 took breaks landing on a clause boundary from 48 % to 67 % and lines
 * ending on a function word — an article or a conjunction, where no clause ends,
 * so the column chose that break — from 174 to 46.
 * It cost ten lines over the limit and no orphans at all.
 * So the bound was simply too tight, and past 90 the gain stops (44 at a lookback of
 * 110) while orphans return.
 *
 * The second mistake is why 90 is where it stops:
 * at this width that is a floor of 30, which is `minLine`.
 * The floor and the repair's threshold forbid the same thing — a line too short to be a line —
 * one at the head, one at the tail.
 * One number says it, and the measured stopping point and the principled one coincide.
 *
 * `minLine` is absolute, so it is 30 % of a line at width 100 and 15 % at 200:
 * these defaults are tuned for widths near 100, and a width far from it wants its own.
 *
 * Two of them are the language's rather than the layout's,
 * and they travel here because every function that reads them already receives this object.
 *
 * - `abbreviations` **adds to** `DEFAULT_ABBREVIATIONS` rather than replacing it, as
 * `SEMBR003`'s own parameter does.
 * The rule and the formatter have to agree about where a sentence ends,
 * or a configuration silently buys a break the reflow makes and the rule does not report.
 * - `spacing` applies `SEMBR002`'s substitution, so one pass leaves a French document
 * satisfying both rules.
 * Off, the ordinary spaces are kept —
 * which is what a repository that writes `SEMBR002: false` has asked for.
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
 * Everything the engine needs, settled: no field is optional here,
 * `reflow` having already read each one past an explicit `undefined`.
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
 * `restore` gives back any atom or molecule, for anyone measuring or emitting —
 * masked length is not rendered length, so everything that measures goes through it.
 * `pieces` breaks a molecule into its parts, and belongs to the geometry layer alone:
 * the sentence splitter reads the masked text, where a molecule is one atom.
 *
 * This pair is the type a dialect publishes.
 * A masking that answered only `restore` would make every caller guess which spans it may split,
 * and a masking that took the width would put a layout number inside the
 * splitter's view of the document.
 */
export type Masked = {
  restore: (text: string) => string;
  pieces: (token: string) => string[] | undefined;
};

/**
 * **One notation, stated as the handful of answers the prose layer cannot give.**
 *
 * `engine` below calls five of these — `opensBlock` while tokenising,
 * `escapeLead` when a run becomes a line, and `hideVerbatim`,
 * `contentStart` and `unbreakable` when predicting the rule's own verdict —
 * and those five are the whole of what wrapping needs to know about Markdown,
 * or about any other notation a host writes a dialect for.
 *
 * The other two are not called from here:
 * a host's own driver masks the text before handing it over (`mask`)
 * and narrows the typography reading (`hideTypography`).
 * They belong in this type all the same,
 * because the contract is what a second host must implement,
 * not what this file happens to reach for — one object to write, one object to receive.
 *
 * **Both `hide…` functions replace character for character.**
 * The callers read column offsets out of the result and apply them to the original,
 * so a substitution that changed a length would move every mark after it.
 */
export type Dialect = {
  /** Hide every atom and molecule behind a placeholder, and give back both readings. */
  mask: (text: string) => { masked: string; view: Masked };
  /** Would this token, moved to the start of a line, open a block and change the render? */
  opensBlock: (token: string) => boolean;
  /** Escape a block marker a reflow left at a body's start, so it renders as itself. */
  escapeLead: (body: string) => string;
  /** The line with its verbatim spans — code — blinded, length preserved. */
  hideVerbatim: (line: string) => string;
  /** The line with everything the typography substitution must not read blinded. */
  hideTypography: (line: string) => string;
  /**
   * The column where a line's prose begins, the notation's own markers passed over —
   * a blockquote marker and a list bullet in Markdown, a `*` continuation in a docblock.
   * What reads it is the orphan check,
   * which asks what the *first character of the prose* is and would otherwise find a `>`.
   */
  contentStart: (line: string) => number;
  /**
   * The spans of `text` a sentence boundary may not fall inside:
   * an emphasis or strong span in Markdown,
   * where a break would leave a delimiter unclosed on either line.
   * Handed straight to `sentencesOf`, which is why it is a span list and not a predicate.
   */
  unbreakable: (text: string) => Span[];
};

/**
 * A token whose first character is orphan punctuation must never open a wrapped line —
 * SEMBR001 reads that first character, so `».` and `?)` are as unwelcome as a bare `»`.
 * It is glued onto the word before, the space kept.
 */
const ORPHAN_LEAD = new RegExp(`^[${ORPHAN_PUNCTUATION}]`);

/** The rendered length of a run of tokens behind `prefix`. */
const rendered = (prefix: string, tokens: readonly string[]) => `${prefix}${tokens.join(' ')}`.length;

/** One side of a cut: the prefix it is rendered behind, and the columns it must stay within. */
type Side = { prefix: string; min: number; max: number };

/** No constraint on a side of a cut: any length, no prefix of its own. */
const ANY: Side = { prefix: '', min: 0, max: Number.POSITIVE_INFINITY };

/**
 * The latest place to cut `tokens` so that **both sides** are acceptable,
 * or `tokens.length` for "there is none" — which means fill to the width when wrapping,
 * and leave the runs as they are when repairing.
 *
 * A cut has two sides, so each is described the same way:
 * the prefix it will be rendered behind, and the range of columns it may span.
 * Bounding only the head is what let the repair emit a 108-column tail under a 100-column ceiling,
 * from a 9-column head — both sides of one cut, only one of them checked.
 *
 * `head.min` is also the scan's lower bound,
 * so it ends the loop rather than skipping a candidate:
 * the head only shrinks as the cut moves back.
 *
 * `onBoundary` requires the cut to fall where the sentence turns.
 * True for every call but one, the repair's last resort,
 * where there is no boundary to be had and the only remaining choice is between
 * two breaks the column picked.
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
 * The engine: one notation and one document's settings bound, and `lines` out of it.
 *
 * Both arguments are fixed for a whole document,
 * and every function below read them from its own parameter list before —
 * the dialect because the notation was hard-coded,
 * the settings because they were threaded through five signatures.
 * Bound once here, the two things that never vary within a run stop being arguments,
 * and the seam has somewhere to be stated:
 * a test hands this a dialect of ninety lines and the geometry runs on it.
 *
 * It returns one function and not four.
 * `wrap`, `packSentences` and the masking used to be the host's to sequence,
 * which made the sequence a thing every host would write again.
 */
export function engine(dialect: Dialect, settings: Settings) {
  const { width, minLine } = settings;

  /**
   * Tokens for wrapping: words, with anything that must not open a line reattached.
   *
   * **An emphasis span is one token until it cannot be one.**
   * `tooLong` is the caller's question, asked of the restored span,
   * because only the caller knows the prefix the line will carry;
   * `view.pieces` is the masking's answer about which tokens may be split at all.
   * A span that fits is left whole and moves to the next line as any atom does,
   * so nothing moves for spans that do not need it.
   *
   * The delimiters ride on the first and last word, since that is where they sit,
   * so a break can never land against one.
   * The orphan and block-marker gluing then runs over the pieces like any other word:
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
   * Would a conforming rule refuse this finished line?
   * Two properties, and both are this layer's own: the line opens on orphan punctuation,
   * or a sentence ends inside it.
   *
   * It blinds the dialect's verbatim spans, where a host's rule typically blinds more —
   * link destinations, inline HTML — and that is the safe direction: this sees more,
   * so it can only over-flag and fall back to a long line, never emit a line the rule rejects.
   * So `wrap` enforces the lockstep by construction rather than predicting
   * sentence-splitter's context behaviour.
   *
   * A boundary inside a parenthetical `( … ? … )` or a bare abbreviation stays mid-sentence in the
   * whole block, but a wrapped line that starts on it reads the fragment as a fresh sentence (it
   * opens on a capital); the same line unbroken keeps the context,
   * so the fallback is to stop wrapping this sentence.
   *
   * **When sentences are packed the second property is suspended**,
   * because the host's rule for it stands aside too —
   * `markdownlint-rule-sembr` turns `SEMBR003` off under `semantic-breaks-only`.
   * Every packed line holds a mid-line sentence end by definition,
   * so leaving it in made the bail-out fire on each one and emit the whole group unbroken:
   * a 98-column line under a width of 60.
   * Deferring to a rule that stands aside is deferring to nothing.
   */
  const wouldResplit = (line: string): boolean => {
    const masked = dialect.hideVerbatim(line);
    // The first character of the prose, which is why the dialect is asked where that is.
    if (ORPHAN_PUNCTUATION.includes(masked[dialect.contentStart(masked)])) return true;
    if (settings.packSentences) return false;
    return midLineEnds(masked, settings.abbreviations, dialect.unbreakable(masked)).length > 0;
  };

  /**
   * Wrap one sentence, preferring the latest clause boundary that fits — then,
   * if any wrapped line is one the rule would flag, emit the sentence unbroken.
   * A long line is valid semantic-line-break output,
   * and an unbroken sentence carries the context that stops the rule re-splitting it.
   *
   * Lines are built as token runs rather than strings because the stranded-tail repair below has to
   * re-cut two of them, and `tokenize` glues punctuation onto the word before with a space —
   * so splitting a finished line back on spaces would un-glue it and could
   * open the next line on a `».`.
   */
  const wrap = (text: string, firstPrefix: string, contPrefix: string, view: Masked): string[] => {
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

    const lines = runs.map((run, i) => prefixAt(i) + dialect.escapeLead(run.join(' ')));
    if (lines.length > 1 && lines.some((line) => wouldResplit(line))) {
      return [firstPrefix + dialect.escapeLead(tokens.join(' '))];
    }
    return lines;
  };

  /**
   * Does `raw` fit behind the last line `open` will be wrapped onto?
   *
   * **Measured restored, not masked.**
   * `mask` stands a code span or an emphasis run behind a placeholder —
   * a private-use delimiter, the atom's index, a private-use delimiter —
   * so `**Google**` measures as three columns rather than ten,
   * and a group that fit on paper came out 124 columns wide.
   * `wrap` restores before measuring too;
   * this has to agree with it or the packing undoes the ceiling.
   */
  const fitsAfter = (open: string, raw: string, prefix: string, contPrefix: string, view: Masked): boolean => {
    if (view.restore(`${prefix}${open} ${raw}`).length <= width) return true;
    const lines = wrap(open, prefix, contPrefix, view);
    // A single line means the group did not fit at all, so there is no tail to fill.
    if (lines.length === 1) return false;
    return view.restore(`${lines.at(-1)} ${raw}`).length <= width;
  };

  /**
   * The sentences of one run, packed into the units `wrap` will see.
   *
   * Consecutive sentences are packed while they fit the width,
   * so a break between two of them happens **only when one is needed** —
   * which is the whole of that doctrine.
   * The caller decides whether to pack at all; this function only packs,
   * where it used to take the doctrine's name and return its input unchanged in half its calls.
   *
   * Packing greedily is also why no ranking of boundaries is needed, and I expected to owe one.
   * A group either fits, and is emitted whole with no break at all,
   * or holds a single sentence that overruns, which `wrap` then breaks at a clause.
   * So every break between groups falls at a sentence end by construction,
   * and every break inside a group falls where `wrap` already prefers.
   *
   * **A candidate is measured against the line the group will *end* on,
   * not against the whole group.** Measured against the whole,
   * a group that once overran could never take another sentence however much room its last line
   * had: a break landed between two sentences where none was needed,
   * which is the one thing this doctrine is defined as not doing — and nothing lints it,
   * `SEMBR003` standing aside here by design.
   * The tail is asked of `wrap`, not predicted, because `wrap` is what will produce it;
   * and only when the whole group no longer fits one line,
   * which is the common case and the cheap test.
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
   * **One run of prose in, its finished lines out — the whole of what a host asks for.**
   *
   * Five steps, and not one of them is a notation's:
   * apply the typography the dialect says is readable, mask what must not be split,
   * split into sentences, pack them if the doctrine says to, wrap each unit.
   * A host's driver used to hold this sequence,
   * which meant the second host owed a copy of it and the two could drift —
   * and it is also what made `Dialect` a type that documented two members rather than calling them.
   *
   * `firstPrefix` is what the run's first line is rendered behind,
   * `contPrefix` every line after it.
   * Only the first unit gets `firstPrefix`: once anything is emitted,
   * the run is a continuation of itself.
   *
   * **The masked text holds nothing unbreakable, by construction**,
   * so `sentencesOf` is given an empty list rather than asked to find spans in text the dialect
   * has just hidden them from.
   * It was handed `dialect.unbreakable(masked)` here,
   * which measured empty on 98 of 98 blocks of this repository's own corpus and cost one parse of
   * the block each time — 6 % of a packed reflow.
   * The stitch it feeds is for a host reading an *unmasked* line,
   * which is the rule's path and not this one.
   */
  const lines = (text: string, firstPrefix: string, contPrefix: string): string[] => {
    // **Typography before masking, and read through the dialect's own narrowing.** Masking
    // hides an emphasis run as one atom, and a sentence can end inside one, so the masked
    // text is the wrong view for typography. Before masking, so the non-breaking space is
    // in place when `tokenize` splits and the mark cannot land at the head of a line.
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
 * The settings a caller stated, settled — every field read past an explicit `undefined`.
 *
 * `{ ...DEFAULTS, ...options }` would read an explicit `undefined` as a value:
 * every `rendered(...) > undefined` is false,
 * so the formatter wrapped nothing and reported nothing.
 * A caller writing `format(src, { width: opts.width })` with the option absent got a reflow
 * that did nothing, silently.
 *
 * Exported because `engine` demands a settled object and only this produces one:
 * the Markdown host held these seven lines privately,
 * and the comment host's test had already written the spread form this exists to forbid.
 */
export const settle = (options: Options = {}): Settings => ({
  width: options.width ?? DEFAULTS.width,
  minLine: options.minLine ?? DEFAULTS.minLine,
  packSentences: options.packSentences ?? DEFAULTS.packSentences,
  abbreviations: options.abbreviations ?? DEFAULTS.abbreviations,
  spacing: options.spacing ?? DEFAULTS.spacing,
});

/**
 * A length-preserving blinding, which is the shape both of a dialect's `hide…` answers take:
 * every match replaced character for character,
 * so the column offsets a caller reads out of the result still address the original.
 *
 * Stated once because the invariant was stated once in prose and implemented four times,
 * and because every dialect owes two of them — a third notation would have written it twice more.
 */
export const blind =
  (pattern: RegExp) =>
  (line: string): string =>
    line.replace(pattern, (span) => 'x'.repeat(span.length));
