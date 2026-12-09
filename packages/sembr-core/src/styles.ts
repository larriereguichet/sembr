/**
 * The two break doctrines, which are a reading of the specification and not one host's
 * parameter.
 *
 * A module of its own, and a small one, because a host needs these strings in three
 * places and none of them should own them: the rule that declares the choice, the
 * configuration reading that matches it, and the flag that overrides it. Leaving the list
 * in any one makes the other two copy it — one did, as a regex, and the branch that found
 * it had just added an alias to the thing it was copying.
 *
 * **The engine does not read any of this.** It takes the geometric permission below, so
 * the doctrine's vocabulary stops at whatever translates a configuration into settings.
 * The module is here rather than in a host because the doctrines are the practice's: a
 * second host enforces the same two over a different notation, and its own rule
 * identifiers are its own business.
 *
 * `sentences` is not the home either: it is about splitting sentences, and it held these
 * only because both importers already shared it.
 */

/**
 * - `one-sentence-per-line` is the spec: item 4's MUST puts a break after every sentence.
 * - `semantic-breaks-only` is the weaker reading — the column decides *whether* to break,
 *   the meaning decides *where* — so two whole sentences may share a line if they fit. A
 *   deliberate deviation from item 4, and a host that offers it owes its readers that much.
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
 * Here and not at the call site for the reason this module exists. A host translates the
 * doctrine into this one boolean, and its own test harness has to translate it the same way
 * or it measures a geometry the shipped tool would never produce. Two copies of a one-line
 * mapping is how a configuration reader came to hold this module's list as a regex, which
 * then drifted.
 *
 * **`unknown` and not `Style`**, because a caller asks this of a value it has not yet
 * refused: a configuration that turns the rule off reaches here before the refusal does. A
 * predicate that answers "is this value the packing doctrine" is true of anything; one that
 * demands a doctrine would need a cast at the only call site that matters.
 */
export const packsSentences = (style: unknown): boolean => style === STYLES.SEMANTIC_BREAKS;
