import { applyFixes } from 'markdownlint'
import { lint } from 'markdownlint/promise'
// @ts-expect-error — the rules are plain ESM JavaScript, shipped as-is.
import rules from '../index.mjs'
// @ts-expect-error — plain ESM JavaScript, shipped as-is.
import { EVERY_RULE } from '../report.mjs'

/**
 * Running this package's rules over a string: the one home for how a rule is switched on
 * for a test. Another `default: false` sibling, a parser option, `noInlineConfig` — each
 * is stated here and nowhere else, or the test files drift on what they are measuring.
 *
 * Lives under `src/fixtures/` for the reason [`sandbox.ts`](sandbox.ts) states: this
 * directory is the one `package.json`'s `files` excludes wholesale, so a helper named
 * anything else under `src` would ship.
 */

/** Run one rule over a document and return what it reported. */
export async function check(rule: string, markdown: string, config: Record<string, unknown> = {}) {
  const results = await lint({
    strings: { doc: markdown },
    customRules: rules,
    config: { default: false, [rule]: Object.keys(config).length > 0 ? config : true },
  })
  return results.doc
}

/** Run one rule and apply every fix it offers, as `--fix` would. */
export async function fix(rule: string, markdown: string) {
  return applyFixes(markdown, await check(rule, markdown))
}

/**
 * What the rules that **enforce** the practice report: the lockstep configuration.
 *
 * The default `sembr` switch and no per-test abbreviations, because that is the
 * configuration a divergence between the formatter and the rules would slip through.
 * `SEMBR002` is off: French spacing is not a reflow's business, and the formatter neither
 * inserts nor removes it. `SEMBR005` is absent by its own tag, which is the point of that
 * tag.
 */
export async function enforcing(markdown: string) {
  const results = await lint({
    strings: { doc: markdown },
    customRules: rules,
    config: { default: false, sembr: true, SEMBR002: false },
  })
  return results.doc
}

/**
 * How many times each rule this package ships fires, by identifier.
 *
 * **The rule set is `EVERY_RULE`, which `report.mjs` derives from `rules`**, so a rule
 * added later is counted here without an edit. Named by tag instead, these totals stop
 * being totals the moment a rule carries a third tag — silently, since a `toEqual` over a
 * smaller set still passes.
 */
export async function tally(markdown: string) {
  const results = await lint({ strings: { doc: markdown }, customRules: rules, config: EVERY_RULE })
  const counts: Record<string, number> = {}
  for (const { ruleNames } of results.doc) counts[ruleNames[0]] = (counts[ruleNames[0]] ?? 0) + 1
  return counts
}
