/**
 * markdownlint rules in support of semantic line breaks (https://sembr.org).
 *
 * Where a line *should* break is a question of meaning, and no rule answers it.
 * These check what a machine can decide around the break:
 * a line that never broke where a sentence ended, a break that stranded punctuation,
 * a break that split a code span,
 * and the non-breaking spaces that stop a break happening where French typography forbids one.
 * The fifth measures rather than checks: a line ending on a function word, where no clause ends,
 * so the column chose that break.
 *
 * **What this file is, and what a consumer must be served, are not the same thing.**
 * markdownlint loads a custom rule as a module, and loading *this* module works:
 * a path outside `node_modules` has its types stripped by Node with no flag,
 * which is how the repository lints itself with the rule it publishes.
 *
 * It does not follow that the TypeScript can be published as it stands,
 * and the docblock here claimed it did.
 * Node refuses to strip types for any file **under `node_modules`** —
 * `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`, by policy and not by version —
 * so a consumer resolving `markdownlint-rule-sembr` to a `.ts` entry cannot import it at all.
 * The published entry points have to be JavaScript, whatever this file is written in.
 */

import {
  BOUNDARY,
  DEFAULT_FUNCTION_WORDS,
  midLineEnds,
  ORPHAN_PUNCTUATION,
} from '@larriereguichet/sembr-core/sentences';
import { OPENER, spacingEdits } from '@larriereguichet/sembr-core/spacing';
import { isStyle, STYLES } from '@larriereguichet/sembr-core/styles';
import type { MicromarkToken, Rule, RuleOnError, RuleParams } from 'markdownlint';
// @ts-expect-error — `markdownlint-rule-helpers` ships no declarations.
import { filterByTypes } from 'markdownlint-rule-helpers/micromark';
import { emphasisSpans, HARD_BREAK, LEADING_MARKUP } from '../markdown/dialect.ts';
import { BREAK_STYLE_NAMES, SPACING_NAMES, stringList } from './parameters.ts';

/**
 * Blocks whose lines are not prose at all.
 * Their content is skipped whole,
 * because a colon in a shell command or a table cell is not a typography mistake.
 */
const SKIPPED_BLOCKS = ['codeFenced', 'codeIndented', 'htmlFlow', 'table'];

/**
 * Spans masked inside a line that is otherwise prose.
 * `resource` is the `(destination)` half of a link, so link *text* stays visible —
 * it is prose and it is where a sentence can end.
 * Except where that text is also the link's key, which `linkKeys` reads apart.
 */
const MASKED_SPANS = ['codeText', 'resource', 'definition', 'reference', 'autolink', 'htmlText', 'image'];

/** Filler that keeps every offset intact and carries no punctuation. */
const FILLER = 'x';

/**
 * The label spans that are a link's **key** rather than its prose.
 *
 * A reference link states its key in one of two places.
 * A full `[text][key]` states it apart, as the `referenceString` inside `reference`,
 * which `MASKED_SPANS` already hides — so its text is prose like any other.
 * A shortcut `[key]` and a collapsed `[key][]` have no second bracket to hold it:
 * the label is the key, prose to the reader and an identifier to the parser at once.
 *
 * **A character written there unresolves the link**,
 * and the brackets render as themselves:
 * `SEMBR002` reported the space inside such a label and offered a `fixInfo` for it,
 * so `markdownlint --fix` broke the link and exited 0. Masking is the whole fix,
 * for the report as much as for the repair —
 * a reader told to put a non-breaking space there would break the link by hand.
 */
function linkKeys(tokens: MicromarkToken[]): MicromarkToken[] {
  const keys: MicromarkToken[] = [];
  for (const link of filterByTypes(tokens, ['link']) as MicromarkToken[]) {
    const states = link.children.find((child) => child.type === 'resource' || child.type === 'reference');
    // An inline link, or a full reference: the key is elsewhere and already masked.
    if (states?.type === 'resource') continue;
    if (states?.children.some((child) => child.type === 'referenceString')) continue;
    for (const label of link.children) {
      if (label.type !== 'label') continue;
      keys.push(...label.children.filter((child) => child.type === 'labelText'));
    }
  }
  return keys;
}

/**
 * The document as prose: one entry per line, `null` where the line is not prose at all,
 * and non-prose spans replaced character for character.
 *
 * Masking rather than dropping is what lets a rule report a column:
 * an offset read from this view addresses the same character in the source,
 * which is what `fixInfo` needs.
 */
