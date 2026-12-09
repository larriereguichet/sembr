/**
 * Semantic line breaks over a whole Markdown document — the `format` behind `sembr-format`.
 *
 * The lint rule can only edit the line it reports on,
 * so `--fix` breaks after a sentence and leaves the rest of the old wrapping where it was.
 * Reflowing means unwrapping the block first, and that is a formatter's job, not a linter's.
 *
 * This is the driver, and the only thing in the package that holds both halves at once:
 * the block model comes from `./dialect.ts`,
 * the wrapping from `@larriereguichet/sembr-core/geometry`,
 * and nothing here decides where a line may break.
 * Each prose block is joined, split into sentences (via the shared `sentencesOf`,
 * so the result is a line the rule accepts), and handed to the engine.
 * Code, tables, headings and link definitions are copied through untouched.
 * `format` returns the reflowed text; `render` — from the dialect — gives the document as HTML,
 * and `sembr-format` compares the two and only writes when they match.
 */

import type { Options } from '@larriereguichet/sembr-core/geometry';
import { engine, settle } from '@larriereguichet/sembr-core/geometry';
import { ALERT, HARD_BREAK, LEADING_MARKUP as LEAD, markdown } from './dialect.ts';
import { paragraphs } from './document.ts';

/** The engine, already bound to Markdown and to this run's settings. */
type Engine = ReturnType<typeof engine>;

/**
 * Emit one paragraph block as semantic lines, forced breaks preserved.
 *
 * The block is split into flow segments at forced breaks — a hard line break,
 * and a GitHub/GitLab alert marker (`[!NOTE]`), which must stay alone or it stops being one.
 * Each segment is joined and reflowed;
 * `sentencesOf` has already stitched every seam the rule would re-split on (abbreviations,
 * emphasis spans, closing delimiters), so each node is one line, wrapped where it is too long.
 */
function emit(block: string[], { lines }: Engine): string[] {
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
 * The reflowed text, and the 1-based line numbers of its output that came from a paragraph —
 * the lines a reflow could have shortened.
 *
 * `format` is this without the second half, which is the whole public API.
 * The CLI wants both, and asking a second time cost a **fourth micromark parse per file**:
 * `format` parses once to find the paragraphs, then `render` twice for the SemBr rule-2 check,
 * and a separate `proseLineNumbers(formatted)` parsed the output again to recover a block model
 * this function had already walked.
 * Measured over 46 files: 585 ms of a 5.0 s pass, and removing it took the pass to 4.5 s.
 */
export function reflow(source: string, options: Options = {}): { text: string; prose: Set<number> } {
  // Bound once for the document: the notation never changes within a run, and neither do
  // the settings, so every block below is wrapped by the same engine. `settle` is the core's
  // own, and reading an explicit `undefined` past the stated default is the whole of why it
  // exists — see its docblock.
  const bound = engine(markdown, settle(options));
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

/** The reflowed text. `reflow` also says which of its lines were prose. */
export const format = (source: string, options?: Options): string => reflow(source, options).text;

/**
 * How many lines of `text` are longer than `ceiling` and are a reflow's business —
 * which is to say, how many it could not shorten.
 *
 * Beside `reflow`, which produces the `prose` this reads,
 * and **exported** because two callers need the same number: `sembr-format` prints it,
 * and the golden harness asserts it over the whole corpus.
 * It lived in the bin, where the shipped measure had no test of its own and the harness wrote a
 * second copy that split on `\n` alone — the one mistake the paragraph below exists to forbid.
 *
 * The block model is the driver's, and `reflow` hands it over rather than being asked again:
 * only a paragraph line counts.
 * Three hand-written tests stood here before and each was wrong in turn —
 * a fence tracker that a `~~~` inside a ``` block desynchronised, a `|` check,
 * and a four-space rule that exempted the continuation lines of a nested list,
 * the very lines a reflow produces.
 * Asking the renderer is shorter and right.
 *
 * The split matches `format`'s own, because `format` preserves CRLF:
 * splitting on `\n` alone left a `\r` on every line of such a document and counted each one column
 * too long, and read a lone-CR document as a single line.
 *
 * **This is still not MD013's count, and the two can disagree.** MD013 also exempts,
 * unless `strict`, a line carrying no space past the limit — a long URL —
 * and honours `headings: false`.
 * So read the number as "lines this tool could not shorten",
 * and `markdownlint` as the one that decides whether they fail.
 */
export const overLong = (text: string, prose: Set<number>, ceiling: number): number =>
  text.split(/\r\n|\r|\n/).filter((line, index) => prose.has(index + 1) && line.length > ceiling).length;
