import { describe, expect, it } from 'vitest';
import { spaced, spacingEdits } from './spacing.ts';

const NBSP = ' ';
const THIN_NBSP = ' ';

/**
 * Tests the edit list itself.
 *
 * `SEMBR002` and `sembr-format` each test this module through their own surface.
 * Neither can show an edit list that is wrong as a list:
 * the rule hands every edit to markdownlint, which resolves overlaps its own way,
 * and the formatter applies them itself.
 */
describe('spacing — the edits both consumers read', () => {
  it('reports one edit per space, left to right', () => {
    expect(spacingEdits('Deux règles : une ; voilà').map((e) => e.index)).toEqual([11, 17]);
  });

  /**
   * A space after `«` that also precedes a mark is matched by both scans of `spacingEdits`.
   * Two edits at one index make `spaced` insert two characters for one space.
   * They also reach `onError` as two `fixInfo` with the same `editColumn`,
   * an overlap for `--fix` to resolve.
   */
  it('reports one edit for a space two readings claim', () => {
    expect(spacingEdits('« ! »').map((e) => e.index)).toEqual([1, 3]);
    expect(spaced('« ! »', '« ! »')).toBe(`«${THIN_NBSP}!${NBSP}»`);
  });

  it('returns the text itself when nothing is wrong', () => {
    const english = 'Two rules: one, and another.';
    expect(spaced(english, english)).toBe(english);
  });
});
