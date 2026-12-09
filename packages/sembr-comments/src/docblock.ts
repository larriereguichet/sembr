/**
 * Reflows the prose of a block comment to semantic line breaks.
 *
 * A comment has no rendered form to compare against, so two properties make the rewrite safe.
 * `docblock.test.ts` asserts both on every case.
 *
 * - The words never change. Only the line breaks move, and the markers with them.
 * - A line that is not plain prose stays byte-identical.
 *   That covers a list, a fenced block, a table and a `@param`.
 *
 * Editors render a docblock as Markdown, and this module has no block model for it.
 * So it never guesses which lines may be joined.
 * It reflows runs of plain prose and stops at the first line that is anything else.
 *
 * Finding the comments in a source file is `./sources.ts`'s job.
 * This module takes their text.
 */

import type { Options } from '@larriereguichet/sembr-core/geometry';
import { engine, settle } from '@larriereguichet/sembr-core/geometry';
import { comments } from './dialect.ts';

/**
 * The marker of an interior line: the indent, the `*`, and the space after it.
 * It is captured from each line, so an indented comment keeps its column.
 * A block written without the `*` column keeps that shape too.
 */
const MARKER = /^(\s*\*?[ \t]?)(.*)$/;

/**
 * Matches a line that must not be joined to its neighbours: a blank line, a `@tag`, a bullet,
 * an ordinal, a heading, a quote, a table row or a fence.
 * An indented line is refused too: it continues a list item, and joining it would lose the indent.
 *
 * The lines inside a fence look like prose, so this pattern cannot refuse them.
 * `reflowDocblock` tracks the fence itself.
 */
const NOT_PROSE = /^(?:$|\s|@\w|[-+*]\s|\d{1,9}[.)]\s|#{1,6}\s|>|\||```|~~~|={2,}\s*$|-{2,}\s*$)/;

/** A fence opening or closing, read on a line's own content. */
const FENCE = /^(?:```|~~~)/;

/**
 * Reflows the prose of one block comment.
 * `text` is the whole comment, delimiters included.
 *
 * A comment of one or two lines is returned as it is.
 * The first and last lines of a longer one are never touched.
 * Moving prose off the opening delimiter would change the shape of the comment,
 * and that is the author's choice.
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
    // No length test here: `wrap` returns a line that already fits unchanged.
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
    // Each run keeps the marker of its own first line, so its indent survives.
    if (run.length === 0) marker = found;
    run.push(content);
  }
  flush();
  out.push(...lines.slice(-1));
  return out.join('\n');
}

/** The half-open span of a comment in a source file. */
export type CommentRange = { pos: number; end: number };

/**
 * Reflows every comment of `source` named by `ranges`, which must be sorted and disjoint.
 *
 * The text between two ranges is copied verbatim, so nothing outside a comment can change.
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
 * Counts the comment lines longer than `ceiling`: the residue a reflow could not shorten.
 *
 * A long line can be correct output.
 * The engine leaves a sentence unbroken when a rule would flag every break it could choose.
 * The bin prints this count so that such a run is not mistaken for a clean one.
 *
 * Lines of code are not counted.
 * Their length belongs to the code formatter.
 */
export const overLong = (source: string, ranges: readonly CommentRange[], ceiling: number): number => {
  let over = 0;
  for (const { pos, end } of ranges) {
    // Measure from the start of the line, or the indent of the first line is not counted.
    const from = source.lastIndexOf('\n', pos) + 1;
    for (const line of source.slice(from, end).split('\n')) if (line.length > ceiling) over++;
  }
  return over;
};

/**
 * Splits a text into its words, which a reflow must not change.
 *
 * Comment markers are dropped with the whitespace, because a reflow moves both.
 */
export const words = (text: string): string[] =>
  text
    .replace(/^[ \t]*\*?[ \t]?/gm, ' ')
    .split(/\s+/)
    .filter((word) => word !== '');
