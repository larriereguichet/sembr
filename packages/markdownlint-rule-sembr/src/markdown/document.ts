/**
 * The Markdown *document*: how it divides into blocks, and what it renders to.
 *
 * Apart from `./dialect.ts`, which answers the engine's questions about the notation,
 * and **deliberately apart**: this module loads `micromark-extension-gfm` and the dialect must not.
 * `markdownlint/rules.ts` imports the dialect for `emphasisSpans`,
 * `HARD_BREAK` and `LEADING_MARKUP`,
 * so anything the dialect imports is loaded by every markdownlint process that lists this package —
 * and the GFM extension is the formatter's alone.
 * Measured: importing the rules module cost 36.5 ms before the split put these two functions beside
 * the dialect and 47 ms after, about 6 ms of it the extension itself.
 *
 * It is the same argument `markdownlint/parameters.ts` makes for its own existence,
 * read from the other side: what the published rule entry pulls in is part of the rule's cost.
 */

import type { Span } from '@larriereguichet/sembr-core/sentences';
import { micromark, parse, postprocess, preprocess } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';

/**
 * The reflowable prose of `text`: the 1-based line ranges micromark parses as a leaf paragraph.
 * Everything else — headings, code, tables, thematic breaks, HTML, link definitions —
 * is not a paragraph, so the block model is the renderer's and cannot drift from it.
 * A hard break or an alert inside a paragraph is a forced break `emit` keeps,
 * not a reason to skip the block.
 */
export function paragraphs(text: string): Span[] {
  const events = postprocess(
    parse({ extensions: [gfm()] })
      .document()
      .write(preprocess()(text, undefined, true)),
  );
  const ranges: Span[] = [];
  for (const [kind, token] of events) {
    if (kind === 'enter' && token.type === 'paragraph') {
      ranges.push([token.start.line, token.end.line]);
    }
  }
  return ranges;
}

/** The document as the reader sees it: insignificant whitespace collapsed. */
export const render = (markdownText: string): string =>
  micromark(markdownText, { extensions: [gfm()], htmlExtensions: [gfmHtml()] })
    .split(/(<pre[\s\S]*?<\/pre>)/)
    .map((part, index) => (index % 2 === 1 ? part : part.replace(/\s+/g, ' ')))
    .join('');
