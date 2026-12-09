/**
 * The markdownlint rules that support semantic line breaks (https://sembr.org).
 *
 * No rule can decide where a line should break, because that depends on meaning.
 * These rules check what a machine can decide around the break.
 *
 * `SEMBR001` reports a break that stranded punctuation at the start of a line.
 * `SEMBR002` reports an ordinary space where French typography requires a non-breaking one.
 * `SEMBR003` reports a line that did not break where a sentence ended.
 * `SEMBR004` reports a break that split a code span.
 * `SEMBR005` reports a line ending on a function word, where no clause ends.
 * It measures and does not gate.
 *
 * The published entry point must be JavaScript.
 * Node strips the types of a `.ts` file outside `node_modules` with no flag,
 * so this repository lints itself with this module as it is.
 * Node refuses to strip types for any file under `node_modules`
 * (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`), by policy, whatever its version.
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
import { BREAK_STYLE_NAMES, columnOf, SPACING_NAMES, stringList } from './parameters.ts';

/**
 * Block types whose lines are not prose.
 * Their content is skipped whole:
 * a colon in a shell command or a table cell is not a typography mistake.
 */
const SKIPPED_BLOCKS = ['codeFenced', 'codeIndented', 'htmlFlow', 'table'];

/**
 * Span types masked inside a prose line.
 * `resource` is the `(destination)` half of a link, so the link text stays visible:
 * it is prose, and a sentence can end in it.
 * Where the link text is also the link's key, `linkKeys` masks it.
 */
const MASKED_SPANS = ['codeText', 'resource', 'definition', 'reference', 'autolink', 'htmlText', 'image'];

/** Filler that keeps every offset intact and carries no punctuation. */
const FILLER = 'x';

/**
 * Returns the label spans that are a link's key, which `proseLines` masks like any other span.
 *
 * A full reference `[text][key]` states its key apart, as the `referenceString` inside `reference`.
 * `MASKED_SPANS` already hides it, and its text is ordinary prose.
 * A shortcut `[key]` and a collapsed `[key][]` have no second bracket: the label is the key.
 *
 * A character changed in a key unresolves the link, and the brackets then render literally.
 * So `SEMBR002` must neither report a space there nor offer a `fixInfo` for it.
 */
function linkKeys(tokens: MicromarkToken[]): MicromarkToken[] {
  const keys: MicromarkToken[] = [];
  for (const link of filterByTypes(tokens, ['link']) as MicromarkToken[]) {
    const states = link.children.find((child) => child.type === 'resource' || child.type === 'reference');
    // An inline link or a full reference: the key is elsewhere and already masked.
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
 * Returns the document as prose, one entry per line.
 * A line that is not prose is `null`, and a non-prose span is replaced character for character.
 *
 * Masking keeps every offset,
 * so a column read from this view addresses the same character in the source.
 * `fixInfo` needs that.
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

/** Calls `visit` on each prose line, with its masked text and its source. */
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
      // `spacingEdits` decides where the spaces go. `sembr-format` applies the same edits to
      // a block it reflows, so a document it has written satisfies this rule.
      for (const { index, insert, mark } of spacingEdits(masked)) {
        onError({
          lineNumber,
          detail:
            mark === OPENER
              ? `An ordinary space follows "${mark}": use a non-breaking one`
              : `An ordinary space precedes "${mark}": use a non-breaking one`,
          context: source.slice(Math.max(0, index - 20), index + 20).trim(),
          // `spacingEdits` also chooses the character,
          // so `--fix` and the formatter write the same one.
          fixInfo: { editColumn: index + 1, deleteCount: 1, insertText: insert },
        });
      }
    });
  },
};

/** Returns what a wrapped line must repeat to stay in the same block. */
function continuationPrefix(source: string): string {
  const [, quote = '', bullet = ''] = LEADING_MARKUP.exec(source) ?? [];
  return quote + ' '.repeat(bullet.length);
}

/**
 * `SEMBR003` enforces one of two doctrines, chosen by its `style` parameter.
 *
 * `one-sentence-per-line` is the default.
 * It is item 4 of the spec, a MUST.
 *
 * `semantic-breaks-only` is weaker.
 * The column decides whether to break, and the meaning decides where.
 * Two whole sentences may share a line if they fit.
 * It deviates from item 4 on purpose, and `README.md` records that.
 *
 * It is one rule with a `style` because that is markdownlint's own convention:
 * a built-in rule with two conventions reads `params.config.style`.
 * See `MD003 heading-style`, `MD004 ul-style` and `MD048 code-fence-style`.
 * None of the 49 built-in rules has a variant form or a competing rule.
 * A superseded rule is deleted and its number retired, nine of them so far.
 *
 * Two rules would also break both of this package's "turn it all on" switches,
 * the `sembr` tag and `report.ts`'s `EVERY_RULE`:
 * every document would fail one doctrine or the other.
 */
