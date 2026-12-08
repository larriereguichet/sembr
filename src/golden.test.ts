import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { enforcing } from './fixtures/rules'
// @ts-expect-error — plain ESM JavaScript, shipped as-is.
import { overLong, reflow, render } from './format.mjs'
// @ts-expect-error — plain ESM JavaScript, shipped as-is.
import { STYLES, packsSentences } from './styles.mjs'

/**
 * **The golden harness: the formatter's whole output, frozen.**
 *
 * A change that moves `tokenize`, `latestCut` and the length measurement together is not
 * covered by tests written to remembered cases, however many of them are green. This file
 * is the other kind of instrument: the point is not that the bytes are *right*, it is that
 * a diff shows **exactly** which lines a change moves, in review, before it is believed.
 *
 * Four assertions per run, in rising order of what they would catch:
 *
 * 1. the bytes, against a committed file, which `vitest -u` regenerates;
 * 2. the render, which is the specification's one MUST NOT (item 2);
 * 3. the enforcing rules over the output, under the doctrine it was written with;
 * 4. the **residue**: prose lines the formatter could not bring under the width.
 *
 * **What keeps `-u` honest is that only the first survives it.** Regenerating rewrites the
 * bytes and leaves 2, 3 and 4 asserting what they asserted before, so a regeneration can
 * absorb a formatting change but not a broken render, a document the rules reject, or a
 * line the formatter failed to shorten. Without that asymmetry the whole file would be a
 * ratchet anyone could release.
 *
 * One blind spot, left open on purpose: `toMatchFileSnapshot` writes a file that is missing
 * and passes, so a fixture added to `CORPUS` arrives with golden files nobody has read, and
 * one removed leaves orphans behind that no test will fail on. A test cannot close it —
 * vitest flushes the files after the run, so any check reading the directory fails on a
 * cold regeneration, which is worse than the clutter. **Reviewing the commit closes it**:
 * a golden file is new output and a diff is where new output gets read.
 */

/** The frozen corpus: fixtures, never a live file, for the reason `structure.md` states. */
const CORPUS = ['corpus.md', 'corpus.fr.md', 'ddfc.fr.md', 'licence.md', 'structure.md', 'short.md']

/**
 * The runs: both doctrines at the shipped ceiling, and one narrow run, where the boundary
 * hunt is under pressure — at 60 the column chooses far more often than at 100.
 *
 * A run names its **doctrine** and `styles.mjs` maps it, so the harness takes the
 * permission the way the bin does. Derived rather than written out because `key` is
 * load-bearing twice, as the snapshot path and the test name, and a key that drifts from
 * `${width}-${style}` is the one mistake with no alarm: `toMatchFileSnapshot` writes a
 * missing file and passes, so the drift would quietly orphan a golden and create another.
 */
const RUNS = [
  { width: 100, style: STYLES.SENTENCE_PER_LINE },
  { width: 100, style: STYLES.SEMANTIC_BREAKS },
  { width: 60, style: STYLES.SENTENCE_PER_LINE },
].map((run) => ({
  ...run,
  key: `${run.width}-${run.style}`,
  packSentences: packsSentences(run.style),
}))

/**
 * Prose lines the formatter left over the width — measured 2026-12-08, and the number this
 * corpus exists to drive down.
 *
 * Every one of them is a single unbreakable token, in one of two kinds: **four** are an
 * emphasis span, which `mask` hides whole and which the next piece of work makes breakable
 * at its internal spaces — `ddfc.fr.md`'s subtitle and three of `structure.md`'s six; the
 * other **three** are a long `[text](url)`, an atom on purpose and not that work's business.
 *
 * Only the runs that leave one are listed. Fourteen of the eighteen are clean, and writing
 * their zeroes out buried the other four under the shape of a full grid.
 */
const RESIDUE: Record<string, number> = {
  'ddfc.fr.md@100-one-sentence-per-line': 1,
  'ddfc.fr.md@100-semantic-breaks-only': 1,
  'ddfc.fr.md@60-one-sentence-per-line': 1,
  'structure.md@60-one-sentence-per-line': 6,
}

describe('the golden corpus', () => {
  for (const name of CORPUS) {
    for (const run of RUNS) {
      it(`${name} at ${run.key}`, async () => {
        const original = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')
        const { text, prose } = reflow(original, run)

        await expect(text).toMatchFileSnapshot(`./fixtures/golden/${name}.${run.key}`)

        expect(render(text)).toBe(render(original))

        expect(await enforcing(text, run.style)).toHaveLength(0)

        expect(overLong(text, prose, run.width)).toBe(RESIDUE[`${name}@${run.key}`] ?? 0)
      })
    }
  }
})
