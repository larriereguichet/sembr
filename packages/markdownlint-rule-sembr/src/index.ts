/**
 * The package's entry point.
 * It only re-exports the rules.
 *
 * A consumer writes `customRules: ["markdownlint-rule-sembr"]`, a bare specifier,
 * so the layout behind it is free to change.
 * The rules live in `markdownlint/`, beside the configuration reading and the report.
 * The practice itself is `@larriereguichet/sembr-core`, which knows no notation.
 * `markdown/` holds this notation's answers to it.
 *
 * `exports` points at this file and not at `markdownlint/rules.ts`,
 * so moving a module between layers never moves the package's published path.
 */

export { default } from './markdownlint/rules.ts';
