/**
 * The Markdown document: how it divides into blocks, and what it renders to.
 *
 * It is kept apart from `./dialect.ts` because this module loads
 * `micromark-extension-gfm`, and the dialect must not.
 * `markdownlint/rules.ts` imports the dialect for `emphasisSpans`,
 * `HARD_BREAK` and `LEADING_MARKUP`.
 * So every markdownlint process that lists this package loads whatever the dialect imports,
 * and only the formatter needs the GFM extension.
 *
 * Measured: importing the rules module cost 36.5 ms without these two functions in the
 * dialect and 47 ms with them.
 * About 6 ms of that was the extension itself.
 *
 * `markdownlint/parameters.ts` exists for the same reason:
 * what the published rule entry imports is part of the rule's cost.
 */

import type { Span } from '@larriereguichet/sembr-core/sentences';
import { micromark, parse, postprocess, preprocess } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';

/**
 * Returns the reflowable prose of `text`:
 * the 1-based line ranges that micromark parses as a leaf paragraph.
 *
 * Headings, code, tables, thematic breaks, HTML and link definitions are not paragraphs.
 * The block model is therefore the renderer's own and cannot drift from it.
 * A hard break or an alert inside a paragraph does not exclude the block:
 * `emit` in `./reflow.ts` keeps it as a forced break.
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

/** Renders the document to HTML, with insignificant whitespace collapsed outside `<pre>`. */
export const render = (markdownText: string): string =>
  micromark(markdownText, { extensions: [gfm()], htmlExtensions: [gfmHtml()] })
    .split(/(<pre[\s\S]*?<\/pre>)/)
    .map((part, index) => (index % 2 === 1 ? part : part.replace(/\s+/g, ' ')))
    .join('');
