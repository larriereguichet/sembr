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
 * **Assertion 3 is weaker on the packed runs than it looks**, and the asymmetry above
 * should not be read as covering them evenly: under `semantic-breaks-only` the rule that
 * judges where a break falls stands aside by design, and `SEMBR005` is excluded by its own
 * tag, so six of the twenty-four runs are checked by `SEMBR001`, `002` and `004` alone.
 * There, break placement is held by assertion 4 and by the bytes, and by nothing else.
 *
 * The blind spot `toMatchFileSnapshot` leaves has two halves and only one is unclosable. A
 * *missing* golden is written and passes, and no test can see that: vitest flushes the
 * files after the run, so a check expecting them all fails on a cold regeneration.
 * Reviewing the commit closes that half — a golden file is new output, and a diff is where
 * new output gets read. An *orphan* is closable, and is closed below.
 */

/**
 * The frozen corpus: fixtures, never a live file, for the reason `structure.md` states.
 *
 * The four reference texts, plus two under `harness/` — **outside the glob the README
 * documents**, which is `src/fixtures/*.md` and does not descend. Both are invented
 * apparatus: `short.md` for short adjacent sentences, `structure.md` for the furniture
 * prose alone has none of. Counted as evidence they would dilute the figure the README
 * publishes, which is about prose that was found rather than written for the test.
 *
 * `structure.md` was a frozen copy of that README for a week, and that was wrong twice
 * over: a golden over a copy of a live document drifts from it in silence, and the copy
 * cost 519 lines to carry what ninety say. Written on purpose, it also *keeps* the residue
 * the harness counts, where a copy would have taken those lines with it.
 */
const CORPUS = [
  'corpus.md',
  'corpus.fr.md',
  'ddfc.fr.md',
  'licence.md',
  'harness/short.md',
  'harness/structure.md',
]

/**
 * The runs: both doctrines at the shipped ceiling and both at 60 columns, where the
 * boundary hunt is under pressure — at 60 the column chooses far more often than at 100.
 *
 * The packed run at 60 is the one `short.md` was added for, and it was left out until a
 * review asked why: over the four reference texts, packing at 60 changed nothing at all, so
 * six identical goldens. With a fixture of short adjacent sentences it changes 45 lines to
 * 41, and `wrap`'s bail-out under a narrow width — 98 columns under a width of 60, once —
 * is a packed-at-60 phenomenon that nothing else here reaches.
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
  { width: 60, style: STYLES.SEMANTIC_BREAKS },
].map((run) => ({
  ...run,
  key: `${run.width}-${run.style}`,
  packSentences: packsSentences(run.style),
}))

/**
 * Prose lines the formatter left over the width — measured 2026-12-08, and the number this
 * corpus exists to drive down.
 *
 * **Six distinct lines**, each a single unbreakable token in one of two kinds: **four** are
 * an emphasis span, which `mask` hides whole and which the next piece of work makes
 * breakable at its internal spaces — `ddfc.fr.md`'s subtitle and three `structure.md`
 * carries for that purpose; the other **two** are a long `[text](url)`, an atom on purpose
 * and not that work's business. So the number to beat is six, and the floor is two.
 *
 * Only the runs that leave one are listed. Sixteen of the twenty-four are clean, and
 * writing their zeroes out buried the other eight under the shape of a full grid. Eight
 * runs for six lines, because the same span overruns under either doctrine: packing cannot
 * shorten a line, it only decides whether two sentences share one.
 */
const RESIDUE: Record<string, number> = {
  'ddfc.fr.md.100-one-sentence-per-line': 1,
  'ddfc.fr.md.100-semantic-breaks-only': 1,
  'ddfc.fr.md.60-one-sentence-per-line': 1,
  'ddfc.fr.md.60-semantic-breaks-only': 1,
  'structure.md.100-one-sentence-per-line': 1,
  'structure.md.100-semantic-breaks-only': 1,
  'structure.md.60-one-sentence-per-line': 5,
  'structure.md.60-semantic-breaks-only': 5,
}

/** A golden is named for its fixture alone, the corpus holding one directory of paths. */
const golden = (name: string, key: string) => `${name.split('/').pop()}.${key}`

describe('the golden corpus', () => {
  for (const name of CORPUS) {
    for (const run of RUNS) {
      it(`${name} at ${run.key}`, async () => {
        const original = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')
        const { text, prose } = reflow(original, run)

        await expect(text).toMatchFileSnapshot(`./fixtures/golden/${golden(name, run.key)}`)

        expect(render(text)).toBe(render(original))

        expect(await enforcing(text, run.style)).toHaveLength(0)

        expect(overLong(text, prose, run.width)).toBe(RESIDUE[golden(name, run.key)] ?? 0)
      })
    }
  }

  /**
   * **Every golden on disk belongs to a run that still exists.** Stated in that direction
   * and not its converse, which is what makes it survive a cold regeneration: with the
   * directory empty or half-written, "nothing here is unexpected" holds vacuously, and the
   * assertion only bites once a fixture is renamed or a run retired and the stale output
   * lingers — passing for ever, since no test names it any more.
   */
  it('keeps no golden file an orphan', async () => {
    const { existsSync, readdirSync } = await import('node:fs')
    const directory = new URL('./fixtures/golden', import.meta.url)
    const expected = new Set(CORPUS.flatMap((n) => RUNS.map((run) => golden(n, run.key))))
    // A directory that is not there yet holds no orphan either, and that is the state a
    // cold regeneration passes through: the files are flushed after the run.
    const found = existsSync(directory) ? readdirSync(directory) : []
    expect(found.filter((file) => !expected.has(file))).toEqual([])
  })
})
