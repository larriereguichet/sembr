import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { cleanupSandboxes, sandbox } from '../fixtures/sandbox.ts';

const CLI = new URL('./sembr-format.ts', import.meta.url).pathname;

/**
 * The bin, run as a bin.
 * Every case here is about argv and exit status,
 * which is the half of this package no unit test can reach: `format` is pure,
 * and a command that exits 0 over nothing is a defect only the process can show.
 */
const run = (args: string[], cwd: string) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });

/** Two sentences on one filled line: a reflow has something to do, and the render holds. */
const DOC = 'Une première phrase qui remplit la ligne. Une seconde phrase, elle aussi.\n';

const tree = (files: Record<string, string> = {}) => sandbox(files, 'sembr-cli-');
const withDoc = () => tree({ 'a.md': DOC });

describe('sembr-format — the command', () => {
  it('answers --help rather than reading it as a filename', () => {
    const { status, stdout } = run(['--help'], tree());
    expect(status).toBe(0);
    expect(stdout).toContain('sembr-format [options] <file…>');
    expect(stdout).toContain('--min-line');
  });

  /**
   * The defect this replaces: `for (const f of [])` exits 0 over nothing,
   * so a hook whose `xargs` passed no argument, or a glob that matched nothing,
   * reads as "every file is clean".
   * An empty run is a refusal here, with the usage.
   */
  it('refuses to exit 0 when it was given no file', () => {
    const { status, stdout, stderr } = run([], tree());
    expect(status).toBe(2);
    expect(stderr).toContain('no file given');
    expect(stdout).toBe('');
  });

  it.each([
    ['--ceiling', 'beaucoup'],
    ['--width', '0'],
    ['--min-line', '12 colonnes'],
  ])('refuses %s %s rather than wrapping to NaN', (flag, value) => {
    const dir = withDoc();
    const { status, stderr } = run([flag, value, 'a.md'], dir);
    expect(status).toBe(2);
    expect(stderr).toContain('positive whole number');
    // The refusal comes before the first write: the file is untouched.
    expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(DOC);
  });

  it('refuses an option it does not know', () => {
    const { status, stderr } = run(['--ceiling=120', '--fix', 'a.md'], tree());
    expect(status).toBe(2);
    expect(stderr).toContain('--fix');
  });

  it('reflows the file in place and reports against the ceiling', () => {
    const dir = withDoc();
    const { status, stdout } = run(['--ceiling', '120', 'a.md'], dir);
    expect(status).toBe(0);
    expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(
      'Une première phrase qui remplit la ligne.\nUne seconde phrase, elle aussi.\n',
    );
    expect(stdout).toContain('a.md: 2 → 3 lines, 0 over 120');
  });

  it('counts an unreadable file as skipped, and keeps going', () => {
    const dir = tree({ 'b.md': DOC });
    const { status, stdout, stderr } = run(['absent.md', 'b.md'], dir);
    expect(status).toBe(1);
    expect(stderr).toContain('absent.md');
    expect(stdout).toContain('b.md:'); // the second file was still processed
  });

  /**
   * The two numbers are validated apart, so a pair that disables the tool got through:
   * `latestCut` ends its scan as soon as the head falls below `minLine`,
   * so a `minLine` at or above the width means the boundary hunt never runs one iteration and every
   * break is the column's — from a formatter whose whole purpose is the opposite.
   */
  it('refuses a minimum line that leaves no room under the width', () => {
    const dir = withDoc();
    const { status, stderr } = run(['--width', '60', '--min-line', '80', 'a.md'], dir);
    expect(status).toBe(2);
    expect(stderr).toContain('leaves no room under a width of 60');
    expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(DOC);
  });

  it('warns, without refusing, when the room is merely narrow', () => {
    const { status, stderr, stdout } = run(['--width', '100', '--min-line', '60', 'a.md'], withDoc());
    expect(status).toBe(0);
    expect(stderr).toContain('40 columns to hunt for a boundary in');
    expect(stdout).toContain('a.md:');
  });

  /**
   * The warning qualifies a geometry, not a file,
   * and the geometry is already cached by directory —
   * so emitting it per file printed it four times over four files and would print it forty-two over
   * the `xargs -0 sembr-format` batch the tool is built for,
   * drowning the per-file report it exists to qualify.
   */
  it('warns once for a directory, not once per file', () => {
    const dir = tree({ 'a.md': DOC, 'b.md': DOC, 'c.md': DOC, 'd.md': DOC });
    const { stderr, stdout } = run(['--width', '100', '--min-line', '60', 'a.md', 'b.md', 'c.md', 'd.md'], dir);
    expect(stderr.match(/columns to hunt for a boundary in/g)).toHaveLength(1);
    expect(stdout.match(/\.md: /g)).toHaveLength(4);
  });

  /**
   * A long line inside a fenced block is not a reflow's business —
   * `format` copies code through —
   * and MD013's own `code_blocks: false` is what a repository setting a prose column writes.
   * The `~~~` inside the ``` block is the case a style-agnostic toggle got wrong:
   * it closed the fence early, and every over-long line after it went uncounted.
   */
  it('counts an over-long prose line but not one inside a mixed fence', () => {
    const long = `${'x'.repeat(130)}\n`;
    const dir = tree({
      'a.md': `# T\n\n\`\`\`sh\n${long}~~~\n\`\`\`\n\n${long}`,
    });
    const { stdout } = run(['--ceiling', '100', 'a.md'], dir);
    // One: the prose line. The identical line inside the block is excluded.
    expect(stdout).toContain('1 over 100');
  });

  /**
   * The doctrine comes from the same configuration as the column,
   * and for the same reason: `SEMBR003` reads it there,
   * so stating it here as well would let the formatter and the rule drift
   * into obeying different ones.
   */
  describe('the break doctrine', () => {
    /** The passage this whole thread started from, already split across two lines. */
    const SPLIT = "Rules in force in this repo.\nLiving document — edit it directly, don't create an ADR per rule.\n";
    const JOINED = SPLIT.replace('repo.\nLiving', 'repo. Living');

    const withStyle = (style: string) =>
      tree({
        'a.md': SPLIT,
        '.markdownlint-cli2.jsonc': `{ "config": { "MD013": { "line_length": 120 }, "SEMBR003": { "style": "${style}" } } }\n`,
      });

    it('joins two whole sentences that fit, when the configuration says so', () => {
      const dir = withStyle('semantic-breaks-only');
      expect(run(['a.md'], dir).status).toBe(0);
      expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(JOINED);
    });

    it('leaves them split under the conformant doctrine', () => {
      const dir = withStyle('one-sentence-per-line');
      run(['a.md'], dir);
      expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(SPLIT);
    });

    it('lets the flag override the configuration', () => {
      const dir = withStyle('semantic-breaks-only');
      run(['--style', 'one-sentence-per-line', 'a.md'], dir);
      expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(SPLIT);
    });

    it('refuses a doctrine it does not know, before writing anything', () => {
      const dir = withStyle('one-sentence-per-line');
      const { status, stderr } = run(['--style', 'sentences', 'a.md'], dir);
      expect(status).toBe(2);
      expect(stderr).toContain('is not one of');
      expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(SPLIT);
    });

    /**
     * A typo in the *configuration* was the dangerous one:
     * the flag was validated and this was not, so `semantic-break-only` — one letter off —
     * fell through to the default and the formatter rewrote the tree under the doctrine nobody
     * asked for, exit 0 and nothing on stderr.
     * `SEMBR003` reports it on the same file,
     * so the only warning reached the user *after* the write, from the other tool.
     */
    it('refuses a doctrine the configuration gets wrong, and writes nothing', () => {
      const dir = withStyle('semantic-break-only');
      const { status, stderr } = run(['a.md'], dir);
      expect(status).toBe(1);
      expect(stderr).toContain('semantic-break-only');
      expect(stderr).toContain('.markdownlint-cli2.jsonc');
      expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(SPLIT);
    });

    /**
     * And it names the file even when that file states no column,
     * which is the shape the provenance was derived from:
     * a configuration may state a doctrine and no column, or the reverse.
     * Taken from the ceiling,
     * the message dropped the file in exactly the case where the reader has
     * no other way to find it.
     */
    it('names the file when the configuration states a doctrine and no column', () => {
      const dir = tree({
        'a.md': SPLIT,
        '.markdownlint.json': '{ "SEMBR003": { "style": "semantic-break-only" } }\n',
      });
      const { status, stderr } = run(['a.md'], dir);
      expect(status).toBe(1);
      expect(stderr).toContain('.markdownlint.json');
    });

    /**
     * `SEMBR002: false` was honoured and this was not,
     * so a repository that had turned the doctrine off still had its tree rewritten under it,
     * by the tool that writes, exit 0. There is nothing to fall back to:
     * a default doctrine is one of the two this rule names, and the configuration named neither.
     */
    it('refuses the file when the configuration turns the doctrine off', () => {
      const dir = tree({ 'a.md': SPLIT, '.markdownlint.json': '{ "SEMBR003": false }\n' });
      const { status, stderr } = run(['a.md'], dir);
      expect(status).toBe(1);
      expect(stderr).toContain('.markdownlint.json');
      expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(SPLIT);
    });
  });

  /**
   * **One process over two directories, and each case is the other's control.**
   * Apart they were two spawns of 111 ms, and the disabled one passes vacuously on its own:
   * it asserts the output equals the input, which also holds if the bin never spaces anything.
   * Together they also cover what neither could —
   * that `geometryFor` caches by directory rather than by run,
   * so one invocation can honour two configurations.
   */
  it('spaces where the configuration is silent and not where it says no', () => {
    const SPACED = 'Deux règles : une ; et une autre, pour que la ligne soit assez longue.\n';
    const dir = tree({
      'a.md': SPACED,
      'off/b.md': SPACED,
      'off/.markdownlint.json': '{ "SEMBR002": false }\n',
    });

    expect(run(['a.md', 'off/b.md'], dir).status).toBe(0);
    expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(
      'Deux règles\u00a0: une\u202f; et une autre, pour que la ligne soit assez longue.\n',
    );
    expect(readFileSync(join(dir, 'off/b.md'), 'utf8')).toBe(SPACED);
  });

  /**
   * A configuration markdownlint itself refuses to run with was warned about and then ignored,
   * so the tree was rewritten at the default column — 100 where the file asked for 60 — exit 0.
   * The warning goes to a stderr no batch reads; the file is what stays.
   */
  it('refuses the file when the configuration cannot be parsed', () => {
    const dir = tree({ 'a.md': DOC, '.markdownlint.json': '{ "MD013": {"line_length": 60},,,\n' });
    const { status, stderr } = run(['a.md'], dir);
    expect(status).toBe(1);
    expect(stderr).toContain('.markdownlint.json');
    expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(DOC);
  });

  /**
   * And the flags are the way past it.
   * The column and the doctrine are the only two things a configuration states that have no safe
   * default, so a caller who typed both has left nothing for the file to settle —
   * refusing then would be a refusal with no subject.
   */
  it('lets the flags replace a configuration it cannot parse', () => {
    const dir = tree({ 'a.md': DOC, '.markdownlint.json': '{ "MD013": {"line_length": 60},,,\n' });
    const { status } = run(['--ceiling', '40', '--style', 'one-sentence-per-line', 'a.md'], dir);
    expect(status).toBe(0);
    expect(readFileSync(join(dir, 'a.md'), 'utf8')).not.toBe(DOC);
  });

  /**
   * The abbreviations travel the same road as the doctrine,
   * and this is the only test that proves the whole road: configuration file,
   * reader, geometry, `sentencesOf`.
   * The unit tests either side of it would both pass with the bin wired to nothing.
   */
  describe('the abbreviations', () => {
    const ABBREVIATED = 'Voir fig. 3 pour le détail de la question qui nous occupe ici.\n';
    const declaring = (list: string) =>
      tree({
        'a.md': ABBREVIATED,
        '.markdownlint.json': `{ "SEMBR003": { "abbreviations": ${list} } }\n`,
      });

    it('breaks after an undeclared abbreviation', () => {
      const dir = tree({ 'a.md': ABBREVIATED });
      expect(run(['a.md'], dir).status).toBe(0);
      expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(
        'Voir fig.\n3 pour le détail de la question qui nous occupe ici.\n',
      );
    });

    it('leaves the sentence whole when the configuration declares it', () => {
      const dir = declaring('["fig."]');
      expect(run(['a.md'], dir).status).toBe(0);
      expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(ABBREVIATED);
    });
  });

  describe('the ceiling', () => {
    const withConfig = (ceiling: number) =>
      tree({
        'a.md': DOC,
        '.markdownlint-cli2.jsonc': `{\n  // la colonne\n  "config": { "MD013": { "line_length": ${ceiling} } }\n}\n`,
      });

    /**
     * The point of reading the configuration at all: the column is stated once,
     * in the file `markdownlint` already reads,
     * so a repository cannot hold 120 in two places and let them drift.
     * In JSONC here, because that is the form this package's own repository uses —
     * and the form the first version of the reader could not read.
     */
    it('comes from the markdownlint configuration, and says which file chose it', () => {
      const dir = withConfig(72);
      const { status, stdout } = run(['a.md'], dir);
      expect(status).toBe(0);
      expect(stdout).toContain('ceiling 72, from ');
      expect(stdout).toContain('.markdownlint-cli2.jsonc');
      expect(stdout).toContain('0 over 72');
    });

    it('is the flag when one is given, with no word about the configuration', () => {
      const { stdout } = run(['--ceiling', '40', 'a.md'], withConfig(72));
      // Four lines, not three: the first sentence is 41 characters, so a ceiling of 40
      // has to break it where the configured 72 would not. That difference is what
      // proves the flag took precedence — and `0 over 40` that it broke it rather than
      // letting it through.
      expect(stdout).toContain('a.md: 2 → 4 lines, 0 over 40');
      expect(stdout).not.toContain('from ');
    });

    it('leaves the width free to sit below it', () => {
      const { stdout } = run(['--width', '50', 'a.md'], withConfig(120));
      // The report still counts against the ceiling, not the width — a line named here
      // is a line MD013 will name.
      expect(stdout).toContain('0 over 120');
    });
  });
});

afterAll(cleanupSandboxes);
