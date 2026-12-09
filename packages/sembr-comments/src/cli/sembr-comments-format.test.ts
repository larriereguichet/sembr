/**
 * The bin, spawned — because what a consumer runs is the process, not the module.
 *
 * `docblock.test.ts` holds the invariants and `sources.test.ts` holds the lexing; what is
 * left to this file is the part only a process has: that it writes, that `--check` does
 * not, that running twice changes nothing, and that a bad width is refused before a single
 * file is touched.
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const BIN = new URL('./sembr-comments-format.ts', import.meta.url).pathname;
const dirs: string[] = [];

/** A directory holding one source file, and the path to it. */
const withSource = (text: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'sembr-comments-'));
  dirs.push(dir);
  const path = join(dir, 'input.ts');
  writeFileSync(path, text);
  return path;
};

const run = (...args: string[]) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const LONG = [
  '/**',
  ' * Une première phrase. Une deuxième phrase, qui porte une proposition, se trouve ici aussi.',
  ' */',
  'export const a = 1;',
].join('\n');

describe('sembr-comments-format', () => {
  it('rewrites the file and reports what it did', () => {
    const path = withSource(LONG);
    const { status, stdout } = run('--width', '60', path);
    expect(status).toBe(0);
    expect(stdout).toContain('1 comments');
    const after = readFileSync(path, 'utf8');
    expect(after).not.toBe(LONG);
    expect(after).toContain('Une première phrase.\n');
    // The code around it is untouched, which is the invariant the module asserts and the
    // process must not break on its way to disk.
    expect(after.endsWith('export const a = 1;\n') || after.endsWith('export const a = 1;')).toBe(true);
  });

  it('is idempotent: a second run reports no change and exits 0', () => {
    const path = withSource(LONG);
    run('--width', '60', path);
    const once = readFileSync(path, 'utf8');
    const { status, stdout } = run('--width', '60', path);
    expect(status).toBe(0);
    expect(stdout).toContain('unchanged');
    expect(readFileSync(path, 'utf8')).toBe(once);
  });

  it('writes nothing under --check, and says the file would change', () => {
    const path = withSource(LONG);
    const { status, stdout } = run('--width', '60', '--check', path);
    expect(status).toBe(1);
    expect(stdout).toContain('→');
    expect(readFileSync(path, 'utf8')).toBe(LONG);
  });

  it('refuses a width that is not a positive integer, touching nothing', () => {
    const path = withSource(LONG);
    const { status, stderr } = run('--width', 'large', path);
    expect(status).toBe(2);
    expect(stderr).toContain('--width');
    expect(readFileSync(path, 'utf8')).toBe(LONG);
  });

  it('answers --help rather than reading a file, and exits 2 over no argument', () => {
    expect(run('--help').status).toBe(0);
    expect(run('--help').stdout).toContain('--width');
    expect(run().status).toBe(2);
  });

  it('reports a file it cannot read and exits non-zero', () => {
    const { status, stderr } = run(join(tmpdir(), 'sembr-comments-absent', 'nope.ts'));
    expect(status).toBe(1);
    expect(stderr).toContain('cannot read');
  });

  it('leaves a regex that looks like a comment alone', () => {
    // The lexing is `sources.test.ts`'s subject; this is the same claim at process level,
    // where a mistake would have written to disk.
    const source = ['const r = /a\\/\\/b/;', LONG].join('\n');
    const path = withSource(source);
    expect(run('--width', '60', path).status).toBe(0);
    expect(readFileSync(path, 'utf8')).toContain('const r = /a\\/\\/b/;');
  });
});
