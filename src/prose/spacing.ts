/**
 * French typography's non-breaking spaces, and the one place that knows where they go.
 *
 * `SEMBR002` reports each ordinary space that should be one and offers a `fixInfo` per
 * occurrence; `sembr-format` applies the same substitution to a block it is about to
 * reflow. Two consumers, one rule: a document the formatter has written satisfies the
 * rule, so `lockstep` can assert every enforcing rule rather than switching this one off.
 *
 * **The substitution preserves the rendered output**, which is what lets a formatter whose
 * only MUST NOT is item 2 apply it: `render` collapses runs of `\s`, and `\s` matches
 * U+00A0 and U+202F as it matches a space, so both collapse to the same single space the
 * ordinary one did.
 *
 * It also does the thing the character is for. `tokenize` splits a line on plain spaces,
 * so a mark glued to its word by a non-breaking space is one token and no width can strand
 * it at the head of a line.
 */

/**
 * `SEMBR002`'s names, in markdownlint's order. Here rather than in the rule, because
 * `config.ts` matches them to read whether a repository has turned the substitution off
 * and a regex copied there is what drifted when `SEMBR003` gained an alias.
 */
export const SPACING_NAMES = ['SEMBR002', 'sembr-non-breaking-space'];

/**
 * One space this typography forbids: where it is, what replaces it, and which mark asked.
 *
 * `index` reads all three — the offset becomes a `fixInfo`'s column, the character its
 * `insertText`, the mark its message — and `format` reads the first two. Named so the
 * two consumers cannot come to disagree about the shape they read.
 */
export type SpacingEdit = { index: number; insert: string; mark: string };

/** The two spaces French typography distinguishes, named so they stay visible. */
export const NBSP = '\u00a0';
export const THIN_NBSP = '\u202f';

/**
 * The marks that want a non-breaking space before them, and the one that wants it after.
 * Stated once and interpolated, because every regex here has to agree about the set: a
 * mark added to one pattern and not another makes the two readings contradict each other.
 */
const MARKS = ';:!?%»';
export const OPENER = '«';

/** The subset of `MARKS` that takes a thin space; the rest take a full one. */
const THIN = ';!?%';

/** An ordinary space before a mark, and one after the opener. Two scans on purpose: a
 * single alternation would consume `« ;` once and report one of its two spaces. */
const BEFORE_MARK = new RegExp(` ([${MARKS}])`, 'g');
const AFTER_OPENER = new RegExp(`${OPENER} `, 'g');

/**
 * Every ordinary space in `text` that French typography forbids, left to right.
 *
 * `index` is the offset of the space itself, so a caller replacing one character at that
 * offset — a `fixInfo`, a slice — gets the right result, and `mark` is the punctuation that
 * asked for it. Read on a masked line by both callers, so a colon inside a code span is
 * not typography.
 */
export function spacingEdits(text: string): SpacingEdit[] {
  const edits: SpacingEdit[] = [];
  // An ordinary space before these is wrong in French (the line may break there) and does
  // not occur in English, so one rule serves both languages.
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
  // **One space, one edit.** A space in `« !` is both after the opener and before a mark,
  // so the two scans each claim it: `spaced` then wrote two characters where the source
  // had one, and the rule handed `markdownlint --fix` two `fixInfo` with the same
  // `editColumn` to resolve. The mark's reading wins, being the one that states a width —
  // `THIN` is a property of the mark — and it is first because `BEFORE_MARK` runs first.
  const claimed = new Map<number, SpacingEdit>();
  for (const edit of edits) if (!claimed.has(edit.index)) claimed.set(edit.index, edit);
  return [...claimed.values()].sort((a, b) => a.index - b.index);
}

/**
 * `text` with every such space replaced, and `text` itself when there are none.
 *
 * `view` is required, and is what the marks are read from while `text` is written: a
 * caller that must not read inside a code span passes a length-preserving masking of
 * itself. Emphasis is **not**
 * such a span — a sentence can end inside one, and `SEMBR002` reports the space there —
 * so a caller masking emphasis would miss what the rule reports.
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
