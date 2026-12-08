/**
 * The package's entry, and nothing but a door.
 *
 * What a consumer writes is `customRules: ["markdownlint-rule-sembr"]`, a bare specifier,
 * so the layout behind it is ours to arrange: the rules live in `markdownlint/`, beside the
 * configuration reading and the report, because they are what this host needs and not what
 * the practice is. `prose/` knows nothing of markdownlint, and `markdown/` nothing of it
 * either.
 *
 * Kept as a file of its own rather than pointing `exports` at the layer, so that moving a
 * module between layers never moves the package's published path.
 */

export { default } from './markdownlint/rules.ts';
