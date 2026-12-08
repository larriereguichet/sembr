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
 * `config.mjs` matches them to read whether a repository has turned the substitution off
 * and a regex copied there is what drifted when `SEMBR003` gained an alias.
 */
export const SPACING_NAMES = ['SEMBR002', 'sembr-non-breaking-space']

/** `SEMBR006`'s names, the rule that reports the same character in the wrong place. */
export const STRAY_NAMES = ['SEMBR006', 'sembr-stray-non-breaking-space']

/** The two spaces French typography distinguishes, named so they stay visible. */
export const NBSP = '\u00a0'
export const THIN_NBSP = '\u202f'

/** The marks that take a thin space; the others in the set take a full one. */
const THIN = ';!?%'

/** The marks a non-breaking space may sit before, and the one it may sit after. */
const BEFORE = /[;:!?%»]/
const AFTER = '«'

/** Either of the two, which is what makes a space non-breaking. */
const UNBREAKABLE = new RegExp(`[${NBSP}${THIN_NBSP}]`)

/**
 * Every ordinary space in `text` that French typography forbids, left to right.
 *
 * `index` is the offset of the space itself, so a caller replacing one character at that
 * offset — a `fixInfo`, a slice — gets the right result, and `mark` is the punctuation that
 * asked for it. Read on a masked line by both callers, so a colon inside a code span is
 * not typography.
 */
export function missingSpaces(text) {
  const edits = []
  // An ordinary space before these is wrong in French (the line may break there) and does
  // not occur in English, so one rule serves both languages.
  for (const match of text.matchAll(/ ([;:!?%»])/g)) {
    edits.push({
      index: match.index,
      insert: THIN.includes(match[1]) ? THIN_NBSP : NBSP,
      mark: match[1],
    })
  }
  for (const match of text.matchAll(/« /g)) {
    edits.push({ index: match.index + 1, insert: NBSP, mark: '«' })
  }
  return edits.sort((a, b) => a.index - b.index)
}

/**
 * Every non-breaking space in `text` that **no** rule of French typography asks for.
 *
 * The complement of `missingSpaces`, and the same subject read the other way: the
 * character is invisible in a source file and forbids a break where it sits, so one that
 * nothing requires is a break decided by something nobody can see. Read on the same masked
 * view, since inside a code span it is a literal.
 */
export function straySpaces(text) {
  const strays = []
  for (let index = 0; index < text.length; index++) {
    if (!UNBREAKABLE.test(text[index])) continue
    if (BEFORE.test(text[index + 1] ?? '')) continue
    if (text[index - 1] === AFTER) continue
    strays.push({ index, character: text[index] })
  }
  return strays
}

/**
 * `text` with the non-breaking spaces French typography requires, and no others, and
 * `text` itself when it already has exactly those.
 *
 * `view` is what the marks are read from, `text` what is written: a caller that must not
 * read inside a code span passes a length-preserving masking of itself. Emphasis is **not**
 * such a span — a sentence can end inside one, and `SEMBR002` reports the space there —
 * so a caller masking emphasis would miss what the rule reports.
 */
export function spaced(text, view = text) {
  const edits = [
    ...missingSpaces(view).map(({ index, insert }) => ({ index, write: insert })),
    ...straySpaces(view).map(({ index }) => ({ index, write: ' ' })),
  ].sort((a, b) => a.index - b.index)
  if (edits.length === 0) return text
  let out = ''
  let cursor = 0
  // Both directions are one character written over one character, so one pass serves
  // them: the two sets cannot overlap, a space being neither non-breaking nor a mark.
  for (const { index, write } of edits) {
    out += text.slice(cursor, index) + write
    cursor = index + 1
  }
  return out + text.slice(cursor)
}
