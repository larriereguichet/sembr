/**
 * **Where a comment is, and the four places something only looks like one.**
 *
 * This is the file that justifies depending on a parser at all.
 * Every case below is one a regex gets wrong,
 * and getting one wrong means rewriting code as though it were prose —
 * the only way this tool can corrupt a file that its two invariants would not catch,
 * since the words of a mangled regex are preserved just as faithfully as the words of a sentence.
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
   * The one hazard no line-anchored heuristic survives:
   * a template literal is the only string that may carry a raw newline,
   * so a `/**` of its own at the start of a line is inside it and not a comment.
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
