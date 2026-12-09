/**
 * Tests the engine of `@larriereguichet/sembr-core` over a dialect that knows nothing of Markdown.
 *
 * Nothing is stubbed: these are the functions the Markdown host runs.
 * A Markdown assumption left in the core would fail here.
 *
 * The first group is about the geometry: a clause boundary takes the break,
 * a mark never opens a line, an atom is never split.
 * The second group, "what the comment dialect answers", is about the dialect's own answers.
 */

import type { Options } from '@larriereguichet/sembr-core/geometry';
import { engine, settle } from '@larriereguichet/sembr-core/geometry';
import { describe, expect, it } from 'vitest';
import { comments } from './dialect.ts';

/**
 * Wraps one run of docblock prose and returns the finished lines, each behind ` * `.
 *
 * The typography is off unless a test turns it on.
 * Otherwise every expected string would carry French non-breaking spaces.
 */
const wrapped = (text: string, width: number, options: Options = {}) => {
  const { lines } = engine(comments, settle({ width, minLine: 10, spacing: false, ...options }));
  return lines([text], ' * ', ' * ');
};

describe('the core geometry, over a dialect that is not Markdown', () => {
  it('breaks at the latest clause boundary that fits', () => {
    const lines = wrapped(
      'Le transcode est servi par Caddy, qui termine le TLS et relaie vers le conteneur interne.',
      60,
      { minLine: 30 },
    );
    expect(lines).toEqual([
      ' * Le transcode est servi par Caddy,',
      ' * qui termine le TLS et relaie vers le conteneur interne.',
    ]);
  });

  it('never opens a line on a mark that closes a clause', () => {
    const lines = wrapped('Une première proposition assez longue pour remplir la ligne ; et la seconde ensuite.', 60);
    expect(lines.every((line) => !/^ \* [;:!?»,)]/.test(line))).toBe(true);
    // French sets a space before `;`, so the mark is a token of its own.
    // The engine glues it back onto the word before it.
    expect(lines.join('\n')).toContain('ligne ;');
  });

  it('keeps every line within the width, the prefix counted', () => {
    const lines = wrapped(
      'Le lecteur arrive sur la page, le badge est vérifié, puis la redirection emmène vers le tableau de bord.',
      48,
      { minLine: 30 },
    );
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((line) => line.length <= 48)).toBe(true);
  });
});

describe('what the comment dialect answers', () => {
  /**
   * The clause boundary sits just before the tag, and width 32 makes the cut fall there.
   * Anywhere else in the sentence, the tag never reaches a line start,
   * and the test would pass with `opensBlock` returning `false`.
   *
   * The glued token makes the line run past `ligne,`.
   * A comment has no escape to offer instead.
   */
  it('never leaves a JSDoc tag at the start of a line, having no escape for one', () => {
    const lines = wrapped('Une phrase assez longue pour remplir la ligne, @param width ensuite ici.', 32);
    expect(lines).toContain(' * remplir la ligne, @param');
    expect(lines.some((line) => /^ \* @\w/.test(line))).toBe(false);
  });

  /** Width 33 is where the tag would be cut at its internal space if it were not an atom. */
  it('never splits an inline tag', () => {
    const lines = wrapped('Le résultat est passé à {@link reflowComment} puis comparé ici.', 33);
    expect(lines.join('\n')).toContain('{@link reflowComment}');
    expect(lines.some((line) => line.endsWith('{@link'))).toBe(false);
  });

  /**
   * The span must hold a space, or no width could cut it and the test would assert nothing.
   * Width 32 is where this one is cut without the masking.
   */
  it('never splits a code span', () => {
    const lines = wrapped('Le champ est comparé à `const width = 100` puis réécrit ici.', 32);
    expect(lines.join('\n')).toContain('`const width = 100`');
    expect(lines.some((line) => line.endsWith('`const'))).toBe(false);
  });

  it('reads the prose past the continuation marker, not the marker itself', () => {
    expect(comments.contentStart(' * une phrase')).toBe(3);
    expect(comments.contentStart('   *\tune phrase')).toBe(5);
    expect(comments.contentStart('une phrase')).toBe(0);
  });

  /**
   * The substitution must reach a mark in prose.
   * It must not reach one inside a code span or a block tag: `hideTypography` hides those.
   */
  it('sets French spacing in prose, and not inside a code span', () => {
    const [line] = wrapped('Deux règles : une ; et `a : b` aussi.', 200, { spacing: true });
    expect(line).toContain('r\u00e8gles\u00a0:');
    expect(line).toContain('une\u202f;');
    expect(line).toContain('`a : b`');
  });

  /**
   * An emphasis run is one token while it fits.
   * When it cannot fit, it is split into its words.
   * The delimiters stay on the first and the last word.
   */
  it('splits an emphasis run that cannot fit, and keeps its delimiters attached', () => {
    const long = '**Une proposition continue et bien assez longue pour dépasser la largeur demandée ici.**';
    const lines = wrapped(long, 40);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((line) => line.length <= 40)).toBe(true);
    expect(lines[0].startsWith(' * **Une')).toBe(true);
    expect(lines.at(-1)?.endsWith('.**')).toBe(true);
    expect(wrapped(long, 200)).toEqual([` * ${long}`]);
  });

  it('restores exactly what it masked', () => {
    const text = 'Voir `a > b`, {@link X} et **du gras** ici.';
    const { masked, view } = comments.mask(text);
    expect(masked).not.toContain('`');
    expect(view.restore(masked)).toBe(text);
  });
});
