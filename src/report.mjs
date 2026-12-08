/**
 * How far a set of documents is from the rules — the `report` behind `sembr-report`.
 *
 * It exists because of one asymmetry. A repository that turns a rule off cannot
 * measure its own gap: `markdownlint-cli2` merges the directory's configuration
 * into whatever `--config` passes, so a `SEMBR003: false` wins and the CLI can
 * only ever report nothing. Reading the rules through the `markdownlint` library
 * instead takes no configuration from the filesystem, which is what makes the
 * number obtainable — and a number is what decides whether to turn the rule on.
 *
 * Every rule the package ships, not a chosen one: the config to measure against
 * is derived from `rules`, so a rule added later is counted without touching
 * this.
 */
import { lint } from 'markdownlint/promise'
import rules from './index.mjs'

/**
 * Every rule on, and nothing else — markdownlint's own defaults are not the subject.
 *
 * Derived from `rules` and exported, so that a caller counting every rule — the report,
 * and the tests through `fixtures/rules.ts` — cannot name the set by hand. A set named by
 * tag drops a rule added under a third tag, and `SEMBR005` already carries neither of the
 * two obvious ones.
 */
export const EVERY_RULE = {
  default: false,
  ...Object.fromEntries(rules.map((rule) => [rule.names[0], true])),
}

/**
 * Count what each rule reports, per file and in total.
 *
 * A file with nothing to report is left out of `files` and still counted in `checked`, so
 * `files.length of checked` reads as the share of documents with something to say.
 *
 * @param {string[]} files paths to lint
 * @returns {Promise<{
 *   files: { file: string, counts: Record<string, number>, total: number }[],
 *   checked: number,
 *   totals: Record<string, number>,
 *   total: number,
 * }>}
 */
export async function report(files) {
  if (files.length === 0) return { files: [], checked: 0, totals: {}, total: 0 }
  // **`noInlineConfig`, or the configuration comes back in by the other door.** `lint()`
  // reads nothing from the filesystem, which is the point, but it honours configuration
  // written in the document — `markdownlint-configure-file`, `markdownlint-disable`,
  // `markdownlint-disable-line`. Without this, a file that turns a rule off at its top
  // reports the same zero the CLI gives, under a tool whose whole claim is to answer past
  // the configuration.
  const results = await lint({
    files,
    customRules: rules,
    config: EVERY_RULE,
    noInlineConfig: true,
  })

  const totals = {}
  const perFile = []
  // **The caller's order, not the result object's.** `lint()` reads the files concurrently
  // and keys its answer in completion order, which flips between runs — measured, one run in
  // three on two files. A report is read next to the last one, so its rows have to come back
  // in the order they were asked for. Duplicates are dropped here too: the result is keyed by
  // path, so a path given twice would otherwise be counted twice against one linted file.
  const seen = new Set()
  for (const file of files) {
    if (seen.has(file)) continue
    seen.add(file)
    const errors = results[file] ?? []
    if (errors.length === 0) continue
    const counts = {}
    for (const error of errors) {
      const rule = error.ruleNames[0]
      counts[rule] = (counts[rule] ?? 0) + 1
      totals[rule] = (totals[rule] ?? 0) + 1
    }
    perFile.push({ file, counts, total: errors.length })
  }
  return {
    files: perFile,
    // The denominator the caller prints: linted files, not arguments. `argv.length` counted
    // a duplicate path twice against one entry in the answer.
    checked: seen.size,
    totals,
    total: Object.values(totals).reduce((sum, n) => sum + n, 0),
  }
}