function proseLines(params: RuleParams): (string | null)[] {
  const tokens = params.parsers.micromark.tokens as MicromarkToken[];
  const skipped = new Set<number>();
  for (const token of filterByTypes(tokens, SKIPPED_BLOCKS) as MicromarkToken[]) {
    for (let line = token.startLine; line <= token.endLine; line++) skipped.add(line);
  }
  const lines: (string | null)[] = params.lines.map((line, index) => (skipped.has(index + 1) ? null : line));
  for (const token of [...(filterByTypes(tokens, MASKED_SPANS) as MicromarkToken[]), ...linkKeys(tokens)]) {
    for (let line = token.startLine; line <= token.endLine; line++) {
      const index = line - 1;
      const source = lines[index];
      if (source === null || source === undefined) continue;
      const from = line === token.startLine ? token.startColumn - 1 : 0;
      const to = line === token.endLine ? token.endColumn - 1 : source.length;
      lines[index] = source.slice(0, from) + FILLER.repeat(to - from) + source.slice(to);
    }
  }
  return lines;
}

/** Walk the prose lines, giving each rule the masked text and the source. */
function eachProseLine(params: RuleParams, visit: (masked: string, source: string, lineNumber: number) => void): void {
  const masked = proseLines(params);
  masked.forEach((line, index) => {
    if (line === null || line.trim() === '') return;
    visit(line, params.lines[index] as string, index + 1);
  });
}

const orphanPunctuation: Rule = {
  names: ['SEMBR001', 'sembr-orphan-punctuation'],
  description: 'Line starts with punctuation that belongs to the previous line',
  tags: ['whitespace', 'sembr'],
  parser: 'micromark',
  function: (params: RuleParams, onError: RuleOnError) => {
    eachProseLine(params, (masked, source, lineNumber) => {
      const prefix = LEADING_MARKUP.exec(masked)?.[0].length ?? 0;
      const character = masked[prefix];
      if (character && ORPHAN_PUNCTUATION.includes(character)) {
        onError({
          lineNumber,
          detail: `The line opens on "${character}", so the break came one character too early`,
          context: source.trim().slice(0, 40),
        });
      }
    });
  },
};

const nonBreakingSpace: Rule = {
  names: SPACING_NAMES,
  description: 'Ordinary space where French typography requires a non-breaking one',
  tags: ['whitespace', 'sembr'],
  parser: 'micromark',
  function: (params: RuleParams, onError: RuleOnError) => {
    eachProseLine(params, (masked, source, lineNumber) => {
      // Where they go is `spacing.ts`'s to say, because `sembr-format` applies the same
      // substitution to a block it reflows: a document it has written satisfies this rule.
      for (const { index, insert, mark } of spacingEdits(masked)) {
        onError({
          lineNumber,
          detail:
            mark === OPENER
              ? `An ordinary space follows "${mark}": use a non-breaking one`
              : `An ordinary space precedes "${mark}": use a non-breaking one`,
          context: source.slice(Math.max(0, index - 20), index + 20).trim(),
          // The character is `spacing.ts`'s to choose: re-deriving it here would let a
          // third one write differently through `--fix` than through the formatter.
          fixInfo: { editColumn: index + 1, deleteCount: 1, insertText: insert },
        });
      }
    });
  },
};

/** What a wrapped line has to repeat to stay in the same block. */
function continuationPrefix(source: string): string {
  const [, quote = '', bullet = ''] = LEADING_MARKUP.exec(source) ?? [];
  return quote + ' '.repeat(bullet.length);
}

/**
 * The doctrines this rule can enforce, and why it is one rule with a `style` rather than two rules.
 *
 * markdownlint's own answer to two legitimate conventions on one subject is a `style` parameter —
 * `MD003 heading-style`, `MD004 ul-style`, `MD048 code-fence-style`,
 * each reading `params.config.style`.
 * In 49 built-in rules there is no variant form and no pair of competing rules:
 * a superseded rule is deleted and its number retired, nine of them so far.
 * Two rules here would also break both of this package's "turn it all on" switches,
 * the `sembr` tag and `report.ts`'s `EVERY_RULE`,
 * since every document would fail one doctrine or the other.
 *
 * - `one-sentence-per-line` is the spec, item 4's MUST, and the default.
 * - `semantic-breaks-only` is the weaker reading: the column decides *whether* to break,
 * the meaning decides *where*.
 * Two whole sentences may share a line if they fit.
 * It is a deliberate deviation from item 4, which `README.md` records as one.
 */
