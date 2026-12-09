#!/usr/bin/env node
/**
 * Reflows the prose of every block comment in the files given, and writes them back.
 *
 * It takes the same arguments as `sembr-format`: a list of paths and a `--width`.
 * It prints one line of report per file.
 *
 * A file is refused, and left as it was, when the reflow would change its words.
 * `sembr-format` compares two renders for this; a comment has no render, so the words are compared.
 *
 * The width comes from the flag only.
 * Reading it from Biome's `formatter.lineWidth` would need a reader for `biome.json` and its
 * `extends`, which does not exist yet.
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
  // The comparison covers the whole file, not only the comments.
  // If the lexer mistook code for a comment, the changed code shows up here.
  // No test reaches this branch: only a bug in the reflow or the lexer can trip it.
  // `docblock.test.ts` tests `words` itself.
  if (words(reflowed).join('\u0000') !== words(source).join('\u0000')) {
    console.error(`sembr-comments-format: ${path} refused — the reflow would change its words`);
    refused++;
    continue;
  }
  changed++;
  const lines = (text: string) => text.split(/\r\n|\r|\n/).length;
  // Print the residue even when it is zero, as `sembr-format` does.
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
