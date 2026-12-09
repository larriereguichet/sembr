/**
 * Tests where a comment is, and the four places where code only looks like one.
 *
 * A regex gets each of these cases wrong, and a wrong answer rewrites code as prose.
 * The word check of `./docblock.ts` does not catch that, because the words survive.
 */

import { describe, expect, it } from 'vitest';
import { commentRanges } from './sources.ts';

/** The comments found in `source`, as their own text, in order. */
const found = (source: string) => commentRanges(source).map(({ pos, end }) => source.slice(pos, end));

describe('what is a comment', () => {
  it('finds a docblock, a line comment and a trailing one', () => {
    const source = ['/** Un docblock. */', 'const a = 1; // à la suite', '// une ligne', 'const b = 2;'].join('\n');
    expect(found(source)).toEqual(['/** Un docblock. */', '// à la suite', '// une ligne']);
  });

  it('finds a comment nested in a block, and one at the end of the file', () => {
    const source = ['function f() {', '  /* dedans */', '}', '// à la fin'].join('\n');
    expect(found(source)).toEqual(['/* dedans */', '// à la fin']);
  });
});

describe('what only looks like a comment', () => {
  it('does not read a regex literal holding a slash pair as a line comment', () => {
    const source = 'const r = /a\\/\\/b/;\nconst s = 1;';
    expect(found(source)).toEqual([]);
  });

  it('does not read a regex literal holding a star pair as a block comment', () => {
    const source = 'const r = /a\\/\\*b\\*\\//;\nconst s = 1;';
    expect(found(source)).toEqual([]);
  });

  it('does not read a string literal as a comment', () => {
    const source = 'const s = "/* pas un commentaire */";\nconst t = "// non plus";';
    expect(found(source)).toEqual([]);
  });

  /**
   * A template literal is the only string that may hold a raw newline.
   * So a `/**` at the start of a line can sit inside one, and no line-anchored pattern can tell.
   */
  it('does not read a template literal as a comment, newlines and all', () => {
    const source = ['const t = `', '/** pas un docblock */', '`;'].join('\n');
    expect(found(source)).toEqual([]);
  });

  it('tells division from a comment', () => {
    const source = 'const q = a / b;\nconst p = c /* vrai */ / d;';
    expect(found(source)).toEqual(['/* vrai */']);
  });
});

describe('the ranges themselves', () => {
  it('returns them sorted and disjoint, which is what the reflow requires', () => {
    const source = ['/** un */', 'const a = 1; // deux', '/* trois */'].join('\n');
    const ranges = commentRanges(source);
    expect(ranges.length).toBe(3);
    for (const [i, range] of ranges.entries()) {
      expect(range.end).toBeGreaterThan(range.pos);
      if (i > 0) expect(range.pos).toBeGreaterThanOrEqual(ranges[i - 1].end);
    }
  });

  it('reads TSX, where a lone `<` is not a comparison', () => {
    const source = ['const el = <div className="a">{/* dans le JSX */}</div>;'].join('\n');
    expect(found(source)).toEqual(['/* dans le JSX */']);
  });
});
