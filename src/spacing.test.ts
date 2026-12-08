import { describe, expect, it } from 'vitest'
// @ts-expect-error — plain ESM JavaScript, shipped as-is.
import { spaced, spacingEdits } from './spacing.mjs'

const NBSP = ' '
const THIN_NBSP = ' '

/**
 * The shared substitution, read directly.
 *
 * `SEMBR002` and `sembr-format` both consume this module, and each has its own tests
 * through its own surface; what they cannot show is an edit list that is wrong *as a
 * list* — the rule hands every edit to markdownlint, which resolves overlaps its own way,
 * and the formatter applies them itself.
 */
describe('spacing — the edits both consumers read', () => {
  it('reports one edit per space, left to right', () => {
    expect(
      spacingEdits('Deux règles : une ; voilà').map((e: { index: number }) => e.index),
    ).toEqual([11, 17])
  })

  /**
   * A space after `«` that also precedes a mark is matched by both scans, which are two on
   * purpose. Two edits at one index made `spaced` insert two characters for one space —
   * render-equal and bounded, but a character the source never had — and reached `onError`
   * as two `fixInfo` with the same `editColumn`, an overlap for `--fix` to resolve.
   */
  it('reports one edit for a space two readings claim', () => {
    expect(spacingEdits('« ! »').map((e: { index: number }) => e.index)).toEqual([1, 3])
    expect(spaced('« ! »', '« ! »')).toBe(`«${THIN_NBSP}!${NBSP}»`)
  })

  it('returns the text itself when nothing is wrong', () => {
    const english = 'Two rules: one, and another.'
    expect(spaced(english, english)).toBe(english)
  })
})
