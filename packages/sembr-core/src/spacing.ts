/**
 * French typography's non-breaking spaces, and the one module that knows where they go.
 *
 * `SEMBR002` reports each ordinary space that should be one, with a `fixInfo` per occurrence.
 * `sembr-format` applies the same substitution to a block it is about to reflow.
 * So a document the formatter has written satisfies the rule.
 *
 * The substitution preserves the rendered output, which item 2 of the spec requires.
 * The host's `render` collapses runs of `\s`,
 * and `\s` matches U+00A0 and U+202F as it matches a space.
 *
 * The non-breaking space also keeps a mark with its word.
 * `tokenize` in `./geometry.ts` splits a line on plain spaces,
 * so the pair is one token and no width can leave the mark at the head of a line.
 */

/**
 * One space this typography forbids: its offset,
 * the character that replaces it, and the mark that asked.
 *
 * A lint rule reads all three: the offset gives a fix's column,
 * the character its `insertText`, the mark its message.
 * `spaced` reads the first two.
 */
export type SpacingEdit = { index: number; insert: string; mark: string };

/** The two spaces French typography distinguishes. */
export const NBSP = '\u00a0';
export const THIN_NBSP = '\u202f';

/**
 * The marks that take a non-breaking space before them.
 * `OPENER` takes it after.
 * Every pattern here interpolates these two, so no two patterns can disagree about the set.
 */
const MARKS = ';:!?%»';
export const OPENER = '«';

/** The subset of `MARKS` that takes a thin space; the rest take a full one. */
const THIN = ';!?%';

/**
 * Match an ordinary space before a mark, and one after the opener.
 * Two scans are needed:
 * a single alternation would consume `« ;` once and report one of its two spaces.
 */
const BEFORE_MARK = new RegExp(` ([${MARKS}])`, 'g');
const AFTER_OPENER = new RegExp(`${OPENER} `, 'g');

/**
 * Lists every ordinary space in `text` that French typography forbids, left to right.
 *
 * `index` is the offset of the space itself, so a caller replaces one character at that offset.
 * Both callers pass a masked line, so a colon inside a code span is not typography.
 */
export function spacingEdits(text: string): SpacingEdit[] {
  const edits: SpacingEdit[] = [];
  // An ordinary space before these marks is wrong in French, where the line may break there.
  // It does not occur in English, so one rule serves both languages.
  for (const match of text.matchAll(BEFORE_MARK)) {
    edits.push({
      index: match.index,
      insert: THIN.includes(match[1]) ? THIN_NBSP : NBSP,
      mark: match[1],
    });
  }
  for (const match of text.matchAll(AFTER_OPENER)) {
    edits.push({ index: match.index + 1, insert: NBSP, mark: OPENER });
  }
  // One space, one edit. The space in `« !` is both after the opener and before a mark,
  // so both scans claim it. Two edits at one index would insert two characters,
  // and would give `markdownlint --fix` two `fixInfo` with the same `editColumn`.
  // The mark's edit wins, because the mark decides the width (`THIN`).
  // It is first in the list because `BEFORE_MARK` runs first.
  const claimed = new Map<number, SpacingEdit>();
  for (const edit of edits) if (!claimed.has(edit.index)) claimed.set(edit.index, edit);
  return [...claimed.values()].sort((a, b) => a.index - b.index);
}

/**
 * Returns `text` with every space `spacingEdits` finds in `view` replaced,
 * or `text` itself when there is none.
 *
 * The marks are read from `view` and the result is written from `text`.
 * A caller that must not read inside a code span passes a length-preserving blinding of `text`.
 * Emphasis must stay readable in `view`: a sentence can end inside an emphasis span,
 * and `SEMBR002` reports the space there.
 */
export function spaced(text: string, view: string): string {
  const edits = spacingEdits(view);
  if (edits.length === 0) return text;
  let out = '';
  let cursor = 0;
  for (const { index, insert } of edits) {
    out += text.slice(cursor, index) + insert;
    cursor = index + 1;
  }
  return out + text.slice(cursor);
}
