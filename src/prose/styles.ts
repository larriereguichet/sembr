/**
 * The break doctrines, and the names of the rule that selects between them.
 *
 * A module of its own, and a small one, because three places need these strings and none
 * of them should own them. `index` declares the rule, `config` matches the rule's key in a
 * configuration, and `cli` validates a flag — so leaving the list in any one of them makes
 * the other two copy it. `config` did, as a regex, and the branch that found it had just
 * added an alias to the rule it was copying.
 *
 * `sentences` is not the home either: it is about splitting sentences, and it held these
 * only because both importers already shared it.
 */

/**
 * - `one-sentence-per-line` is the spec: item 4's MUST puts a break after every sentence.
 * - `semantic-breaks-only` is the weaker reading — the column decides *whether* to break,
 *   the meaning decides *where* — so two whole sentences may share a line if they fit. A
 *   deliberate deviation from item 4, which `README.md` records as one.
 */
export const STYLES = {
  SENTENCE_PER_LINE: 'one-sentence-per-line',
  SEMANTIC_BREAKS: 'semantic-breaks-only',
} as const;

/** A doctrine this package implements, which is one of exactly two strings. */
export type Style = (typeof STYLES)[keyof typeof STYLES];

/** Whether a configured or typed value names a doctrine this package implements. */
export const isStyle = (value: unknown): value is Style => Object.values<string>(STYLES).includes(value as string);

/**
 * The geometric permission a doctrine grants: whether two whole sentences may share a line.
 *
 * Here and not at the call site for the reason this module exists. `cli.ts` translates the
 * doctrine into this one boolean — the engine takes the permission, so the vocabulary stops
 * at the bin — and the golden harness has to translate it the same way or it measures a
 * geometry the shipped tool would never produce. Two copies of a one-line mapping is how
 * `config` came to hold this module's list as a regex, which then drifted.
 *
 * **`unknown` and not `Style`**, because the bin asks this of a value it has not yet
 * refused: a configuration stating `SEMBR003: false` reaches here before `refusalOf`
 * throws. A predicate that answers "is this value the packing doctrine" is true of
 * anything; one that demands a doctrine would need a cast at the only call site that
 * matters.
 */
export const packsSentences = (style: unknown): boolean => style === STYLES.SEMANTIC_BREAKS;

/**
 * `SEMBR003`'s names, in markdownlint's order: the identifier, an alias naming the
 * *dimension* as every built-in does (`heading-style`, not `heading-atx`), and the rule's
 * old alias — kept so a configuration written against 0.3.0 still resolves, the way
 * `MD025` carries both `single-title` and `single-h1`.
 */
export const BREAK_STYLE_NAMES = ['SEMBR003', 'sembr-break-style', 'sembr-one-sentence-per-line'];