const breakStyle: Rule = {
  names: BREAK_STYLE_NAMES,
  description: 'Semantic line break style',
  tags: ['sembr'],
  parser: 'micromark',
  function: (params: RuleParams, onError: RuleOnError) => {
    // An unknown style is reported, never read as the default:
    // this configuration decides how a whole tree gets written.
    const style = params.config.style ?? STYLES.SENTENCE_PER_LINE;
    if (!isStyle(style)) {
      onError({
        lineNumber: 1,
        detail: `Unknown style "${style}": expected ${Object.values(STYLES).join(' or ')}`,
      });
      return;
    }
    // `sembr-format` reads this value and ignores one that is not a column, so the rule says so.
    const short = params.config.short_sentence;
    if (short !== undefined && columnOf(short) === undefined) {
      onError({
        lineNumber: 1,
        detail: `short_sentence wants a positive whole number of columns, not ${JSON.stringify(short)}`,
      });
    }
    if (style === STYLES.SEMANTIC_BREAKS) {
      // This rule cannot judge `semantic-breaks-only`, so it accepts every line.
      // Judging a break needs the column, and `params.config` holds only this rule's own
      // entry: a rule cannot read `MD013.line_length`.
      // `sembr-format` can, so under this style the formatter is the only enforcement.
      // Nothing lints the breaks, and a hand-edited document drifts until the formatter
      // runs again.
      //
      // The style is still stated here, because this is where a markdownlint user writes
      // a rule's settings. `sembr-format` reads the same key through `config.ts`'s `styleOf`.
      //
      // A `line_length` on this rule asks for a gate that is not written.
      // The rule reports it, because silence would read as "your breaks are fine".
      if (params.config.line_length !== undefined) {
        onError({
          lineNumber: 1,
          detail: `Style "${style}" does not gate yet: drop line_length and let sembr-format enforce it`,
        });
      }
      return;
    }
    // `midLineEnds` is the predicate the formatter's self-check uses,
    // so a line the formatter emits is a line this rule accepts.
    // `abbreviations` adds to the default English and French list. It does not replace it.
    const extra = stringList(params.config.abbreviations) ?? [];
    // Only `paragraph` tokens are checked, because that is the set `sembr-format` reflows.
    // Excluding `atxHeading` from the prose lines is not equivalent:
    // a setext heading would still be reported, and the formatter never reflows one.
    const paragraphs = new Set();
    for (const token of filterByTypes(params.parsers.micromark.tokens, ['paragraph'])) {
      for (let line = token.startLine; line <= token.endLine; line++) paragraphs.add(line);
    }

    eachProseLine(params, (masked, source, lineNumber) => {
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
        // One break per pass. The columns after it belong to a line that does not exist yet,
        // and `--fix` will come round again.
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
 * `SEMBR005` reports the function-word tell: a line that ends on an article, a preposition,
 * a conjunction or a pronoun.
 * No clause closes there, so the column chose that break.
 * `SEMBR003` cannot see it, because that rule reads where a sentence starts.
 * Measured over a 42-document corpus at a width of 120:
 * 843 such lines in the source, 48 after a reflow.
 *
 * It is off by default, and it is a measure and not a gate.
 * `sembr-report` counts every rule the package ships, including the ones a configuration disables.
 *
 * It cannot be a gate because of `wrap`, in the core's `geometry.ts`.
 * As a last resort `wrap` emits a column-chosen break,
 * when a sentence holds no internal punctuation and the ceiling is in the way.
 * Item 6 of the spec permits that.
 * So a conforming formatter produces a few of these lines,
 * and a repository that made this rule an error would fight its own formatter.
 *
 * It offers no `fixInfo`: moving a break is reflowing, and that is a formatter's job.
 */
const columnChosenBreak: Rule = {
  names: ['SEMBR005', 'sembr-column-chosen-break'],
  description: 'A line ends on a function word, so the break fell mid-clause',
  // Not the `sembr` tag. That tag switches on the rules that enforce the practice
  // (`config: { sembr: true }`), so it would turn this measure into a gate
  // that flags the formatter's deliberate last resort.
  // `sembr-report` counts by rule name, so it sees this rule either way.
  tags: ['sembr-measure'],
  parser: 'micromark',
  function: (params: RuleParams, onError: RuleOnError) => {
    const extra = stringList(params.config.function_words) ?? [];
    const words = new Set([...DEFAULT_FUNCTION_WORDS, ...extra].map((w) => w.toLowerCase()));
    // A paragraph's last line ends because the paragraph does, so it is never a tell.
    const ends = new Set();
    const inside = new Set();
    for (const token of filterByTypes(params.parsers.micromark.tokens, ['paragraph'])) {
      ends.add(token.endLine);
      for (let line = token.startLine; line <= token.endLine; line++) inside.add(line);
    }
    eachProseLine(params, (masked, source, lineNumber) => {
      if (!inside.has(lineNumber) || ends.has(lineNumber)) return;
      // A hard line break is the author's choice, and `format` keeps it:
      // a reflow could never clear a tell reported here.
      if (HARD_BREAK.test(source)) return;
      // Punctuation makes the line end a boundary, so the tell does not apply.
      // Read on the masked line, so that a full stop inside a code span does not count.
      if (BOUNDARY.test(masked.trimEnd())) return;
      // Emphasis markers are stripped from the last word, and nothing else is.
      // `MASKED_SPANS` holds no `emphasis` and no `strong`, because emphasis is prose
      // and a sentence can end inside it. So a line ending on `*and*` arrives with its markers.
      //
      // The backtick stays on. A code span is already filler here,
      // and `` `the` `` at a line end is a technical token, not the word it spells.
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
