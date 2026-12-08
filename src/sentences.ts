/**
 * Sentence splitting and line markup, shared by the lint rule and the formatter.
 *
 * They must agree to the character: the rule reads a single output line, the
 * formatter reads the whole joined block, and `sentence-splitter` is
 * context-sensitive — so any divergence in how they call it shows up as the
 * formatter emitting a line the rule then rejects. Sharing one splitter and one
 * markup grammar is what keeps them in lockstep.
 *
 * The lockstep is on FORMATTER OUTPUT: the formatter never breaks a sentence
 * boundary that a joined line would re-split, so the rule accepts what it emits.
 * On hand-written input the rule is deliberately stricter — an emphasis span that
 * opens on one line and closes on another is unclosed on either line alone, so
 * this function cannot see it there and the rule still flags a mid-line end.
 */
import { parse, postprocess, preprocess } from 'micromark'
import { DefaultAbbrMarkerOptions, split as splitSentences } from 'sentence-splitter'

/**
 * Blockquote markers and list bullets: markup, not the sentence. One definition
 * so the rule and the formatter carve markup from prose the same way.
 */
/**
 * **A half-open offset pair, and the only shape the geometry and the rules share.**
 *
 * An emphasis span is one; so is a sentence's `range`. Stated once because a pair of
 * numbers says nothing about which end is which, and every consumer reads `[0]` as the
 * start and `[1]` as the first offset past the end.
 */
export type Span = [number, number]

/**
 * A sentence as this module merges them, which is not quite `sentence-splitter`'s node:
 * an abbreviation, a straddling emphasis span or an orphaned mark each make two of its
 * nodes one of these. `raw` and `range` are kept in step by `extend`.
 */
export type Sentence = { type: 'Sentence'; raw: string; range: Span }

/**
 * A sentence boundary that falls mid-line, with the whitespace that follows it — which
 * `SEMBR003` turns into a break and `ruleFlags` only counts.
 */
export type MidLineEnd = { end: number; gap: string }

export const LEADING_MARKUP = /^(\s*(?:>\s*)*)((?:[-*+]|\d+[.)])\s+)?/

/**
 * Punctuation that closes a clause and so must never open a line: SEMBR001
 * rejects a line that opens on one of these, and the formatter glues them back
 * so it never emits such a line. One definition keeps the two in step.
 */
export const ORPHAN_PUNCTUATION = ':;!?»,)'

/**
 * A boundary of meaning, at the end of a token: the sentence-final marks, the clause
 * marks of the spec's item 5 (`,` `;` `:` `—`), and the closing delimiters that may trail
 * one.
 *
 * **It lives here so that it can be shared**, which it is not yet: `sembr-format` picks
 * its breaks with it and nothing else reads it. `SEMBR003` would need it to judge a break
 * off a boundary, and under `semantic-breaks-only` it stands aside instead — so no test
 * exercises the pair. The move is the intent, not an invariant: two copies would make the
 * lockstep between formatter and rule a coincidence, and one copy is what makes it
 * possible to be a property later.
 */
