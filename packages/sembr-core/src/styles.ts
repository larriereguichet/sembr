/**
 * The two break doctrines, which are readings of the SemBr specification.
 *
 * A host needs these strings in three places: the rule that declares the choice,
 * the configuration reader that matches it, and the flag that overrides it.
 * This module owns the list so that none of the three copies it.
 *
 * The engine reads none of this: it takes the boolean that `packsSentences` returns.
 * A second host enforces the same two doctrines over a different notation,
 * under rule identifiers of its own.
 */

/**
 * - `one-sentence-per-line` is the spec: item 4's MUST puts a break after every sentence.
 * - `semantic-breaks-only` is the weaker reading:
 *   the column decides whether to break, the meaning decides where.
 *   So two whole sentences may share a line if they fit.
 *   It deviates from item 4 on purpose, and a host that offers it must tell its readers so.
 */
export const STYLES = {
  SENTENCE_PER_LINE: 'one-sentence-per-line',
  SEMANTIC_BREAKS: 'semantic-breaks-only',
} as const;

/** A doctrine this package implements. */
export type Style = (typeof STYLES)[keyof typeof STYLES];

/** Whether a configured or typed value names a doctrine this package implements. */
export const isStyle = (value: unknown): value is Style => Object.values<string>(STYLES).includes(value as string);

/**
 * Tells whether a doctrine lets two whole sentences share a line.
 *
 * A host translates the doctrine into this one boolean.
 * Its test harness must translate it the same way,
 * or it measures a geometry the shipped tool never produces.
 * Both call this function.
 *
 * `style` is `unknown` because a caller asks before it has refused an invalid value:
 * a configuration that turns the rule off reaches here before the refusal does.
 */
export const packsSentences = (style: unknown): boolean => style === STYLES.SEMANTIC_BREAKS;
