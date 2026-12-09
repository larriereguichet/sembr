/**
 * Holds what the rules and the configuration reader share about markdownlint's configuration:
 * the names of a rule, and how a list-valued parameter is read.
 *
 * It is a file of its own so that `rules.ts` and `config.ts` do not import each other.
 * Otherwise the published rule entry point would pull in the filesystem walk,
 * or the walk would pull in the rules.
 *
 * Rule identifiers stay out of `@larriereguichet/sembr-core`.
 * They are this host's vocabulary, and another host numbers and names its own rules.
 */

/**
 * `SEMBR002`'s names, in markdownlint's order.
 * `config.ts` builds its key matcher from this list, so the matcher cannot drift from the rule.
 */
export const SPACING_NAMES = ['SEMBR002', 'sembr-non-breaking-space'];

/**
 * `SEMBR003`'s names, in markdownlint's order:
 *
 * - the identifier;
 * - an alias naming the dimension, as every built-in does (`heading-style`, not `heading-atx`);
 * - the old alias, kept so that a configuration written against 0.3.0 still resolves.
 *
 * `MD025` keeps an old alias in the same way: it carries both `single-title` and `single-h1`.
 */
export const BREAK_STYLE_NAMES = ['SEMBR003', 'sembr-break-style', 'sembr-one-sentence-per-line'];

/**
 * Reads a rule parameter that adds strings to a default list.
 * Returns `undefined` if the value is not a list of strings.
 *
 * Every element is checked, because a non-string element throws in the middle of a lint.
 * `[42]` throws `a.toLowerCase is not a function` inside `sentence-splitter`,
 * and the same call throws when `SEMBR005` lowercases its function words.
 *
 * Three readers go through this function: `SEMBR003`'s `abbreviations`,
 * `SEMBR005`'s `function_words` and `config.ts`'s `abbreviationsOf`.
 */
export const stringList = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : undefined;

/** Reads a column: a positive whole number of characters. Anything else states none. */
export const columnOf = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