const breakStyle: Rule = {
  names: BREAK_STYLE_NAMES,
  description: 'Semantic line break style',
  tags: ['sembr'],
  parser: 'micromark',
  function: (params: RuleParams, onError: RuleOnError) => {
    // An unknown style is a typo in a configuration that decides how a whole tree gets
    // written, so it is reported rather than silently treated as the default.
    const style = params.config.style ?? STYLES.SENTENCE_PER_LINE;
    if (!isStyle(style)) {
      onError({
        lineNumber: 1,
        detail: `Unknown style "${style}": expected ${Object.values(STYLES).join(' or ')}`,
      });
      return;
    }
    if (style === STYLES.SEMANTIC_BREAKS) {
      // **This rule cannot judge that doctrine, and says so by accepting.** Deciding
      // whether a break "had something better to take" needs the column, and
      // `params.config` holds only this rule's own entry — measured, a rule cannot read
      // `MD013.line_length`. `sembr-format` can, and does, so under this style the
      // formatter is the enforcement and the rule stands aside.
      //
      // The cost is real and worth stating: nothing then lints the breaks, so a
      // hand-edited document drifts until someone reruns the formatter. The same shape as
      // a rule switched off.
      //
      // **So the style is not here to keep the two tools in step** — there is no check to
      // be in step with. It is here because this is where a markdownlint user already
      // writes a rule's settings, and `sembr-format` reading the same key is what spares
      // them writing the doctrine twice; `config.ts`'s `styleOf` says the same. The
      // formatter reads `MD013.line_length` out of this same configuration for exactly
      // that reason, and nobody calls that a borrowed surface.
      //
      // A `line_length` here is a request for the gate as well, paying the column twice
      // on purpose. That check is not written, and silence would read as "your breaks are
      // fine" — so it refuses instead.
      if (params.config.line_length !== undefined) {
        onError({
          lineNumber: 1,
          detail: `Style "${style}" does not gate yet: drop line_length and let sembr-format enforce it`,
        });
      }
      return;
    }
    // Mid-line sentence ends come from `midLineEnds` — the same predicate the
    // formatter's self-check uses, over `sentencesOf` with the configured
    // abbreviations and the shared stitching, so a line the formatter emits is a
    // line this rule accepts. The default list is English-plus-French;
    // `abbreviations` adds to it rather than replacing it.
    const extra = stringList(params.config.abbreviations) ?? [];
    // **The lines the formatter would touch, asked positively.** This subtracted
    // `atxHeading` from the prose lines by hand, which is an attempt to name the
    // formatter's paragraph set and misses at one seam: a *setext* heading
    // (two sentences above a row of `=`) is prose to the negative filter and a heading
    // to micromark, so the rule reported a line `sembr-format` will never reflow —
    // `--fix` was the only way out, and the lockstep this package is organised around was
    // a coincidence there. Asking micromark for `paragraph` gives exactly the formatter's
    // set, verified on a document holding both heading styles.
    const paragraphs = new Set();
    for (const token of filterByTypes(params.parsers.micromark.tokens, ['paragraph'])) {
      for (let line = token.startLine; line <= token.endLine; line++) paragraphs.add(line);
    }

    eachProseLine(params, (masked, source, lineNumber) => {
      // Only a paragraph: a heading is one unit and cannot be split, whatever
      // punctuation it holds, and the formatter leaves everything else alone too.
      if (!paragraphs.has(lineNumber)) return;
      for (const { end, gap } of midLineEnds(masked, extra, emphasisSpans(masked))) {
        onError({
          lineNumber,
          detail: 'The sentence ends here — the next one starts a new line',
          context: source.slice(Math.max(0, end - 25), end + 15).trim(),
          fixInfo: {
            editColumn: end + 1,
            deleteCount: gap.length,
            insertText: `\n${continuationPrefix(source)}`,
          },
        });
        // One break per pass: the columns after it belong to a line that does
        // not exist yet, and `--fix` will come round again.
        return;
      }
    });
  },
};

