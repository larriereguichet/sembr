#!/usr/bin/env node
/**
 * Reflow the prose of every block comment in the files given, and write them back.
 *
 * The shape is `sembr-format`'s on purpose — a list of paths, a `--width`,
 * one line of report per file, and a refusal rather than a bad write —
 * because a repository that has one of these already has the habit:
 * `tubes-fleet`'s `format:sembr` is a bin over a file list, and this drops beside it.
 *
 * **A refusal is the point.**
 * `sembr-format` compares two renders and declines to write when they differ;
 * a comment has no render, so the check here is that the words are the same before and after.
 * If they are not, the file is left exactly as it was and the run fails.
 * Nothing in this package is worth a corrupted source file.
 *
 * **The width is a flag and not yet read from anywhere.**
 * The coherent source for a repository formatted by Biome is its `formatter.lineWidth`,
 * which means walking `biome.json`/`biome.jsonc` and its `extends` the way the Markdown side walks
 * markdownlint's own files — a second config reader,
 * and the Markdown one took two review rounds to get right.
 * Until then, state the width.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { DEFAULTS } from '@larriereguichet/sembr-core/geometry';
import { overLong, reflowComments, words } from '../docblock.ts';
import { commentRanges } from '../sources.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    width: { type: 'string' },
    check: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});

const usage = `sembr-comments-format [--width N] [--check] <file.ts> …

Reflow the prose of every block comment to semantic line breaks.

  --width N   the column a line aims at (default ${DEFAULTS.width})
  --check     report what would change and write nothing
  --help      this

A file is refused, and never written, if the reflow would change its words.`;

if (values.help || positionals.length === 0) {
  console.log(usage);
  process.exit(positionals.length === 0 && !values.help ? 2 : 0);
}

const width = values.width === undefined ? DEFAULTS.width : Number(values.width);
if (!Number.isInteger(width) || width <= 0) {
  console.error(`sembr-comments-format: --width must be a positive integer, not "${values.width}"`);
  process.exit(2);
}

let changed = 0;
let refused = 0;

for (const path of positionals) {
  let source: string;
  try {
    source = readFileSync(path, 'utf8');
  } catch (error) {
    console.error(`sembr-comments-format: cannot read ${path}: ${(error as Error).message}`);
    refused++;
    continue;
  }
  const ranges = commentRanges(source, path);
  const reflowed = reflowComments(source, ranges, { width, spacing: false });
  const residue = (text: string) => overLong(text, commentRanges(text, path), width);
  if (reflowed === source) {
    console.log(`${path}: ${ranges.length} comments, unchanged, ${residue(source)} over ${width}`);
    continue;
  }
  // The render check's stand-in, and the reason a wrong lexer cannot quietly rewrite code:
  // a mangled regex keeps its words, but it would not keep them *in a comment* — so the
  // comparison is over the whole file and not over the ranges.
  //
  // **No test reaches this branch, and that is in its nature.** Removing the comparison
  // leaves all 39 tests green, because the only input that trips it is one the reflow or
  // the lexer gets wrong, and an example of that is a bug to fix rather than a fixture to
  // keep. What *is* tested is the detector: `docblock.test.ts` drops one word from a run
  // and five assertions fail. So this line is wiring over a tested part, and the wiring is
  // what nothing holds.
  if (words(reflowed).join('\u0000') !== words(source).join('\u0000')) {
    console.error(`sembr-comments-format: ${path} refused — the reflow would change its words`);
    refused++;
    continue;
  }
  changed++;
  const lines = (text: string) => text.split(/\r\n|\r|\n/).length;
  // The residue is printed on every run, not only when it is non-zero: a number that
  // appears solely on failure is one a reader stops expecting, and `sembr-format` prints
  // its own the same way.
  console.log(
    `${path}: ${ranges.length} comments, ${lines(source)} → ${lines(reflowed)} lines, ` +
      `${residue(source)} → ${residue(reflowed)} over ${width}`,
  );
  if (!values.check) writeFileSync(path, reflowed);
}

if (refused > 0) {
  console.error(`sembr-comments-format: ${refused} file(s) refused, ${changed} rewritten`);
  process.exit(1);
}
if (values.check && changed > 0) process.exit(1);
