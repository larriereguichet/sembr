/**
 * Where a sentence ends and where a clause turns, in prose of any notation.
 *
 * A lint rule reads a single output line, and a formatter reads the whole joined block.
 * `sentence-splitter` is context-sensitive, so both must call it the same way.
 * If they diverge, the formatter emits a line the rule then rejects.
 * Sharing this module keeps them in lockstep.
 *
 * The lockstep holds on formatter output only:
 * the formatter never emits a line that the rule, reading it alone, would split again.
 * On hand-written input the rule is stricter.
 * An emphasis span that opens on one line and closes on another is unclosed on either line alone.
 * `sentencesOf` cannot see it there, so the rule still flags a mid-line end.
 *
 * The notation's own grammar is not here.
 * A quote marker, a hard break or an emphasis span belongs to the host that speaks the notation.
 * `Dialect` in `./geometry.ts` lists what a host answers.
 */
import { DefaultAbbrMarkerOptions, split as splitSentences } from 'sentence-splitter';

/** A half-open pair of offsets: `[0]` is the start, `[1]` the first offset past the end. */
export type Span = [number, number];

/**
 * A sentence as `sentencesOf` merges them.
 * It can join two `sentence-splitter` nodes: after an abbreviation, across an unbreakable span,
 * or before an orphaned mark.
 * `extend` keeps `raw` and `range` in step.
 */
export type Sentence = { type: 'Sentence'; raw: string; range: Span };

/**
 * A sentence end that falls mid-line: `end` is the offset just past it,
 * `gap` the whitespace that follows.
 * A host's rule turns it into a break.
 * `wouldResplit` in `./geometry.ts` only counts them.
 */
export type MidLineEnd = { end: number; gap: string };

/**
 * Punctuation that closes a clause and so must never open a line.
 * `SEMBR001` rejects a line that opens on one of these,
 * and the formatter glues them to the word before so that it never emits such a line.
 * Both read this one definition.
 */
export const ORPHAN_PUNCTUATION = ':;!?»,)';

/** What may trail a boundary mark: a closing quote or bracket, then an emphasis delimiter. */
const CLOSING = `["»)\\]]?\\*{0,2}$`;

/**
 * Matches a token that ends on a boundary of meaning:
 * a sentence-final mark or a clause mark of the spec's item 5 (`,` `;` `:` `—`),
 * then any closing quote, bracket or emphasis delimiter that trails it.
 *
 * The engine picks its breaks with it, and `SEMBR005` exempts a line that ends on one.
 * One copy keeps the formatter and the rule reading a boundary the same way.
 */
export const BOUNDARY = new RegExp(`[.!?;:,—»)\\]]${CLOSING}`);

/**
 * Matches a boundary that closes more than a comma: a sentence end, `;`, `:` or a dash.
 * The engine prefers one to a later comma, so a list opened by a colon is not cut after its first item.
 * The ranking is this package's: item 5 of the spec lists the four clause marks as equals.
 * It shares `BOUNDARY`'s tail, so the two read a closing quote or bracket the same way.
 */
export const STRONG = new RegExp(`[.!?;:—]${CLOSING}`);

/**
 * Abbreviations added to `sentence-splitter`'s built-in English list:
 * the stops French writes mid-sentence, and `e.g.` and `i.e.`, which that list lacks.
 * The rest of the tool is language-agnostic.
 * `etc.` stays out, because it can end a sentence.
 *
 * The rule and the formatter both start from this list,
 * and `SEMBR003`'s `abbreviations` adds to it on both sides.
 * An abbreviation every corpus needs belongs here.
 * One a single repository needs belongs in its configuration.
 */
export const DEFAULT_ABBREVIATIONS = ['e.g.', 'i.e.', 'p.', 'ex.', 'cf.', 'réf.', 'env.', 'M.', 'Mme', 'éd.'];

/**
 * The closed classes a clause never ends on: articles, prepositions,
 * conjunctions and pronouns, in English and French.
 * A host's `function_words` adds to the list, which is how a third language joins.
 *
 * A line ending on one of these broke mid-clause, since no clause closes on `the` or `et`.
 * Followed by punctuation, the word is at a boundary and the tell does not apply.
 * `BOUNDARY` decides that.
 */