const splitInlineSpan: Rule = {
  names: ['SEMBR004', 'sembr-split-inline-span'],
  description: 'A code span is split across lines',
  tags: ['code', 'sembr'],
  parser: 'micromark',
  function: (params: RuleParams, onError: RuleOnError) => {
    for (const token of filterByTypes(params.parsers.micromark.tokens, ['codeText'])) {
      if (token.startLine === token.endLine) continue;
      onError({
        lineNumber: token.startLine,
        detail: 'The code span continues on the next line: it survives rendering, not a search',
        context: params.lines[token.startLine - 1].trim().slice(0, 40),
      });
    }
  },
};

/**
 * The function-word tell: a line that ends on an article, a preposition,
 * a conjunction or a pronoun broke where no clause closes,
 * so the column chose that break and not the meaning.
 * It is the half `SEMBR003` cannot see — that rule reads where a sentence *starts* —
 * and the better proxy for a break nobody meant.
 * Measured over a 42-document corpus at a width of 120:
 * 843 such lines in the source, 48 after a reflow.
 *
 * **Off by default, and a measure rather than a gate**,
 * which is why it ships at all:
 * `sembr-report` exists to count every rule the package has,
 * including the ones a configuration disables,
 * and this is the number that repository had no way to see.
 *
 * It cannot be a gate, and the reason is in the core's `geometry.ts`:
 * `wrap`'s last resort emits a column-chosen break on purpose,
 * when a sentence holds no internal punctuation and the ceiling is in the way —
 * which item 6 of the spec permits.
 * So a conforming formatter produces a few of these,
 * and a repository that turned this on as an error would be fighting its own `--fix`.
 * No `fixInfo` either: moving a break is reflowing, which is a formatter's job.
 */
const columnChosenBreak: Rule = {
  names: ['SEMBR005', 'sembr-column-chosen-break'],
  description: 'A line ends on a function word, so the break fell mid-clause',
  // **Not the `sembr` tag**, which is the switch for the rules that *enforce* the
  // practice — `config: { sembr: true }`, what this package's own tests use. Giving a
  // measure that switch turned it into a gate at once, and it flagged the formatter's own
  // deliberate last resort: three lockstep tests went red, which is the trap arriving
  // rather than being imagined. `sembr-report` counts by rule name, not by tag, so it sees
  // this either way.
  tags: ['sembr-measure'],
  parser: 'micromark',
  function: (params: RuleParams, onError: RuleOnError) => {
    const extra = stringList(params.config.function_words) ?? [];
    const words = new Set([...DEFAULT_FUNCTION_WORDS, ...extra].map((w) => w.toLowerCase()));
    // A paragraph's last line ends because the paragraph does, not because anything chose
    // to break there.
    const ends = new Set();
    const inside = new Set();
    for (const token of filterByTypes(params.parsers.micromark.tokens, ['paragraph'])) {
      ends.add(token.endLine);
      for (let line = token.startLine; line <= token.endLine; line++) inside.add(line);
    }
    eachProseLine(params, (masked, source, lineNumber) => {
      if (!inside.has(lineNumber) || ends.has(lineNumber)) return;
      // A hard line break is the author's break, not the column's — and `format` keeps it,
      // so a tell reported here could never be cleared by a reflow.
      if (HARD_BREAK.test(source)) return;
      // Punctuation makes it a boundary, and the tell does not apply there. Read on the
      // masked line, so a full stop inside a code span is not mistaken for one.
      if (BOUNDARY.test(masked.trimEnd())) return;
      // **Emphasis markers come off the word, and nothing else does.** `MASKED_SPANS`
      // carries no `emphasis` and no `strong` — emphasis is prose, and a sentence can end
      // inside it — so a line ending on `*and*` always had its word here and the tell was
      // missed for want of this strip alone. Three lines over a 42-document corpus, which
      // is small; a measure that misses silently is not.
      //
      // The backtick stays on, and that is what keeps the reading masked: a code span is
      // already filler by here, and `` `the` `` at a line end is a technical token and not
      // the word it spells. Every decision in this rule set is taken on the masked line.
      const last = masked.trimEnd().split(/\s+/).pop() ?? '';
      const word = last.replace(/^[*_]+|[*_]+$/g, '');
      if (!words.has(word.toLowerCase())) return;
      onError({
        lineNumber,
        detail: `The line ends on "${word}", where no clause ends`,
        context: source.trimEnd().slice(-40),
      });
    });
  },
};

const rules: Rule[] = [orphanPunctuation, nonBreakingSpace, breakStyle, splitInlineSpan, columnChosenBreak];

export default rules;
