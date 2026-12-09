/**
 * **The seam, asserted.** Every test here runs `@larriereguichet/sembr-core`'s engine —
 * the same functions the Markdown host runs, imported from the same package,
 * with nothing stubbed — over a dialect that knows nothing of Markdown.
 * If the core had kept one Markdown assumption, these would be the tests that found it.
 *
 * They are deliberately about the *geometry* and not about comments:
 * that a clause boundary takes the break, that a mark never opens a line,
 * that an atom is never split.
 * The comment-specific claims are the dialect's own, and sit below them.
 */

import type { Options } from '@larriereguichet/sembr-core/geometry';
import { engine, settle } from '@larriereguichet/sembr-core/geometry';
import { describe, expect, it } from 'vitest';
import { comments } from './dialect.ts';

/**
 * One run of docblock prose, as finished lines behind the ` * ` a docblock carries.
 *
 * `settle` rather than a spread over the defaults: the core owns what an absent option means,
 * and the spread is the form its docblock documents as a silent no-op.
 *
 * **The typography is off unless a test asks for it.** These tests are about the geometry,
 * and a French non-breaking space inside the expected strings would be a second
 * subject in every assertion.
 * The one test that is about it turns it on.
 */
const wrapped = (text: string, width: number, options: Options = {}) => {
  const { lines } = engine(comments, settle({ width, minLine: 10, spacing: false, ...options }));
  return lines(text, ' * ', ' * ');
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
    // The mechanism, not just its absence: French sets a space before `;`, so the mark is
    // its own token and is glued back onto the word before it. The boundary itself falls
    // past the width here, so no cut can take it — which is why the claim is the gluing.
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
   * The clause boundary sits immediately before the tag,
   * and the width is the one that makes the cut fall there:
   * without the gluing the second line opens on `@param`, which is a block tag the moment it does.
   * The input and the width are both chosen — measured, not guessed —
   * because with the tag anywhere else in the sentence the fill never puts it at a line start and
   * the test would pass with `opensBlock` returning `false`.
   *
   * It costs the clean break: the line runs on past `ligne,` to carry the glued token.
   * That is the trade, and a comment has no escape to offer instead.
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
   * **A code span is only ever at risk when it holds a space**, and `source.text` holds none —
   * so the obvious fixture asserted nothing: no tokenising could have cut it at any width.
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
   * **`hideTypography` had no caller at all** until the per-block pipeline moved into the core:
   * it existed to satisfy a type.
   * This is what holds it now —
   * the substitution must reach a mark in prose and must not reach one inside a code span or a
   * block tag, which is the whole reason a dialect narrows the view it is read through.
   */
  it('sets French spacing in prose, and not inside a code span', () => {
    const [line] = wrapped('Deux règles : une ; et `a : b` aussi.', 200, { spacing: true });
    expect(line).toContain('r\u00e8gles\u00a0:');
    expect(line).toContain('une\u202f;');
    expect(line).toContain('`a : b`');
  });

  /**
   * **An emphasis run is split when it cannot fit, and only then.**
   *
   * It was an atom at any width,
   * on the argument that nothing here parses so a split might strand a delimiter.
   * That argument was about *finding* the span, and `ATOM` finds it exactly —
   * so the Markdown dialect's answer applies unchanged:
   * the run is one token until it cannot be one, and then it is its words,
   * the delimiters riding on the first and the last.
   *
   * Measured consequence: reflowing this repository's own comments left two lines past 100 columns,
   * and both were a whole sentence wrapped in `**…**` — this codebase's habit for a lead-in.
   * Nothing else overran.
   */
  it('splits an emphasis run that cannot fit, and keeps its delimiters attached', () => {
    const long = '**Une proposition continue et bien assez longue pour dépasser la largeur demandée ici.**';
    const lines = wrapped(long, 40);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((line) => line.length <= 40)).toBe(true);
    expect(lines[0].startsWith(' * **Une')).toBe(true);
    expect(lines.at(-1)?.endsWith('.**')).toBe(true);
    // The run is still one token when it fits, so nothing moves for spans that do not need it.
    expect(wrapped(long, 200)).toEqual([` * ${long}`]);
  });

  it('restores exactly what it masked', () => {
    const text = 'Voir `a > b`, {@link X} et **du gras** ici.';
    const { masked, view } = comments.mask(text);
    expect(masked).not.toContain('`');
    expect(view.restore(masked)).toBe(text);
  });
});