export const DEFAULT_FUNCTION_WORDS = [
  // English
  'a',
  'an',
  'the',
  'and',
  'or',
  'but',
  'nor',
  'so',
  'yet',
  'if',
  'as',
  'than',
  'that',
  'of',
  'to',
  'in',
  'on',
  'at',
  'by',
  'for',
  'with',
  'from',
  'into',
  'onto',
  'over',
  'under',
  'between',
  'through',
  'during',
  'without',
  'within',
  'about',
  'against',
  'it',
  'its',
  'this',
  'these',
  'those',
  'their',
  'his',
  'her',
  'our',
  'your',
  'whose',
  'which',
  'who',
  'whom',
  // French
  'le',
  'la',
  'les',
  'un',
  'une',
  'des',
  'du',
  'de',
  'au',
  'aux',
  'à',
  'et',
  'ou',
  'ni',
  'mais',
  'donc',
  'car',
  'que',
  'qui',
  'dont',
  'où',
  'en',
  'dans',
  'sur',
  'sous',
  'par',
  'pour',
  'avec',
  'sans',
  'vers',
  'chez',
  'entre',
  'depuis',
  'pendant',
  'ce',
  'cet',
  'cette',
  'ces',
  'son',
  'sa',
  'ses',
  'leur',
  'leurs',
  'notre',
  'votre',
];

/** `sentence-splitter` options with `abbreviations` folded into its own list. */
function abbrOptions(abbreviations: readonly string[]) {
  return {
    AbbrMarker: {
      language: {
        ...DefaultAbbrMarkerOptions.language,
        ABBREVIATIONS: [...DefaultAbbrMarkerOptions.language.ABBREVIATIONS, ...abbreviations],
      },
    },
  };
}

/**
 * Matches the character that must precede an abbreviation for it to count as one.
 * `\s` already matches the non-breaking and thin spaces French sets around its punctuation.
 */
