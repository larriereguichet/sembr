/**
 * Runs this package's rules over a string, for the tests.
 *
 * How a rule is switched on for a test is stated here and nowhere else:
 * a `default: false` sibling, a parser option, `noInlineConfig`.
 * Otherwise the test files drift on what they measure.
 *
 * This file lives under `src/fixtures/` for the reason `./sandbox.ts` states.
 */

import { applyFixes } from 'markdownlint';
import { lint } from 'markdownlint/promise';
import { EVERY_RULE } from '../markdownlint/report.ts';
import rules from '../markdownlint/rules.ts';

/** Runs one rule over a document and returns what it reported. */
export async function check(rule: string, markdown: string, config: Record<string, unknown> = {}) {
  const results = await lint({
    strings: { doc: markdown },
    customRules: rules,
    config: { default: false, [rule]: Object.keys(config).length > 0 ? config : true },
  });
  return results.doc;
}

/** Runs one rule and applies every fix it offers, as `--fix` would. */
export async function fix(rule: string, markdown: string) {
  return applyFixes(markdown, await check(rule, markdown));
}

/**
 * Returns what the enforcing rules report on `markdown`, under the lockstep configuration.
 *
 * It uses the default `sembr` tag and no per-test abbreviations.
 * That is the configuration a divergence between the formatter and the rules would slip through.
 * The tag covers every enforcing rule, `SEMBR002` included:
 * the formatter satisfies that rule because it applies the rule's own substitution.
 * `SEMBR005` does not carry the tag, so it is absent.
 *
 * `style` states the doctrine the document was written under.
 * It is needed wherever the formatter packed: linted under the default doctrine,
 * a packed document reports every packed line.
 *
 * `SEMBR003` is spread after the tag, because of the order in which markdownlint settles keys.
 * A tag is a configuration key like a name or an alias, and the last spelling wins.
 * A `sembr` placed after the rule's own object would overwrite it and restore the default.
 */
export async function enforcing(markdown: string, style?: string) {
  const results = await lint({
    strings: { doc: markdown },
    customRules: rules,
    config: { default: false, sembr: true, ...(style ? { SEMBR003: { style } } : {}) },
  });
  return results.doc;
}

/**
 * Counts how many times each rule of this package fires, by identifier.
 *
 * The rule set is `EVERY_RULE`, which `report.ts` derives from `rules`,
 * so a rule added later is counted without an edit here.
 * Named by tag, the totals would miss any rule that carries a third tag.
 * Nothing would fail, since a `toEqual` over a smaller set still passes.
 */
export async function tally(markdown: string) {
  const results = await lint({ strings: { doc: markdown }, customRules: rules, config: EVERY_RULE });
  const counts: Record<string, number> = {};
  for (const { ruleNames } of results.doc) counts[ruleNames[0]] = (counts[ruleNames[0]] ?? 0) + 1;
  return counts;
}
