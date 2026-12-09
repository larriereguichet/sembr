/**
 * Finds the comments of a source file, with a parser.
 *
 * A scan cannot do it.
 * In JavaScript a `/` opens a regex literal or divides, and only the parser knows which.
 * A scanner reads `/ab//cd/` as a slash, a word and a line comment.
 * The reflow would then rewrite part of a regex as prose,
 * and the word check of `./docblock.ts` would not notice:
 * the words of the regex are all still there.
 * `sources.test.ts` pins the four look-alikes: two regex forms, a string and a template literal.
 *
 * `typescript` is a peer dependency, on the 5.x line.
 * `typescript@7` is the native port:
 * its main entry exports only `version` and `versionMajorMinor`,
 * and its compiler API is published under `unstable/`.
 * A consumer on 7 needs a second branch here.
 */

import ts from 'typescript';
import type { CommentRange } from './docblock.ts';

/**
 * Returns every comment of `source`, sorted and disjoint, as `reflowComments` requires.
 *
 * Each node of the parsed tree is asked for the comments before and after it.
 * A comment that no node reports is not found, and so not reflowed.
 * That is the safe direction.
 * The end-of-file token is asked explicitly, because a comment at the end of a file belongs to it.
 *
 * The source is parsed as TSX, which also reads plain TypeScript.
 * TypeScript recovers from a parse error, so a file mid-edit still yields the comments it can.
 */
export function commentRanges(source: string, fileName = 'input.tsx'): CommentRange[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const byPos = new Map<number, CommentRange>();
  const add = (ranges: readonly ts.CommentRange[] | undefined) => {
    for (const range of ranges ?? []) byPos.set(range.pos, { pos: range.pos, end: range.end });
  };
  // `getChildren`, because `forEachChild` skips tokens and some comments touch only tokens:
  // `/* x */` alone in an empty function body, or `{/* x */}` in JSX.
  const visit = (node: ts.Node) => {
    add(ts.getLeadingCommentRanges(source, node.getFullStart()));
    add(ts.getTrailingCommentRanges(source, node.getEnd()));
    for (const child of node.getChildren(file)) visit(child);
  };
  visit(file);
  add(ts.getLeadingCommentRanges(source, file.endOfFileToken.getFullStart()));
  const sorted = [...byPos.values()].sort((a, b) => a.pos - b.pos);
  // A nested range would make the splice in `reflowComments` walk backwards, so drop any.
  return sorted.filter((range, i) => i === 0 || range.pos >= sorted[i - 1].end);
}
