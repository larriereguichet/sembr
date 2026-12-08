import { applyFixes } from 'markdownlint'
import { lint } from 'markdownlint/promise'
// @ts-expect-error — the rules are plain ESM JavaScript, shipped as-is.
import rules from '../index.mjs'
// @ts-expect-error — plain ESM JavaScript, shipped as-is.
import { EVERY_RULE } from '../report.mjs'

/**
 * Running this package's rules over a string, which four places were doing four ways.
 *
 * `index.test.ts` had `check` and `fix`; `format.test.ts` grew `reported` beside them,
 * which welded `SEMBR003` into the config key, so the next case in the same block
 * hand-rolled a fifth `lint` call for `SEMBR002` and pulled in an `applyFixes` import that
 * existed only because `fix` was in another file. The cost was not the duplication: it was
 * that switching a rule on for a string test — another `default: false` sibling, a parser
 * option, `noInlineConfig` — had to be remembered in two files and four places.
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
 * What the rules that **enforce** the practice report — the lockstep configuration, and the
 * third copy of it in this repository.
 *
 * Under the default `sembr` switch and no per-test abbreviations, because that is the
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
 * **The rule set comes from `EVERY_RULE`, which `report.mjs` derives from `rules`.** Named
 * by hand here it was two tags, `sembr` and `sembr-measure`, and tags are chosen per rule:
 * `SEMBR005` deliberately carries neither of the obvious ones. A sixth rule under a third
 * tag would have dropped out of the totals this returns and every `toEqual` over them
 * would have stayed green.
 */
export async function tally(markdown: string) {
  const results = await lint({ strings: { doc: markdown }, customRules: rules, config: EVERY_RULE })
  const counts: Record<string, number> = {}
  for (const { ruleNames } of results.doc) counts[ruleNames[0]] = (counts[ruleNames[0]] ?? 0) + 1
  return counts
}
