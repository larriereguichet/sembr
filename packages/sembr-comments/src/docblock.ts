/**
 * Semantic line breaks inside a block comment, and the guards that make rewriting one safe.
 *
 * Markdown has a render to compare against: reflow a document, render both,
 * and a change means the edit was wrong.
 * A comment has no render, so the safety has to come from somewhere else,
 * and it comes from two properties this module holds by construction and
 * `docblock.test.ts` asserts on every case:
 *
 * - **the words never change** — only where the line breaks and the marker that carries it;
 * - **a line that is not plain prose is byte-identical**, which is how a list, a fenced
 * block, a table or a `@param` survives untouched.
 *
 * The second is a refusal and not a cleverness.
 * A docblock's prose is rendered as Markdown by every editor that shows one,
 * and this module has no block model for it — so rather than guess which lines may be joined,
 * it reflows only runs of lines that are plainly prose and stops at the first that is not.
 * A list left long is a blemish; a list joined onto one line is a document that reads differently.
 *
 * **Where the comments are is not this module's question.** It takes their text.
 * Finding them in a source file means lexing it,
 * because `/` is ambiguous and a `/**` inside a template literal is not a comment at all —
 * see the README for what that costs and why it is not settled here.
 */

import type { Options } from '@larriereguichet/sembr-core/geometry';
import { engine, settle } from '@larriereguichet/sembr-core/geometry';
import { comments } from './dialect.ts';

/**
 * The marker a docblock's interior line carries: the indent, the `*`, the space after it.
 * Captured rather than assumed,
 * so a comment indented inside a class keeps its column and a block written without
 * the `*` column keeps that too.
 */
const MARKER = /^(\s*\*?[ \t]?)(.*)$/;

/**
 * A line of a docblock that may be joined to its neighbours, or may not.
 *
 * Everything below is a refusal to reflow: a blank line separates paragraphs,
 * a `@tag` opens a JSDoc block that owns its own lines,
 * and the rest are Markdown's own furniture — a bullet, an ordinal, a heading,
 * a quote, a table row, a fence.
 * The fence is tracked by the caller,
 * since its *contents* are prose-shaped and must be refused all the same.
 */
const NOT_PROSE = /^(?:$|\s|@\w|[-+*]\s|\d{1,9}[.)]\s|#{1,6}\s|>|\||```|~~~|={2,}\s*$|-{2,}\s*$)/;

/** A fence opening or closing, read on a line's own content. */
const FENCE = /^(?:```|~~~)/;

/**
 * Reflow the prose of one block comment, given its whole text —
 * `/**` and the closing delimiter included — and leave everything else exactly as it was.
 *
 * A single-line comment is returned untouched:
 * breaking one would turn it into a different shape, which is an editorial choice and not a reflow.
 * The first and last lines are left alone for the same reason —
 * the opening delimiter may carry prose after it,
 * and deciding whether that prose may move to its own line is a decision
 * about how a docblock opens.
 */
export function reflowDocblock(text: string, options: Options = {}): string {
  const lines = text.split('\n');
  if (lines.length < 3) return text;
  const { lines: wrap } = engine(comments, settle(options));
  const out: string[] = [lines[0]];
  let run: string[] = [];
  let marker = '';
  let fenced = false;

  const flush = () => {
    if (run.length === 0) return;
    // One line is not a run worth reflowing unless it is too long, and `wrap` answers that
    // by returning it unchanged — so there is no length test here, only the one place that
    // decides a width.
    out.push(...wrap(run.join(' '), marker, marker));
    run = [];
  };

  for (const line of lines.slice(1, -1)) {
    const [, found = '', content = ''] = MARKER.exec(line) ?? [];
    if (FENCE.test(content)) {
      flush();
      fenced = !fenced;
      out.push(line);
      continue;
    }
    if (fenced || NOT_PROSE.test(content)) {
      flush();
      out.push(line);
      continue;
    }
    // A run is reflowed behind the marker of its own first line: a paragraph indented
    // differently from the one above it keeps its indent.
    if (run.length === 0) marker = found;
    run.push(content);
  }
  flush();
  // `slice(-1)` rather than an index: the closing line, typed, with no arithmetic to get
  // the sign of wrong — which `useAtIndex`'s own fix did to this repository this morning.
  out.push(...lines.slice(-1));
  return out.join('\n');
}

/** A comment's place in a source file: half-open, as every span in this project is. */
export type CommentRange = { pos: number; end: number };

/**
 * Reflow every comment of `source` whose range is given, and nothing else.
 *
 * The ranges are the caller's because finding them is a lexing problem and this
 * package does not pick a lexer.
 * They must be sorted and disjoint;
 * the splice below walks them in order and copies the text between them verbatim,
 * which is what makes "nothing outside a comment changes" true by
 * construction rather than by inspection.
 */
export function reflowComments(source: string, ranges: readonly CommentRange[], options: Options = {}): string {
  const out: string[] = [];
  let cursor = 0;
  for (const { pos, end } of ranges) {
    out.push(source.slice(cursor, pos), reflowDocblock(source.slice(pos, end), options));
    cursor = end;
  }
  out.push(source.slice(cursor));
  return out.join('');
}

/**
 * How many lines inside `ranges` are longer than `ceiling` —
 * the lines a reflow could not shorten,
 * which is the comment counterpart of `sembr-format`'s own `overLong`.
 *
 * **It exists because an invisible residue is a lie waiting to happen.**
 * `wrap` emits a sentence unbroken when every candidate break is one a rule would flag —
 * a long line is legitimate SemBr output,
 * and the Markdown bin has always printed the count for exactly that reason.
 * Without it here, a pass over this repository took comment lines past 100 from 1 to 11 and still
 * reported success, because nothing was counting.
 *
 * Only lines inside a comment count:
 * a 120-column line of code is the formatter's business and not this tool's,
 * and counting it would drown the number that matters.
 */
export const overLong = (source: string, ranges: readonly CommentRange[], ceiling: number): number => {
  let over = 0;
  for (const { pos, end } of ranges) {
    // The first line of the slice starts at the comment, so its own indent is not in it —
    // measured from the line start instead, or an indented docblock reads short.
    const from = source.lastIndexOf('\n', pos) + 1;
    for (const line of source.slice(from, end).split('\n')) if (line.length > ceiling) over++;
  }
  return over;
};

/**
 * The words of a text, which is what a reflow may not change.
 *
 * This is the comment side of the render check: Markdown compares two renders,
 * and here there is nothing to render, so the invariant is stated directly.
 * The comment markers go with the whitespace, since moving a line is exactly what moves a marker.
 */
export const words = (text: string): string[] =>
  text
    .replace(/^[ \t]*\*?[ \t]?/gm, ' ')
    .split(/\s+/)
    .filter((word) => word !== '');