export const BOUNDARY = /[.!?;:,—»)\]]["»)\]]?\*{0,2}$/

/**
 * A hard line break: two or more trailing spaces, or a trailing `\`.
 *
 * **It is the author's break, and both tools owe it the same answer.** The formatter keeps
 * it — a flow segment ends there — and `SEMBR005` must not read the line as one the column
 * broke, or it reports a tell no reflow can ever clear, since the reflow is what preserves
 * it. Shared rather than copied for exactly that reason.
 */
export const HARD_BREAK = / {2,}$|\\$/

/**
 * A rule parameter that is an added-to list of strings, or `undefined` if it is not one.
 *
 * **Every element, not just the array.** A non-string element is not inert: `[42]` throws
 * `a.toLowerCase is not a function` inside `sentence-splitter`, and in
 * `DEFAULT_FUNCTION_WORDS`'s `Set` it throws on the same call — an uncaught exception in
 * the middle of a lint rather than a reported error.
 *
 * The one home for the check, which `SEMBR003`'s `abbreviations`, `SEMBR005`'s
 * `function_words` and `config.mjs`'s `abbreviationsOf` all read a list through.
 */
export const stringList = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : undefined

/**
 * Extra abbreviations, added on top of `sentence-splitter`'s built-in English
 * list so a default configuration handles French prose too — these are the stops
 * French writes mid-sentence; the rest of the tool is language-agnostic. Both the
 * rule and the formatter start from this list, so the defaults keep them in step, and
 * `SEMBR003`'s `abbreviations` adds to it on both sides, `sembr-format` reading that key
 * out of the markdownlint configuration as the rule does. An abbreviation every corpus
 * needs belongs HERE; one a single repository needs belongs in its configuration.
 */
export const DEFAULT_ABBREVIATIONS = ['p.', 'ex.', 'cf.', 'réf.', 'env.', 'M.', 'Mme', 'éd.']

/**
 * The closed classes a clause never ends on: articles, prepositions, conjunctions,
 * pronouns. English and French, because those are the two languages this package's own
 * corpus is written in — `function_words` adds to the list rather than replacing it, which
 * is how a third language joins.
 *
 * **The list *is* the rule**, so it is data and not a regex: a line ending on one of these
 * broke mid-clause, since no clause closes on `the` or `et`. Followed by punctuation the
 * word is at a boundary and the tell does not apply, which `BOUNDARY` decides.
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
]

/** `sentence-splitter` options with `abbreviations` folded into its own list. */
function abbrOptions(abbreviations: readonly string[]) {
  return {
    AbbrMarker: {
      language: {
        ...DefaultAbbrMarkerOptions.language,
        ABBREVIATIONS: [...DefaultAbbrMarkerOptions.language.ABBREVIATIONS, ...abbreviations],
      },
    },
  }
}

/**
 * The character before an abbreviation, for it to count as one: a word boundary.
 * `\s` already matches the non-breaking and thin spaces French sets around its
 * punctuation, so nothing more is needed.
 */
const WORD_BOUNDARY = /[\s(«"']/

/**
 * Does `text` end with a known abbreviation on a word boundary? `sentence-splitter`
 * ends a sentence at `cf. ADR-0065` — it cannot tell a proper noun from a fresh
 * sentence — and a known abbreviation stitches the fragments back. It consults only
 * the passed list, not `sentence-splitter`'s own English defaults, so an English
 * look-alike (`Al.`, `No.`, `Co.`, `St.`) does not silently swallow a real sentence
 * break; and `0.2.0.`, in no list, still splits.
 */
function endsWithAbbreviation(text: string, abbreviations: readonly string[]): boolean {
  const trimmed = text.trimEnd()
  return abbreviations.some((abbr) => {
    if (!trimmed.endsWith(abbr)) return false
    const before = trimmed[trimmed.length - abbr.length - 1]
    return before === undefined || WORD_BOUNDARY.test(before)
  })
}

/**
 * The `[start, end)` offsets of every emphasis and strong span in `text`, read
 * from micromark's own event stream — the parser the lint rule already binds to.
 * A real parse, not a delimiter count: `5 * 3` carries no span, `*Attention*`
 * one, and `config_prod` is a word, not an underscore emphasis.
 */
export function emphasisSpans(text: string): Span[] {
  // A leading run of 4+ spaces reads as an indented code block and would hide the
  // emphasis; a wrapped list continuation arrives indented, so parse from the
  // first non-space and shift the offsets back onto the original text.
  const indent = text.length - text.trimStart().length
  const written = parse()
    .document()
    .write(preprocess()(text.slice(indent), undefined, true))
  const events = postprocess(written)
  const spans: Span[] = []
  for (const [kind, token] of events) {
    if (kind === 'enter' && (token.type === 'emphasis' || token.type === 'strong')) {
      spans.push([token.start.offset + indent, token.end.offset + indent])
    }
  }
  // Outermost only: an emphasis nested in a strong is carried inside its atom.
  const encloses = (o: Span, s: number, e: number) =>
    o[0] <= s && o[1] >= e && (o[0] < s || o[1] > e)
  return spans.filter((span) => !spans.some((other) => encloses(other, span[0], span[1])))
}

/**
 * A fragment that opens on punctuation SEMBR001 would call orphaned — a closer
 * `) ] »` or a clitic `: ; , ! ?` — belongs to the previous sentence: the mark sat
 * inside the parenthetical/quotation or after it (`« … ».`, `« … » !`, `(…) ;`).
 * French sets a space before `! ? ; :`, so the run tolerates spaces between marks.
 * Opening quotes are left out (`"Bonjour"` and `« … »` OPEN a fragment); `» La`,
 * with no mark after the space, keeps just the `»`.
 */
const CLOSER = new RegExp(
  `^([${ORPHAN_PUNCTUATION}\\]](?:\\s*[${ORPHAN_PUNCTUATION}\\].…])*)(\\s*)`,
)

/**
 * The sentences of `text`, with three seams stitched so a line the formatter
 * emits is a line the rule accepts:
 *   - a split after a known abbreviation (`extra` adds to {@link DEFAULT_ABBREVIATIONS});
 *   - a split that falls inside an emphasis or strong span;
 *   - a closer or clitic (`) ] » : ; , ! ?`) pulled back onto the sentence before it;
 *   - a standalone punctuation node folded onto the sentence before it.
 *
 * Each node keeps `sentence-splitter`'s shape — `type`, `raw`, and a `range`
 * addressing `text` — so a merged sentence reads exactly as an original.
 */
export function sentencesOf(text: string, extra: readonly string[]): Sentence[] {
  const known = [...DEFAULT_ABBREVIATIONS, ...extra]
  const spans = emphasisSpans(text)
  const straddles = (end: number, start: number) => spans.some(([s, e]) => s < start && e > end)
  const push = (start: number, end: number) =>
    merged.push({ type: 'Sentence', raw: text.slice(start, end), range: [start, end] })
  const extend = (previous: Sentence, end: number) => {
    previous.range = [previous.range[0], end]
    previous.raw = text.slice(previous.range[0], end)
  }
  const merged: Sentence[] = []
  for (const node of splitSentences(text, abbrOptions(known))) {
    if (node.type !== 'Sentence') {
      // Whitespace between sentences is the line break to come, dropped safely.
      // But `sentence-splitter` also emits a lone `!`/`?` between sentences as a
      // standalone node — not whitespace, and dropping it would lose the mark
      // from the output. Fold it onto the previous sentence (SEMBR001 says orphan
      // punctuation belongs to the line before), whitespace in the gap included.
      const previous = merged[merged.length - 1]
      if (previous && node.raw.trim() !== '') extend(previous, node.range[1])
      continue
    }
    const previous = merged[merged.length - 1]
    if (
      previous &&
      (endsWithAbbreviation(previous.raw, known) || straddles(previous.range[1], node.range[0]))
    ) {
      extend(previous, node.range[1])
      continue
    }
    const closer = previous && CLOSER.exec(node.raw)
    if (closer) {
      extend(previous, node.range[0] + closer[1].length)
      const rest = node.range[0] + closer[0].length
      if (rest < node.range[1]) push(rest, node.range[1])
      continue
    }
    push(node.range[0], node.range[1])
  }
  return merged
}

/**
 * The mid-line sentence ends in `masked`: one `{ end, gap }` per place a sentence
 * closes and another follows on the same line — `end` the offset just past it,
 * `gap` the whitespace before the next. This is the boundary SEMBR003 reports and
 * the one the formatter's self-check refuses to emit; sharing it keeps the rule
 * and the formatter reading a mid-line end the same way, by construction.
 *
 * **`extra` is required, and has no default on purpose.** A default would make "split a
 * sentence without consulting the configuration" a legal silent call on the seam that
 * exists to keep the rule and the formatter in step, and the cost of taking it is a tree
 * rewritten differently from what the rule reports. Omitted, the spread throws. Pass `[]`
 * where nothing is configured.
 */
export function midLineEnds(masked: string, extra: readonly string[]): MidLineEnd[] {
  const ends: MidLineEnd[] = []
  const sentences = sentencesOf(masked, extra)
  for (const sentence of sentences.slice(0, -1)) {
    const end = sentence.range[1]
    const gap = /^\s+/.exec(masked.slice(end))?.[0] ?? ''
    if (gap !== '' && masked.slice(end + gap.length).trim() !== '') ends.push({ end, gap })
  }
  return ends
}
