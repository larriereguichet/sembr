/**
 * Counts how far a set of documents is from the rules.
 * `sembr-report` prints the result.
 *
 * A repository that turns a rule off cannot measure its own gap with the CLI.
 * `markdownlint-cli2` merges the directory's configuration into whatever `--config` passes,
 * so a `SEMBR003: false` wins and the CLI reports nothing.
 * The `markdownlint` library takes no configuration from the filesystem,
 * so this module lints through it.
 */

import { lint } from 'markdownlint/promise';
import rules from './rules.ts';

/** How often each rule fired, by identifier. */
export type Counts = Record<string, number>;

/**
 * What `report` returns: a row per file that reported anything, in the caller's order,
 * the totals, and `checked`, the number of files linted.
 */
export type Report = {
  files: { file: string; counts: Counts; total: number }[];
  checked: number;
  totals: Counts;
  total: number;
};

/**
 * Turns every rule of this package on, and markdownlint's own rules off.
 *
 * It is derived from `rules`, so a rule added later is counted without a change here.
 * The report and the tests (through `fixtures/rules.ts`) both use it.
 * A set named by tag would miss `SEMBR005`, which does not carry the `sembr` tag.
 */
export const EVERY_RULE = {
  default: false,
  ...Object.fromEntries(rules.map((rule) => [rule.names[0], true])),
};

/**
 * Counts what each rule reports, per file and in total.
 *
 * A file with nothing to report is left out of `files` and still counted in `checked`.
 */
export async function report(files: readonly string[]): Promise<Report> {
  if (files.length === 0) return { files: [], checked: 0, totals: {}, total: 0 };
  // `lint()` reads no configuration from the filesystem, but it honours inline configuration:
  // `markdownlint-configure-file`, `markdownlint-disable`, `markdownlint-disable-line`.
  // `noInlineConfig` stops a document from turning a rule off and reporting zero.
  const results = await lint({
    // `lint` is typed to take a mutable array, so it gets a copy of the caller's.
    files: [...files],
    customRules: rules,
    config: EVERY_RULE,
    noInlineConfig: true,
  });

  const totals: Counts = {};
  const perFile: Report['files'] = [];
  // Rows follow the caller's order. `lint()` reads the files concurrently and keys its result
  // in completion order, which changes between runs (measured: one run in three on two files).
  // A path given twice is counted once, because the result is keyed by path.
  const seen = new Set<string>();
  for (const file of files) {
    if (seen.has(file)) continue;
    seen.add(file);
    const errors = results[file] ?? [];
    if (errors.length === 0) continue;
    const counts: Counts = {};
    for (const error of errors) {
      const rule = error.ruleNames[0] as string;
      counts[rule] = (counts[rule] ?? 0) + 1;
      totals[rule] = (totals[rule] ?? 0) + 1;
    }
    perFile.push({ file, counts, total: errors.length });
  }
  return {
    files: perFile,
    // Linted files, not arguments: a path given twice is one file.
    checked: seen.size,
    totals,
    total: Object.values(totals).reduce((sum, n) => sum + n, 0),
  };
}
