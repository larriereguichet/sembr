/**
 * What the rules and the configuration reading must agree on about markdownlint's own
 * configuration: how a rule is named, and how a list-valued parameter is read.
 *
 * It is a file of its own because the two readers must not import each other.
 * `rules.ts` declares the rules and `config.ts` walks the directory tree to find what a repository
 * says about them; a shared constant in either would make the published rule entry point pull in
 * the filesystem walk, or the walk pull in the rules.
 *
 * **None of it belongs in `@larriereguichet/sembr-core`, where two of these lived.**
 * A rule identifier is this host's vocabulary: a second host —
 * a linter over code comments — numbers and names its own rules,
 * and would have inherited `SEMBR002` from the core for no reason but history.
 */

/**
 * `SEMBR002`'s names, in markdownlint's order.
 * Here rather than in the rule,
 * because `config.ts` matches them to read whether a repository has turned the substitution off and
 * a regex copied there is what drifted when `SEMBR003` gained an alias.
 */
export const SPACING_NAMES = ['SEMBR002', 'sembr-non-breaking-space'];

/**
 * `SEMBR003`'s names, in markdownlint's order: the identifier,
 * an alias naming the *dimension* as every built-in does (`heading-style`, not `heading-atx`),
 * and the rule's old alias — kept so a configuration written against 0.3.0 still resolves,
 * the way `MD025` carries both `single-title` and `single-h1`.
 */
export const BREAK_STYLE_NAMES = ['SEMBR003', 'sembr-break-style', 'sembr-one-sentence-per-line'];

/**
 * A rule parameter that is an added-to list of strings, or `undefined` if it is not one.
 *
 * **Every element, not just the array.** A non-string element is not inert:
 * `[42]` throws `a.toLowerCase is not a function` inside `sentence-splitter`,
 * and in `DEFAULT_FUNCTION_WORDS`'s `Set` it throws on the same call —
 * an uncaught exception in the middle of a lint rather than a reported error.
 *
 * The one home for the check, which `SEMBR003`'s `abbreviations`,
 * `SEMBR005`'s `function_words` and `config.ts`'s `abbreviationsOf` all read a list through.
 */
export const stringList = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : undefined;
