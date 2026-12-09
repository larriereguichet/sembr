/**
 * Temporary directories for the tests.
 *
 * This file lives under `src/fixtures/` because `package.json`'s `files`
 * excludes that directory whole.
 * The `*.test.ts` exclusion would not cover a helper named anything else under `src`:
 * moving it to `src/test-helpers/` would publish it.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/**
 * Every directory handed out, for `cleanupSandboxes` to remove.
 * A run creates some thirty, because `sandbox` never reuses one.
 */
const handed = new Set<string>();

/**
 * Removes every directory `sandbox` handed out.
 *
 * Each test file calls it explicitly.
 * It is not registered here with `afterAll`.
 * A module-scope `afterAll` hooks whichever suite is collecting at import time.
 * That is safe only while vitest isolates each test file, which is its default,
 * and this repository has no `vitest.config.ts` to hold that default.
 * With a shared module graph, the hook registers once, for the first importing file.
 * Its `afterAll` then deletes directories the other files are still using.
 */
export function cleanupSandboxes() {
  for (const dir of handed) rmSync(dir, { recursive: true, force: true });
  handed.clear();
}

/**
 * Creates a fresh temporary directory holding `files`, keyed by the path each is written to.
 * Intermediate directories are created, so `'docs/adr/x.md'` works.
 *
 * The directory must be fresh per call.
 * `import()` caches a module by its resolved path,
 * so two cases sharing a directory would serve the first one's configuration to the second.
 * Every precedence test would then pass whatever the loader did.
 */
export function sandbox(files: Record<string, string> = {}, prefix = 'sembr-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  handed.add(dir);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

/** The marker `searchRoot` looks for, which makes a sandbox a repository root. */
export const GIT = { '.git/HEAD': 'ref: refs/heads/main\n' };
