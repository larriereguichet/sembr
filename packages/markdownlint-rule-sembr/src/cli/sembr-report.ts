#!/usr/bin/env node
/**
 * `sembr-report file…` prints how many times each rule would fire, per file.
 *
 * It is a report and not a gate: it exits 0 even when it finds something.
 * markdownlint already gates.
 * This count is for a rule you have turned off (see `../markdownlint/report.ts`).
 *
 * It exits 1 in three cases that are not findings: no argument,
 * `markdownlint` absent, and a path it cannot read.
 * The last is all or nothing: `lint()` rejects on the first unreadable path,
 * so nothing is printed for the readable ones.
 * A shell glob that matches a directory fails the whole run.
 */
import { ignoredBy } from '../markdownlint/config.ts';

const USAGE = 'sembr-report file… — how many times each rule would fire, per file';

const files = process.argv.slice(2);
if (files.length === 0 || files.some((a) => a === '-h' || a === '--help')) {
  console.error(USAGE);
  process.exit(files.length === 0 ? 1 : 0);
}

/**
 * `report.ts` is imported dynamically because it imports `markdownlint`,
 * an optional peer dependency.
 * A static import fails at link time, before any line of this file runs,
 * so no `catch` here could handle it.
 *
 * A consumer with only `markdownlint-cli2` cannot resolve the transitive copy
 * under pnpm's strict layout.
 * The `catch` replaces Node's `ERR_MODULE_NOT_FOUND` with the name of the package to install.
 */
const { report } = await import('../markdownlint/report.ts').catch((error) => {
  const missing = error?.code === 'ERR_MODULE_NOT_FOUND';
  console.error(
    missing
      ? 'sembr-report needs markdownlint, which is an optional peer dependency here.\n\n  npm install --save-dev markdownlint\n'
      : (error?.message ?? String(error)),
  );
  process.exit(1);
});

// What markdownlint does not lint is not counted. Each such file is named once on stderr.
const ignored = await ignoredBy(files);
for (const [file, by] of ignored) console.error(`${file}: ignored by ${by}`);

const found = await report(files.filter((file) => !ignored.has(file))).catch((error) => {
  console.error(error.message);
  process.exit(1);
});

const rules = (counts: Record<string, number>) =>
  Object.entries(counts)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([rule, n]) => `${rule} ${n}`)
    .join(', ');

for (const { file, total, counts } of found.files) {
  console.log(`${String(total).padStart(5)}  ${file}  (${rules(counts)})`);
}

console.log(
  found.total === 0
    ? `\nNothing to report in ${found.checked} file(s).`
    : `\n${found.total} in ${found.files.length} of ${found.checked} file(s) — ${rules(found.totals)}`,
);
