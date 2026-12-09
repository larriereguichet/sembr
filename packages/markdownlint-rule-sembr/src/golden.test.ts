import { readFileSync } from 'node:fs';
import { packsSentences, STYLES } from '@larriereguichet/sembr-core/styles';
import { describe, expect, it } from 'vitest';
import { enforcing } from './fixtures/rules.ts';
import { render } from './markdown/document.ts';
import { overLong, reflow } from './markdown/reflow.ts';

/**
 * The golden harness: the formatter's whole output, frozen.
 *
 * Tests written to remembered cases do not cover a change that moves `tokenize`,
 * `latestCut` and the length measurement together.
 * The goldens do not claim that the bytes are right.
 * They make a diff show which lines a change moves, in review.
 *
 * Four assertions per run:
 *
 * 1. The bytes, against a committed file, which `vitest -u` regenerates.
 * 2. The render, which is the specification's one MUST NOT (item 2).
 * 3. The enforcing rules over the output, under the doctrine it was written with.
 * 4. The residue: prose lines the formatter could not bring under the width.
 *
 * Only the bytes survive `vitest -u`.
 * Regenerating rewrites the bytes and leaves 2, 3 and 4 asserting what they asserted before.
 * So a regeneration can absorb a formatting change, but not a broken render,
 * a document the rules reject, or a line the formatter failed to shorten.
 *
 * Assertion 3 is weaker on the packed runs.
 * Under `semantic-breaks-only` the rule that judges where a break falls stands aside by design,
 * and `SEMBR005` is excluded by its own tag.
 * So twelve of the twenty-four runs are checked by `SEMBR001`, `002` and `004` alone.
 * There, break placement is held only by assertion 4 and by the bytes.
 *
 * `toMatchFileSnapshot` writes a missing golden and passes, and no test can see that.
 * vitest flushes the files after the run,
 * so a check expecting them all would fail on a cold regeneration.
 * Reviewing the commit covers it, because a new golden file shows in the diff.
 * An orphan golden is caught by the test 'keeps no golden file an orphan'.
 */

/**
 * The frozen corpus: fixtures, never a live file, for the reason `structure.md` states.
 * A golden over a copy of a live document drifts from it in silence.
 *
 * The four reference texts, plus two under `harness/`.
 * The README documents the glob `src/fixtures/*.md`, which does not descend,
 * so these two sit outside it.
 * Both are invented for the harness: `short.md` holds short adjacent sentences,
 * and `structure.md` the block structures that prose alone has none of.
 * The figure the README publishes is about prose that was found, so these two must not count in it.
 *
 * `structure.md` also keeps the residue the harness counts.
 */
const CORPUS = ['corpus.md', 'corpus.fr.md', 'ddfc.fr.md', 'licence.md', 'harness/short.md', 'harness/structure.md'];

/**
 * The runs: both doctrines at the shipped ceiling, and both at 60 columns.
 * At 60 the column chooses far more often than at 100, so the boundary hunt is under pressure.
 *
 * The packed run at 60 needs `short.md`: over the four reference texts,
 * packing at 60 changes nothing.
 * `wrap`'s bail-out under a narrow width is also reached only by a packed run at 60.
 *
 * A run names its doctrine and `styles.ts` maps it,
 * so the harness takes the permission as the bin does.
 * `key` is derived because it is used twice, as the snapshot path and as the test name.
 * A key that drifted from `${width}-${style}` would raise no alarm:
 * `toMatchFileSnapshot` writes a missing file and passes,
 * so the drift would orphan one golden and create another.
 */
const RUNS = [
  { width: 100, style: STYLES.SENTENCE_PER_LINE },
  { width: 100, style: STYLES.SEMANTIC_BREAKS },
  { width: 60, style: STYLES.SENTENCE_PER_LINE },
  { width: 60, style: STYLES.SEMANTIC_BREAKS },
].map((run) => ({
  ...run,
  key: `${run.width}-${run.style}`,
  packSentences: packsSentences(run.style),
}));

/**
 * The residue per golden: prose lines the formatter left over the width.
 *
 * Two distinct lines, and both are a long `[text](url)`.
 * A link is an atom on purpose: a destination carries no space to break at,
 * and a break in the text would not shorten it.
 * That is the floor, and the corpus is on it.
 *
 * Only the runs that leave a residue are listed.
 * Twenty of the twenty-four are clean.
 * The two lines take four runs because the same link overruns under either doctrine:
 * packing cannot shorten a line, it only decides whether two sentences share one.
 */
const RESIDUE: Record<string, number> = {
  'structure.md.100-one-sentence-per-line': 1,
  'structure.md.100-semantic-breaks-only': 1,
  'structure.md.60-one-sentence-per-line': 2,
  'structure.md.60-semantic-breaks-only': 2,
};

/** Names a golden by its fixture's file name: the goldens sit in one flat directory. */
const golden = (name: string, key: string) => `${name.split('/').pop()}.${key}`;

describe('the golden corpus', () => {
  for (const name of CORPUS) {
    for (const run of RUNS) {
      it(`${name} at ${run.key}`, async () => {
        const original = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
        const { text, prose } = reflow(original, run);

        await expect(text).toMatchFileSnapshot(`./fixtures/golden/${golden(name, run.key)}`);

        expect(render(text)).toBe(render(original));

        expect(await enforcing(text, run.style)).toHaveLength(0);

        expect(overLong(text, prose, run.width)).toBe(RESIDUE[golden(name, run.key)] ?? 0);
      });
    }
  }

  /**
   * Every golden on disk belongs to a run that still exists.
   * The converse is not asserted, so the test survives a cold regeneration:
   * with the directory empty or half-written, nothing in it is unexpected.
   * The assertion fails once a fixture is renamed or a run retired and the
   * stale output stays on disk.
   * No other test names that file any more.
   */
  it('keeps no golden file an orphan', async () => {
    const { existsSync, readdirSync } = await import('node:fs');
    const directory = new URL('./fixtures/golden', import.meta.url);
    const expected = new Set(CORPUS.flatMap((n) => RUNS.map((run) => golden(n, run.key))));
    // A missing directory holds no orphan either.
    // A cold regeneration passes through that state, because the files are flushed after the run.
    const found = existsSync(directory) ? readdirSync(directory) : [];
    expect(found.filter((file) => !expected.has(file))).toEqual([]);
  });
});