const WORD_BOUNDARY = /[\s(«"']/;

/**
 * Tells whether `text` ends with a known abbreviation on a word boundary.
 *
 * `sentence-splitter` ends a sentence at `cf. ADR-0065`,
 * because it cannot tell a proper noun from a fresh sentence.
 * `sentencesOf` uses this answer to stitch the two fragments back.
 *
 * Only the passed list is consulted, not `sentence-splitter`'s own English defaults.
 * So an English look-alike (`Al.`, `No.`, `Co.`, `St.`) does not swallow a real sentence break,
 * and `0.2.0.`, in no list, still splits.
 */
function endsWithAbbreviation(text: string, abbreviations: readonly string[]): boolean {
  const trimmed = text.trimEnd();
  return abbreviations.some((abbr) => {
    if (!trimmed.endsWith(abbr)) return false;
    const before = trimmed.at(-abbr.length - 1);
    return before === undefined || WORD_BOUNDARY.test(before);
  });
}

/**
 * Matches the orphan punctuation a fragment opens on, which belongs to the previous sentence:
 * a closer `) ] »` or a clitic `: ; , ! ?`.
 * The mark sat inside a parenthetical or a quotation, or after it (`« … ».`, `« … » !`, `(…) ;`).
 *
 * French sets a space before `! ? ; :`, so the run tolerates spaces between marks.
 * Opening quotes are left out, because `"Bonjour"` and `« … »` open a fragment.
 * `» La`, with no mark after the space, gives back only the `»`.
 */
const CLOSER = new RegExp(`^([${ORPHAN_PUNCTUATION}\\]](?:\\s*[${ORPHAN_PUNCTUATION}\\].…])*)(\\s*)`);

/**
 * Splits `text` into sentences, then stitches four seams.
 * The stitching makes a line the formatter emits a line the rule accepts.
 * A seam is:
 *
 * - a split after a known abbreviation;
 * - a split inside one of `unbreakable`;
 * - a closer or clitic (`) ] » : ; , ! ?`), pulled back onto the previous sentence;
 * - a standalone punctuation node, folded onto the previous sentence.
 *
 * `extra` adds to {@link DEFAULT_ABBREVIATIONS}.
 * Each node keeps `sentence-splitter`'s shape: `type`, `raw`, and a `range` addressing `text`.
 *
 * `unbreakable` lists the spans a sentence boundary must not fall inside.
 * The notation knows them, so the host passes them: see `Dialect.unbreakable` in `./geometry.ts`.
 * It is required, as `extra` is.
 * A default of `[]` would hide a host that forgot to answer,
 * and the result would be a break the rule then reports.
 */
export function sentencesOf(text: string, extra: readonly string[], unbreakable: readonly Span[]): Sentence[] {
  const known = [...DEFAULT_ABBREVIATIONS, ...extra];
  const straddles = (end: number, start: number) => unbreakable.some(([s, e]) => s < start && e > end);
  const push = (start: number, end: number) => merged.push(sentenceAt(text, start, end));
  const extend = (previous: Sentence, end: number) => {
    previous.range = [previous.range[0], end];
    previous.raw = text.slice(previous.range[0], end);
  };
  const merged: Sentence[] = [];
  for (const node of splitSentences(text, abbrOptions(known))) {
    if (node.type !== 'Sentence') {
      // Whitespace between sentences becomes the line break, so it is dropped.
      // `sentence-splitter` also emits a lone `!` or `?` between sentences as a standalone node.
      // Dropping that one would lose the mark, so it is folded onto the previous sentence,
      // with the whitespace in the gap. `SEMBR001` puts orphan punctuation on the line before.
      const previous = merged.at(-1);
      if (previous && node.raw.trim() !== '') extend(previous, node.range[1]);
      continue;
    }
    const previous = merged.at(-1);
    if (previous && (endsWithAbbreviation(previous.raw, known) || straddles(previous.range[1], node.range[0]))) {
      extend(previous, node.range[1]);
      continue;
    }
    const closer = previous && CLOSER.exec(node.raw);
    if (closer) {
      extend(previous, node.range[0] + closer[1].length);
      const rest = node.range[0] + closer[0].length;
      if (rest < node.range[1]) push(rest, node.range[1]);
      continue;
    }
    push(node.range[0], node.range[1]);
  }
  return merged.flatMap((sentence) => afterNumbers(text, sentence, straddles));
}

/**
 * Matches a sentence end `sentence-splitter` does not see: a number, a full stop, then a capital.
 * The splitter never ends a sentence after a number, because `1.` may number a list.
 * Running text has no list marker in the middle of a line, so the whitespace before the number
 * is required, and a number at the start of a sentence is left alone.
 */
const NUMBER_END = /(?<=\s\d(?:[\d.,\u202f]*\d)?\.)\s+(?=\p{Lu})/gu;

/** Builds the sentence that spans `[start, end)` of `text`. */
const sentenceAt = (text: string, start: number, end: number): Sentence => ({
  type: 'Sentence',
  raw: text.slice(start, end),
  range: [start, end],
});

/** Splits a sentence at each `NUMBER_END` that falls outside an unbreakable span. */
function afterNumbers(
  text: string,
  sentence: Sentence,
  straddles: (end: number, start: number) => boolean,
): Sentence[] {
  const out: Sentence[] = [];
  let start = sentence.range[0];
  for (const match of sentence.raw.matchAll(NUMBER_END)) {
    const end = sentence.range[0] + match.index;
    const next = end + match[0].length;
    if (straddles(end, next)) continue;
    out.push(sentenceAt(text, start, end));
    start = next;
  }
  if (out.length === 0) return [sentence];
  out.push(sentenceAt(text, start, sentence.range[1]));
  return out;
}

/**
 * Finds the mid-line sentence ends in `masked`:
 * each place where a sentence closes and another follows on the same line.
 * `SEMBR003` reports this boundary, and `wouldResplit` in `./geometry.ts` refuses to emit it.
 * Both call this function, so they read a mid-line end the same way.
 *
 * `extra` is required and has no default.
 * A default would let a caller split sentences without consulting the configuration,
 * and the tree would be rewritten differently from what the rule reports.
 * Omitted, the spread in `sentencesOf` throws.
 * Pass `[]` where nothing is configured.
 */
export function midLineEnds(masked: string, extra: readonly string[], unbreakable: readonly Span[]): MidLineEnd[] {
  const ends: MidLineEnd[] = [];
  const sentences = sentencesOf(masked, extra, unbreakable);
  for (const sentence of sentences.slice(0, -1)) {
    const end = sentence.range[1];
    const gap = /^\s+/.exec(masked.slice(end))?.[0] ?? '';
    if (gap !== '' && masked.slice(end + gap.length).trim() !== '') ends.push({ end, gap });
  }
  return ends;
}
