/**
 * Reflows a whole Markdown document to semantic line breaks.
 * `format` is what `sembr-format` runs.
 *
 * The lint rule can only edit the line it reports on.
 * Its `--fix` breaks after a sentence and leaves the rest of the old wrapping in place.
 * A reflow has to unwrap the block first, which is a formatter's job.
 *
 * This module is the driver, and it decides nothing about where a line may break.
 * The block model comes from `./document.ts`, the notation from `./dialect.ts`,
 * and the wrapping from `@larriereguichet/sembr-core/geometry`.
 *
 * Each prose block is joined and handed to the engine.
 * The engine splits it with the shared `sentencesOf`, so each line is one the rule accepts.
 * Code, tables, headings and link definitions are copied through untouched.
 *
 * `sembr-format` renders the source and the result with `render` from `./document.ts`,
 * and writes only when the two match.
 */

import type { Options } from '@larriereguichet/sembr-core/geometry';
import { engine, settle } from '@larriereguichet/sembr-core/geometry';
import { ALERT, HARD_BREAK, LEADING_MARKUP as LEAD, markdown } from './dialect.ts';
import { paragraphs } from './document.ts';

/** The engine, bound to Markdown and to the settings of one run. */
type Engine = ReturnType<typeof engine>;

/**
 * Emits one paragraph block as semantic lines, and keeps its forced breaks.
 *
 * A forced break is a hard line break, or a GitHub/GitLab alert marker such as `[!NOTE]`.
 * The block is split into flow segments at each one.
 * Each segment is joined and reflowed.
 */
function emit(block: string[], { lines }: Engine): string[] {
  const [lead = '', quote = '', bullet = ''] = LEAD.exec(block[0]) ?? [];
  const cont = quote + ' '.repeat(bullet.length);
  const out: string[] = [];
  let run: string[] = [];
  const flush = () => {
    if (run.length === 0) return;
    // A run opens on the block's marker only when nothing has been emitted yet.
    // The packer and the wrapper must measure behind the same prefix, so it is chosen once.
    const prefix = out.length === 0 ? lead : cont;
    out.push(...lines(run.join(' '), prefix, cont));
    run = [];
  };
  block.forEach((line, index) => {
    if (ALERT.test(line)) {
      flush();
      out.push(line);
      return;
    }
    // The first line loses its whole marker: indent, quote and bullet.
    // A continuation loses only its indent and its blockquote `>` (group 1).
    // A leading `403. ` or `2023) ` there is prose:
    // micromark kept the line inside the paragraph, so it is not a list marker.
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
 * Reflows `source`, and returns the text with the 1-based numbers of its paragraph lines.
 * Those are the lines a reflow could have shortened.
 *
 * `format` returns the text alone.
 * The CLI needs both.
 * Returning the block model here saves the CLI a fourth micromark parse per file.
 * This function parses once to find the paragraphs, and `render` runs twice for the render check.
 * Measured over 46 files: that fourth parse was 585 ms of a 5.0 s pass.
 */
export function reflow(source: string, options: Options = {}): { text: string; prose: Set<number> } {
  // Bound once: the notation and the settings do not change within a document.
  // `settle` reads an explicit `undefined` as the default. Its docblock in the core says why.
  const bound = engine(markdown, settle(options));
  // Split on every line ending micromark recognises (CRLF, a lone CR, LF),
  // so the array matches micromark's own line numbers.
  // Rejoin with the document's dominant ending, so a CRLF file is not rewritten to LF.
  const lines = source.split(/\r\n|\r|\n/);
  const crlf = (source.match(/\r\n/g) ?? []).length;
  const cr = (source.match(/\r(?!\n)/g) ?? []).length;
  const lf = (source.match(/(?<!\r)\n/g) ?? []).length;
  const eol = crlf > 0 && crlf >= cr && crlf >= lf ? '\r\n' : cr > lf && cr > 0 ? '\r' : '\n';
  const out: string[] = [];
  const prose = new Set<number>();
  let start = 0;
  // YAML front matter, which micromark does not parse here:
  // a `---` on line 1 whose next line opens a YAML key, up to the closing `---` or `...`.
  // The key test tells it from a `---` thematic break above prose.
  // Blank lines belong to front matter, so the span runs to the close.
  if (/^---\s*$/.test(lines[0] ?? '') && /^[\w.$-]+\s*:(\s|$)/.test(lines[1] ?? '')) {
    const close = lines.findIndex((line, index) => index >= 1 && /^(---|\.\.\.)\s*$/.test(line));
    if (close > 0) {
      for (; start <= close; start++) out.push(lines[start]);
    } else {
      // It opens like front matter and never closes, so micromark reads the keys as a paragraph.
      // A reflow would merge the keys onto one line, and the render check cannot see broken YAML.
      // Copy the contiguous key block verbatim instead, up to the first blank line.
      for (; start < lines.length && lines[start].trim() !== ''; start++) out.push(lines[start]);
    }
  }
  const body = lines.slice(start);
  const blocks = new Map(paragraphs(body.join('\n')).map((range) => [range[0], range]));
  for (let i = 0; i < body.length; ) {
    const range = blocks.get(i + 1); // paragraph line numbers are 1-based into body
    if (!range) {
      out.push(body[i]);
      i++;
      continue;
    }
    const before = out.length;
    out.push(...emit(body.slice(range[0] - 1, range[1]), bound));
    for (let line = before + 1; line <= out.length; line++) prose.add(line);
    i = range[1];
  }
  return { text: out.join(eol), prose };
}

/** Returns the reflowed text. `reflow` also returns which of its lines are prose. */
export const format = (source: string, options?: Options): string => reflow(source, options).text;

/**
 * Counts the paragraph lines of `text` longer than `ceiling`:
 * the residue a reflow could not shorten.
 *
 * `prose` is the set `reflow` returns, so only a paragraph line counts.
 * It is exported because `sembr-format` prints the count and the golden harness asserts it.
 *
 * The split matches `reflow`'s own, because `reflow` preserves CRLF.
 * Splitting on `\n` alone would leave a `\r` on every line of a CRLF document and count
 * each line one column too long.
 * It would also read a lone-CR document as a single line.
 *
 * This is not MD013's count, and the two can disagree.
 * Unless `strict`, MD013 also exempts a line with no space past the limit, such as a long URL.
 * It also honours `headings: false`.
 * Read the number as "lines this tool could not shorten".
 * `markdownlint` decides whether they fail.
 */
export const overLong = (text: string, prose: Set<number>, ceiling: number): number =>
  text.split(/\r\n|\r|\n/).filter((line, index) => prose.has(index + 1) && line.length > ceiling).length;
