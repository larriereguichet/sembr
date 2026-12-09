/**
 * **The two invariants, and then the geometry.**
 *
 * A Markdown reflow is checked against a render: change the bytes, render both,
 * and any difference condemns the edit.
 * A comment has no render, so the checks here are the substitute,
 * and they are the reason to trust the thing at all —
 * every other test in this file is about where a line lands,
 * which matters less than never corrupting a file.
 *
 * The corpus is this package's own sources,
 * which is the only corpus it can read without reaching outside itself,
 * and is real prose written before the tool existed.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type CommentRange, overLong, reflowComments, reflowDocblock, words } from './docblock.ts';

const block = (...lines: string[]) => lines.join('\n');

/** Every `.ts` of this package, as text: prose written without the tool in mind. */
const ownSources = () =>
  readdirSync(new URL('.', import.meta.url))
    .filter((name) => name.endsWith('.ts'))
    .map((name) => ({ name, text: readFileSync(new URL(name, import.meta.url), 'utf8') }));

describe('what a reflow may never do', () => {
  it('keeps every word of every docblock in this package, at four widths', () => {
    for (const { name, text } of ownSources()) {
      for (const width of [40, 60, 80, 100]) {
        const ranges = docblocksOf(text);
        const after = reflowComments(text, ranges, { width, spacing: false });
        expect(words(after), `${name} at ${width}`).toEqual(words(text));
      }
    }
  });

  it('changes nothing outside the ranges it is given', () => {
    const source = block(
      'const a = 1;',
      '/**',
      ' * Une phrase bien plus longue que la largeur demandée ici.',
      ' */',
      'const b = 2;',
    );
    const ranges = docblocksOf(source);
    const after = reflowComments(source, ranges, { width: 30, spacing: false });
    expect(after.startsWith('const a = 1;\n')).toBe(true);
    expect(after.endsWith('\nconst b = 2;')).toBe(true);
    expect(after).not.toBe(source); // the comment did move, or this test proves nothing
  });

  it('is idempotent: reflowing its own output changes nothing', () => {
    for (const { name, text } of ownSources()) {
      const once = reflowComments(text, docblocksOf(text), { width: 60, spacing: false });
      const twice = reflowComments(once, docblocksOf(once), { width: 60, spacing: false });
      expect(twice, name).toBe(once);
    }
  });
});

describe('the residue it could not shorten', () => {
  /**
   * The counterpart of `sembr-format`'s `overLong`, and the reason it exists here too:
   * a reflow that cannot bring a line under the width must *say so*.
   * `wrap` emits a sentence unbroken when every candidate break is one a rule would flag,
   * so a long line is a legitimate output —
   * and an invisible one is how a pass gets called a success while it adds ten of them.
   */
  it('counts the comment lines past the ceiling, and nothing else', () => {
    const source = [
      'const before = 1; // a code line far longer than the ceiling given below, by a wide margin',
      '/**',
      ' * Courte.',
      ' * Une ligne de prose bien plus longue que le plafond de quarante colonnes demandé ici.',
      ' */',
    ].join('\n');
    const ranges = docblocksOf(source);
    expect(overLong(source, ranges, 40)).toBe(1);
    expect(overLong(source, ranges, 200)).toBe(0);
  });

  it('counts a line of the comment that opens or closes it, since those are lines too', () => {
    const source = ['/** une ouverture bien plus longue que vingt colonnes */'].join('\n');
    expect(overLong(source, docblocksOf(source), 20)).toBe(1);
  });
});

describe('the lines a docblock refuses to reflow', () => {
  const cases: [string, string][] = [
    ['a JSDoc block tag', ' * @param width la largeur en colonnes, qui est bien plus longue que trente'],
    ['a list item', ' * - un élément de liste assez long pour dépasser largement la largeur'],
    ['an ordered item', ' * 1. un élément numéroté assez long pour dépasser largement la largeur'],
    ['a heading', ' * ## un titre assez long pour dépasser largement la largeur demandée'],
    ['a table row', ' * | une | table | dont la ligne dépasse largement la largeur demandée |'],
    ['a blockquote', ' * > une citation assez longue pour dépasser largement la largeur'],
    ['an indented line', ' *   la suite indentée d’un élément, assez longue pour dépasser la largeur'],
  ];
  for (const [what, line] of cases) {
    it(`leaves ${what} byte-identical`, () => {
      const source = block('/**', line, ' */');
      expect(reflowDocblock(source, { width: 30, spacing: false })).toBe(source);
    });
  }

  it("leaves a fence's contents alone, prose-shaped though they are", () => {
    const source = block(
      '/**',
      ' * ```sh',
      ' * une commande assez longue pour dépasser largement la largeur demandée ici',
      ' * ```',
      ' */',
    );
    expect(reflowDocblock(source, { width: 30, spacing: false })).toBe(source);
  });

  it('leaves a single-line comment alone, whatever its length', () => {
    const source = '/** Une phrase bien plus longue que la largeur demandée ici, et pourtant intacte. */';
    expect(reflowDocblock(source, { width: 30, spacing: false })).toBe(source);
  });
});

describe('where the break lands', () => {
  it('breaks at a clause boundary, behind the marker of the run', () => {
    const source = block(
      '/**',
      ' * Le transcode est servi par Caddy, qui termine le TLS et relaie vers le conteneur.',
      ' */',
    );
    expect(reflowDocblock(source, { width: 50, spacing: false }).split('\n')).toEqual([
      '/**',
      ' * Le transcode est servi par Caddy,',
      ' * qui termine le TLS et relaie vers le conteneur.',
      ' */',
    ]);
  });

  it('joins the lines of one paragraph and keeps the blank line between two', () => {
    const source = block('/**', ' * Une phrase', ' * coupée en deux.', ' *', ' * Un autre paragraphe.', ' */');
    expect(reflowDocblock(source, { width: 100, spacing: false }).split('\n')).toEqual([
      '/**',
      ' * Une phrase coupée en deux.',
      ' *',
      ' * Un autre paragraphe.',
      ' */',
    ]);
  });

  it('keeps the indent of a comment nested in a class', () => {
    const source = block('  /**', '  * Une phrase bien plus longue que la largeur, nichée dans une classe.', '  */');
    const lines = reflowDocblock(source, { width: 40, spacing: false }).split('\n');
    expect(lines.length).toBeGreaterThan(3);
    expect(lines.slice(1, -1).every((line) => line.startsWith('  * '))).toBe(true);
  });
});

/**
 * The ranges of this file's own test fixtures, found the crude way — on purpose.
 *
 * Every string here is a comment the test wrote itself,
 * so where it starts is known and nothing has to be lexed.
 * The real question, which lexer finds a comment in a source file without mistaking a regex or a
 * template literal for one, is open and documented in the README;
 * a test that answered it here would be answering it twice.
 */
function docblocksOf(source: string): CommentRange[] {
  const ranges: CommentRange[] = [];
  const open = /^[ \t]*\/\*/gm;
  for (const match of source.matchAll(open)) {
    const pos = match.index + match[0].indexOf('/*');
    const end = source.indexOf('*/', pos);
    if (end === -1) continue;
    ranges.push({ pos, end: end + 2 });
  }
  return ranges.filter((r, i) => i === 0 || r.pos >= ranges[i - 1].end);
}
