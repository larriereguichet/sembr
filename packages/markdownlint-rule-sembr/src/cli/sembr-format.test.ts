import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { cleanupSandboxes, sandbox } from '../fixtures/sandbox.ts';

const CLI = new URL('./sembr-format.ts', import.meta.url).pathname;

/**
 * Runs the bin as a process.
 * Every case here is about argv and exit status, which no unit test of the pure `format` can reach.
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
   * An empty run is a refusal, with the usage.
   * Exiting 0 over nothing would read as "every file is clean" to a hook whose `xargs` passed no
   * argument, or to a glob that matched nothing.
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
   * The two numbers are also validated as a pair.
   * `latestCut` ends its scan as soon as the head falls below `minLine`.
   * With `minLine` at or above the width the boundary hunt never runs,
   * and the column chooses every break.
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
   * The warning qualifies a geometry, not a file, and the geometry is cached by directory.
   * Printed per file, it would drown the per-file report over an `xargs -0 sembr-format` batch.
   */
  it('warns once for a directory, not once per file', () => {
    const dir = tree({ 'a.md': DOC, 'b.md': DOC, 'c.md': DOC, 'd.md': DOC });
    const { stderr, stdout } = run(['--width', '100', '--min-line', '60', 'a.md', 'b.md', 'c.md', 'd.md'], dir);
    expect(stderr.match(/columns to hunt for a boundary in/g)).toHaveLength(1);
    expect(stdout.match(/\.md: /g)).toHaveLength(4);
  });

  /**
   * A long line inside a fenced block is not counted.
   * `format` copies code through,
   * and a repository setting a prose column writes MD013's own `code_blocks: false`.
   * The `~~~` inside the backtick fence must not close it.
   * If it did, every over-long line after it would go uncounted.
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
   * because `SEMBR003` reads it there.
   * Stating it in a second file would let the formatter and the rule drift
   * into obeying different ones.
   */
  describe('the break doctrine', () => {
    /** Two sentences that fit on one line together, on one line or split across two. */
    const SPLIT = "Rules in force in this repo.\nLiving document — edit it directly, don't create an ADR per rule.\n";
    const JOINED = SPLIT.replace('repo.\nLiving', 'repo. Living');

    const withStyle = (style: string) =>
      tree({
        'a.md': JOINED,
        '.markdownlint-cli2.jsonc': `{ "config": { "MD013": { "line_length": 120 }, "SEMBR003": { "style": "${style}" } } }\n`,
      });

    /** Under `semantic-breaks-only` the formatter keeps the source's choice, either way. */
    it('keeps two sentences on one line or on two, as the source has them, when the configuration says so', () => {
      const dir = withStyle('semantic-breaks-only');
      expect(run(['a.md'], dir).status).toBe(0);
      expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(JOINED);

      const split = tree({
        'a.md': SPLIT,
        '.markdownlint-cli2.jsonc': readFileSync(join(dir, '.markdownlint-cli2.jsonc'), 'utf8'),
      });
      expect(run(['a.md'], split).status).toBe(0);
      expect(readFileSync(join(split, 'a.md'), 'utf8')).toBe(SPLIT);
    });

    /**
     * A run of 154 columns cannot stay on one line, so the limit decides what shares one.
     * The second sentence spans 53 columns: a limit of 40 gives it a line of its own.
     */
    it('reads the short sentence limit from SEMBR003, and lets the flag override it', () => {
      const [a, b, c] = [
        'This is the core of the guide.',
        'Each mark answers one question, and only one of them.',
        'If none of the marks applies, use plain text and move on to the next.',
      ];
      const config = (shortSentence: string) =>
        `{ "config": { "MD013": { "line_length": 120 }, "SEMBR003": { "style": "semantic-breaks-only"${shortSentence} } } }\n`;
      const configured = tree({
        'a.md': `${a} ${b} ${c}\n`,
        '.markdownlint-cli2.jsonc': config(', "short_sentence": 40'),
      });
      expect(run(['a.md'], configured).status).toBe(0);
      expect(readFileSync(join(configured, 'a.md'), 'utf8')).toBe(`${a}\n${b}\n${c}\n`);

      const flagged = tree({ 'a.md': `${a} ${b} ${c}\n`, '.markdownlint-cli2.jsonc': config('') });
      expect(run(['--short-sentence', '40', 'a.md'], flagged).status).toBe(0);
      expect(readFileSync(join(flagged, 'a.md'), 'utf8')).toBe(`${a}\n${b}\n${c}\n`);
    });

    it('splits them under the conformant doctrine', () => {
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
      expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(JOINED);
    });

    /**
     * A typo in the configuration is refused as a typo in the flag is.
     * Read as the default, `semantic-break-only` (one letter off)
     * would rewrite the tree under a doctrine nobody asked for, at exit 0 with nothing on stderr.
     * `SEMBR003` reports the typo too, but from the other tool and only after the write.
     */
    it('refuses a doctrine the configuration gets wrong, and writes nothing', () => {
      const dir = withStyle('semantic-break-only');
      const { status, stderr } = run(['a.md'], dir);
      expect(status).toBe(1);
      expect(stderr).toContain('semantic-break-only');
      expect(stderr).toContain('.markdownlint-cli2.jsonc');
      expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(JOINED);
    });

    /**
     * The message names the file even when that file states no column.
     * A configuration may state a doctrine and no column, or the reverse,
     * so the provenance is not derived from the ceiling.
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
     * `SEMBR003: false` is honoured as `SEMBR002: false` is.
     * There is nothing to fall back to: a default doctrine is one of the two this rule names,
     * and the configuration named neither.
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
   * One process over two directories, and each case is the other's control.
   * Alone, the disabled case passes vacuously: it asserts the output equals the input,
   * which also holds if the bin never spaces anything.
   * Together they also show that `geometryFor` caches by directory and not by run,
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
   * markdownlint itself refuses to run with such a configuration.
   * A warning alone goes to a stderr no batch reads,
   * and the tree would be rewritten at the default column: 100 where the file asked for 60.
   */
  it('refuses the file when the configuration cannot be parsed', () => {
    const dir = tree({ 'a.md': DOC, '.markdownlint.json': '{ "MD013": {"line_length": 60},,,\n' });
    const { status, stderr } = run(['a.md'], dir);
    expect(status).toBe(1);
    expect(stderr).toContain('.markdownlint.json');
    expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(DOC);
  });

  /**
   * The flags are the way past an unreadable configuration.
   * The column and the doctrine are the only two things a configuration states
   * that have no safe default.
   * A caller who typed both has left nothing for the file to settle.
   */
  it('lets the flags replace a configuration it cannot parse', () => {
    const dir = tree({ 'a.md': DOC, '.markdownlint.json': '{ "MD013": {"line_length": 60},,,\n' });
    const { status } = run(['--ceiling', '40', '--style', 'one-sentence-per-line', 'a.md'], dir);
    expect(status).toBe(0);
    expect(readFileSync(join(dir, 'a.md'), 'utf8')).not.toBe(DOC);
  });

  /**
   * The abbreviations travel the same road as the doctrine: configuration file,
   * reader, geometry, `sentencesOf`.
   * This is the only test that covers the whole road.
   * The unit tests on either side of it would both pass with the bin wired to nothing.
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
     * The column is stated once, in the file `markdownlint` already reads,
     * so a repository cannot hold 120 in two places and let them drift.
     * JSONC here, because this package's own repository uses that form.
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
      // Four lines, not three: the first sentence is 41 characters,
      // so a ceiling of 40 has to break it where the configured 72 would not.
      // That difference proves the flag took precedence.
      // `0 over 40` proves the line was broken and not let through.
      expect(stdout).toContain('a.md: 2 → 4 lines, 0 over 40');
      expect(stdout).not.toContain('from ');
    });

    it('leaves the width free to sit below it', () => {
      const { stdout } = run(['--width', '50', 'a.md'], withConfig(120));
      // The report still counts against the ceiling, not the width:
      // a line named here is a line MD013 will name.
      expect(stdout).toContain('0 over 120');
    });
  });
});

/**
 * A file the markdownlint-cli2 configuration ignores is not markdownlint's, so it is not rewritten.
 * Passed explicitly, as a hook passes staged files, it is skipped with a note and fails nothing.
 */
describe('sembr-format — the files markdownlint ignores', () => {
  it('skips them with a note, and exits 0', () => {
    const dir = tree({
      'a.md': DOC,
      'CHANGELOG.md': DOC,
      '.markdownlint-cli2.jsonc': '{ "ignores": ["**/CHANGELOG.md"] }\n',
    });
    const { status, stderr } = run(['a.md', 'CHANGELOG.md'], dir);
    expect(status).toBe(0);
    expect(stderr).toContain('CHANGELOG.md: ignored by');
    expect(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8')).toBe(DOC);
    expect(readFileSync(join(dir, 'a.md'), 'utf8')).not.toBe(DOC);
  });
});

afterAll(cleanupSandboxes);
