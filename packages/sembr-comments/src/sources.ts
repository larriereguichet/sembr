/**
 * Where the comments are in a source file — the one question this package cannot answer itself,
 * and the one place a shortcut corrupts code.
 *
 * **A regex is why this is a parse and not a scan.** `/` is ambiguous in JavaScript:
 * it opens a regex literal or divides, and only a parser that knows what came before can tell.
 * Scanning tokens linearly, `/ab//cd/` reads as a slash, a word, and a line comment —
 * so a regex holding `//` or a star pair becomes a "comment" the reflow then rewrites.
 * `sources.test.ts` pins all four of those: the two regex forms, a string,
 * and a template literal, which is the only string that may carry a raw newline and so the only one
 * where a `/**` alone at the start of a line is not a comment.
 *
 * The invariants in `./docblock.ts` cannot save us here,
 * which is why the parser is worth its weight:
 * the words of a mangled regex survive a reflow exactly as faithfully as the words of a sentence.
 *
 * **`typescript` is a peer, not a dependency.** The stable parser API —
 * a decade of being the thing prettier and eslint lex with — lives in the 5.x line;
 * `typescript@7` is the native port,
 * whose main entry exports `version` and whose compiler API its own package
 * publishes under `unstable/`.
 * A consumer that has TypeScript at all has this, so the peer costs nothing to install;
 * a consumer that moves to 7 needs a second branch here,
 * and knowing that is cheaper than guessing it later.
 */

import ts from 'typescript';
import type { CommentRange } from './docblock.ts';

/**
 * Every comment of `source`, sorted and disjoint, as `./docblock.ts` requires.
 *
 * The positions come from the parsed tree rather than from the text:
 * each node is asked for the trivia before it and after it,
 * which is what `getLeadingCommentRanges` was built to read and what makes the
 * regex question somebody else's.
 * A comment in a place no node reports is simply not found, and so not reflowed —
 * the safe direction, and the reason `endOfFileToken` is asked explicitly:
 * a trailing comment at the end of a file is leading trivia of nothing else.
 *
 * `.tsx` is the default dialect because it is the stricter reading of the two:
 * in `.ts` a `<T>` is a type assertion and in `.tsx` it opens an element,
 * and a file that parses either way yields the same comments.
 * A parse error does not throw — TypeScript recovers —
 * so a file mid-edit gives up the comments it can and no more.
 */
export function commentRanges(source: string, fileName = 'input.tsx'): CommentRange[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const byPos = new Map<number, CommentRange>();
  const add = (ranges: readonly ts.CommentRange[] | undefined) => {
    for (const range of ranges ?? []) byPos.set(range.pos, { pos: range.pos, end: range.end });
  };
  // `getChildren` and not `forEachChild`, which skips tokens — and a token is the only
  // neighbour some comments have. Two cases found it: `/* x */` alone in an empty function
  // body, whose next neighbour is the closing brace, and `{/* x */}` in JSX, whose
  // neighbours are both braces. Walking nodes only, both were silently missed.
  const visit = (node: ts.Node) => {
    add(ts.getLeadingCommentRanges(source, node.getFullStart()));
    add(ts.getTrailingCommentRanges(source, node.getEnd()));
    for (const child of node.getChildren(file)) visit(child);
  };
  visit(file);
  add(ts.getLeadingCommentRanges(source, file.endOfFileToken.getFullStart()));
  const sorted = [...byPos.values()].sort((a, b) => a.pos - b.pos);
  // Disjoint by construction above — one entry per start offset — but a nested range would
  // make the reflow's splice walk backwards, so the property is enforced rather than
  // assumed.
  return sorted.filter((range, i) => i === 0 || range.pos >= sorted[i - 1].end);
}
