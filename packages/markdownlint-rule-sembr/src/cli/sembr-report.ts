#!/usr/bin/env node
/**
 * `sembr-report file…` — how many times each rule would fire, per file.
 *
 * A report, not a gate: it exits 0 even when it finds something.
 * Gating is what markdownlint already does,
 * and the number this prints is the one you want precisely when you have turned a
 * rule off (see `report.ts`).
 *
 * It exits 1 on the three things that are not a finding: no argument,
 * `markdownlint` absent, and a path it cannot read.
 * That last one is **all or nothing** — `lint()` rejects on the first unreadable path,
 * so nothing is printed for the readable ones;
 * a shell glob that matched a directory takes the whole run with it.
 *
 * A thin bin around `report`, the way `sembr-format` is one around `format`.
 */
const USAGE = 'sembr-report file… — how many times each rule would fire, per file';

const files = process.argv.slice(2);
if (files.length === 0 || files.some((a) => a === '-h' || a === '--help')) {
  console.error(USAGE);
  process.exit(files.length === 0 ? 1 : 0);
}

/**
 * `report.ts` imported here, not at the top: it imports `markdownlint`,
 * an **optional** peer dependency, and a static import fails at link time —
 * before any line of this file runs, so no `catch` of ours could see it.
 * A consumer with only `markdownlint-cli2`, under pnpm's strict layout,
 * cannot resolve the transitive copy;
 * without this they got Node's `ERR_MODULE_NOT_FOUND` and no hint of what to install.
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

const found = await report(files).catch((error) => {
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
