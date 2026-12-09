import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/**
 * Every directory handed out, for `cleanupSandboxes` to remove — some thirty per run otherwise,
 * and the fresh-per-call rule below rules out reusing one.
 */
const handed = new Set<string>();

/**
 * Remove them.
 * **Called explicitly by each test file, not registered here.**
 * An `afterAll` at module scope would hook whichever suite happened to be collecting at import
 * time, which works only because vitest isolates each test file by default —
 * and this repository has no `vitest.config.ts`, so nothing but that default holds it.
 * Share a module graph and the hook registers once, for the first importing file,
 * whose `afterAll` then deletes directories the others are still using.
 * A helper that mutates the caller's lifecycle is also invisible at the call site,
 * where `sandbox()` reads as a pure factory.
 */
export function cleanupSandboxes() {
  for (const dir of handed) rmSync(dir, { recursive: true, force: true });
  handed.clear();
}

/**
 * Lives under `src/fixtures/` because `package.json`'s `files` excludes that directory wholesale,
 * where `!src/**''/*.test.ts` would not cover a helper named anything else under `src`.
 * Moving it to `src/test-helpers/` would publish it.
 */

/**
 * A fresh temporary directory holding `files`, keyed by the path each is written to.
 * Intermediate directories are created, so `'docs/adr/x.md'` works.
 *
 * **Fresh per call, and that is load-bearing**: `import()` caches a module by its resolved path,
 * so two cases reusing one directory would serve the first one's configuration to the second,
 * and every precedence test would pass whatever the loader actually did.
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

/** What `searchRoot` looks for: the marker that makes a sandbox a repository root. */
export const GIT = { '.git/HEAD': 'ref: refs/heads/main\n' };
