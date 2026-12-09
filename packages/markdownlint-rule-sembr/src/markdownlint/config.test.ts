import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { cleanupSandboxes, GIT, sandbox } from '../fixtures/sandbox.ts';
import {
  abbreviationsOf,
  ceilingOf,
  configuredGeometry,
  ignoredBy,
  shortSentenceOf,
  spacingOf,
  styleOf,
} from './config.ts';

const CLI2 = (ceiling: number) => `export default { config: { MD013: { line_length: ${ceiling} } } }\n`;
const PLAIN = (ceiling: number) => `{ "MD013": { "line_length": ${ceiling} } }\n`;

describe('ceilingOf — the column a rule configuration states', () => {
  it('reads an explicit MD013 length', () => {
    expect(ceilingOf({ MD013: { line_length: 120 } })).toBe(120);
  });

  /**
   * Silence is not a statement.
   * markdownlint's own MD013 default is 80.
   * Inferring it from a file that never mentions the rule would reflow a tree to 80
   * columns nobody asked for.
   */
  it.each([
    ['says nothing about MD013', {}],
    ['turns MD013 on without a length', { MD013: true }],
    ['turns MD013 off', { MD013: false }],
    ['gives a length as a string', { MD013: { line_length: '120' } }],
    ['gives a nonsense length', { MD013: { line_length: 0 } }],
  ])('states no column when it %s', (_, config) => {
    expect(ceilingOf(config)).toBeUndefined();
  });

  /**
   * The last spelling wins even when it states nothing.
   * For `{ MD013: { line_length: 90 }, md013: true }` markdownlint enforces its built-in 80.
   * For `{ 'line-length': { line_length: 90 }, MD013: false }` markdownlint has the rule off.
   * Reading 90 in either case would be wrong.
   */
  it.each([
    ['replaces a length with a bare true', { MD013: { line_length: 90 }, md013: true }],
    ['turns the rule off afterwards', { 'line-length': { line_length: 90 }, MD013: false }],
    ['replaces a length with a nonsense one', { MD013: { line_length: 90 }, md013: { line_length: 0 } }],
  ])('states no column when a later spelling %s', (_, config) => {
    expect(ceilingOf(config)).toBeUndefined();
  });
});

describe('configuredGeometry — what the repository states', () => {
  /**
   * JSONC is the form this package's own repository uses.
   * The reading is delegated to markdownlint's own `readConfig` and to markdownlint-cli2's parsers,
   * so every form they read is read here.
   */
  it('reads the JSONC form, comments and all', async () => {
    const dir = sandbox({
      ...GIT,
      '.markdownlint-cli2.jsonc': '{\n  // la colonne\n  "config": { "MD013": { "line_length": 100 } }\n}\n',
    });
    expect((await configuredGeometry(dir))?.ceiling).toBe(100);
  });

  it('reads the YAML form', async () => {
    const dir = sandbox({ ...GIT, '.markdownlint.yaml': 'MD013:\n  line_length: 110\n' });
    expect((await configuredGeometry(dir))?.ceiling).toBe(110);
  });

  it('reads a markdownlint-cli2 module, whose config sits under `config`', async () => {
    const dir = sandbox({ ...GIT, '.markdownlint-cli2.mjs': CLI2(120) });
    expect(await configuredGeometry(dir)).toEqual({
      ceiling: 120,
      from: join(dir, '.markdownlint-cli2.mjs'),
    });
  });

  it('reads a plain markdownlint JSON, which *is* the config', async () => {
    const dir = sandbox({ ...GIT, '.markdownlint.json': PLAIN(90) });
    expect((await configuredGeometry(dir))?.ceiling).toBe(90);
  });

  it('does not read a cli2 file as if it were a plain one', async () => {
    // A plain file is the configuration itself, so a `config` key inside it states no column.
    const dir = sandbox({
      ...GIT,
      '.markdownlint.json': '{ "config": { "MD013": { "line_length": 90 } } }\n',
    });
    expect((await configuredGeometry(dir))?.ceiling).toBeUndefined();
  });

  /** `readConfig` resolves `extends` itself. */
  it('follows an extends chain to the column the base states', async () => {
    const dir = sandbox({
      ...GIT,
      'base.json': PLAIN(64),
      '.markdownlint.json': '{ "extends": "./base.json" }\n',
    });
    expect((await configuredGeometry(dir))?.ceiling).toBe(64);
  });

  /**
   * The two shapes `readConfig` cannot reach.
   * A JS module arrives by `import()`.
   * A cli2 file holds its `extends` inside `config`, so it is never top-level.
   */
  it.each([
    ['.markdownlint.mjs', "export default { extends: './base.json' }\n"],
    ['.markdownlint-cli2.jsonc', '{ "config": { "extends": "./base.json" } }\n'],
  ])('follows an extends chain out of %s', async (name, content) => {
    const dir = sandbox({ ...GIT, 'base.json': PLAIN(64), [name]: content });
    expect((await configuredGeometry(dir))?.ceiling).toBe(64);
  });

  /** The extending file wins over what it extends, as markdownlint merges them. */
  it('lets the extending file override the column it inherits', async () => {
    const dir = sandbox({
      ...GIT,
      'base.json': PLAIN(64),
      '.markdownlint.json': '{ "extends": "./base.json", "MD013": { "line_length": 90 } }\n',
    });
    expect((await configuredGeometry(dir))?.ceiling).toBe(90);
  });

  /**
   * markdownlint-cli2 finds `.markdownlint-cli2.*` first,
   * but settles the rules with `markdownlintConfig || markdownlintOptions?.config`.
   * So the plain file's rules win.
   * Reading the cli2 file here would have the formatter write lines MD013 then rejects.
   */
  it('prefers the plain file over the cli2 one, as markdownlint-cli2 itself does', async () => {
    const dir = sandbox({
      ...GIT,
      '.markdownlint-cli2.mjs': CLI2(120),
      '.markdownlint.json': PLAIN(72),
    });
    expect((await configuredGeometry(dir))?.ceiling).toBe(72);
  });

  /**
   * `||` is not a merge, so a family that loads settles its directory.
   * With a plain file silent about MD013 beside a cli2 file stating 200,
   * markdownlint-cli2 applies its own built-in 80.
   * It does not fall back to the cli2 file's `config`.
   */
  it('stops at a plain file that states no column, rather than reading the cli2 one', async () => {
    const dir = sandbox({
      ...GIT,
      '.markdownlint.json': '{ "MD041": false }\n',
      '.markdownlint-cli2.jsonc': '{ "config": { "MD013": { "line_length": 200 } } }\n',
    });
    expect((await configuredGeometry(dir))?.ceiling).toBeUndefined();
  });

  /** The first file within a family settles it too: cli2 takes the first match. */
  it('stops at the first file of a family, not the first that states a column', async () => {
    const dir = sandbox({
      ...GIT,
      '.markdownlint.jsonc': '{ "MD041": false }\n',
      '.markdownlint.json': PLAIN(100),
    });
    expect((await configuredGeometry(dir))?.ceiling).toBeUndefined();
  });

  /** markdownlint matches a rule by identifier or alias, ignoring case; so does this. */
  it.each([['md013'], ['line-length'], ['LINE-LENGTH'], ['MD013']])('reads the column stated under %s', async (key) => {
    const dir = sandbox({ ...GIT, '.markdownlint.json': `{ "${key}": { "line_length": 70 } }\n` });
    expect((await configuredGeometry(dir))?.ceiling).toBe(70);
  });

  /**
   * A present file that will not load settles its family with no column.
   * There is no falling through to another file.
   * markdownlint-cli2 takes the first match in a family and refuses to run on a broken one,
   * so the next candidate would give a column markdownlint never reaches.
   */
  it.each([
    ['cannot be parsed', { '.markdownlint.json': '{ this is not json\n' }],
    ['extends a file that is not there', { '.markdownlint.json': '{ "extends": "./gone.json" }\n' }],
  ])('states no column when the configuration %s', async (_, broken) => {
    const dir = sandbox({
      ...GIT,
      ...broken,
      '.markdownlint.mjs': 'export default { MD013: { line_length: 64 } }\n',
    });
    expect((await configuredGeometry(dir))?.ceiling).toBeUndefined();
  });

  it('finds the repository root from a subdirectory', async () => {
    const dir = sandbox({ ...GIT, '.markdownlint.json': PLAIN(72), 'docs/adr/.keep': '' });
    expect((await configuredGeometry(join(dir, 'docs', 'adr')))?.ceiling).toBe(72);
  });

  /**
   * The walk stops at the repository root.
   * Unbounded, a `.markdownlint.json` in a home directory would decide the column of a checkout.
   * Here the configuration sits one level above the root, so it is out of reach.
   */
  it('does not climb past the repository root', async () => {
    const outer = sandbox({
      '.markdownlint.json': PLAIN(40),
      'repo/.git/HEAD': 'ref: refs/heads/main\n',
    });
    expect((await configuredGeometry(join(outer, 'repo')))?.ceiling).toBeUndefined();
  });

  /** No `.git` anywhere: nothing marks a root, so only the starting directory is read. */
  it('reads only the starting directory outside a repository', async () => {
    const dir = sandbox({ '.markdownlint.json': PLAIN(72), 'docs/.keep': '' });
    expect((await configuredGeometry(dir))?.ceiling).toBe(72);
    expect((await configuredGeometry(join(dir, 'docs')))?.ceiling).toBeUndefined();
  });

  /**
   * The doctrine is read out of the same settled configuration as the column,
   * by the same last-spelling-wins rule.
   */
  it.each([['SEMBR003'], ['sembr-break-style'], ['sembr-one-sentence-per-line']])(
    'reads the doctrine stated under %s',
    async (key) => {
      const dir = sandbox({
        ...GIT,
        '.markdownlint.json': `{ "${key}": { "style": "semantic-breaks-only" } }\n`,
      });
      expect((await configuredGeometry(dir))?.style).toBe('semantic-breaks-only');
    },
  );

  it('reads the column, the doctrine and the abbreviations independently', async () => {
    const all = sandbox({
      ...GIT,
      '.markdownlint-cli2.jsonc':
        '{ "config": { "MD013": { "line_length": 90 }, "SEMBR003": { "style": "semantic-breaks-only", "abbreviations": ["fig."] } } }\n',
    });
    expect(await configuredGeometry(all)).toMatchObject({
      ceiling: 90,
      style: 'semantic-breaks-only',
      abbreviations: ['fig.'],
    });

    // Each field stated without the others: none of the three implies another.
    const styleOnly = sandbox({
      ...GIT,
      '.markdownlint.json': '{ "SEMBR003": { "style": "semantic-breaks-only" } }\n',
    });
    expect(await configuredGeometry(styleOnly)).toMatchObject({
      ceiling: undefined,
      style: 'semantic-breaks-only',
      abbreviations: undefined,
    });
    const columnOnly = sandbox({ ...GIT, '.markdownlint.json': PLAIN(90) });
    expect(await configuredGeometry(columnOnly)).toMatchObject({
      ceiling: 90,
      style: undefined,
      abbreviations: undefined,
    });
  });

  /**
   * The abbreviations are read under the same keys as the doctrine, and for the same reason:
   * the rule and the formatter have to agree about where a sentence ends.
   * A list under one spelling of the rule, then a later spelling with none, leaves nothing stated.
   * That is `lastStated`'s rule.
   */
  it.each([['SEMBR003'], ['sembr-break-style'], ['sembr-one-sentence-per-line']])(
    'reads the abbreviations stated under %s',
    async (key) => {
      const dir = sandbox({
        ...GIT,
        '.markdownlint.json': `{ "${key}": { "abbreviations": ["fig.", "tab."] } }\n`,
      });
      expect((await configuredGeometry(dir))?.abbreviations).toEqual(['fig.', 'tab.']);
    },
  );

  /**
   * `stringList` rejects a value that is not a list, and a list holding anything but strings.
   * The element check matters most:
   * `[42]` throws `a.toLowerCase is not a function` out of `sentence-splitter` mid-lint.
   */
  it.each([['fig.'], [3], [['fig.', 3]], [[null]], [{}]])('states no abbreviations for %p', (value) => {
    expect(abbreviationsOf({ SEMBR003: { abbreviations: value } })).toBeUndefined();
  });

  it('reads the short sentence limit stated under SEMBR003, and only a column', async () => {
    const dir = sandbox({
      ...GIT,
      '.markdownlint.json': '{ "SEMBR003": { "style": "semantic-breaks-only", "short_sentence": 80 } }\n',
    });
    expect((await configuredGeometry(dir))?.shortSentence).toBe(80);
    expect(shortSentenceOf({ 'sembr-break-style': { short_sentence: 70 } })).toBe(70);
    expect(shortSentenceOf({ SEMBR003: { short_sentence: '80' } })).toBeUndefined();
    expect(shortSentenceOf({ SEMBR003: { style: 'semantic-breaks-only' } })).toBeUndefined();
  });

  it('reads an empty list as a stated empty list, which is what it is', () => {
    expect(abbreviationsOf({ SEMBR003: { abbreviations: [] } })).toEqual([]);
  });

  /**
   * Only an explicit disable counts, as only an explicit length counts for the column.
   * Whether a rule is on is markdownlint's own resolution of `default`, tags and aliases.
   * Reimplementing it here would be a second authority, free to diverge from the first.
   * A configuration that says nothing has not asked for ordinary spaces.
   */
  it.each([['SEMBR002'], ['sembr-non-breaking-space']])('reads the spacing turned off under %s', (key) => {
    expect(spacingOf({ [key]: false })).toBe(false);
  });

  it.each([[true], [{}], [undefined]])('says nothing about the spacing for %p', (value) => {
    expect(spacingOf({ SEMBR002: value })).toBeUndefined();
  });

  it('says nothing about the spacing when no key mentions the rule', () => {
    expect(spacingOf({ MD013: { line_length: 90 } })).toBeUndefined();
  });

  /**
   * A doctrine turned off is read as `false`, not as silence.
   * `sembr-format` has no doctrine to fall back to, so this answer lets it refuse the file.
   */
  it.each([['SEMBR003'], ['sembr-break-style']])('reads the doctrine turned off under %s', (key) => {
    expect(styleOf({ [key]: false })).toBe(false);
  });

  it.each([[true], [{}], [undefined]])('says nothing about the doctrine for %p', (value) => {
    expect(styleOf({ SEMBR003: value })).toBeUndefined();
  });

  /**
   * Only the authoritative reader's failure makes a configuration unreadable.
   * `markdownlint` is an optional peer.
   * Without it the reader falls back to `JSON.parse`, which reads `.json` and nothing else.
   * A `.jsonc` carrying a comment,
   * the shape this package's own README prescribes, then fails to parse.
   * That failure says nothing about the file.
   * Refusing on it would refuse every file for a consumer who installed this package alone.
   */
  it('does not call a configuration unreadable when only the optional peer could read it', async () => {
    vi.resetModules();
    vi.doMock('markdownlint/promise', () => {
      throw new Error('ERR_MODULE_NOT_FOUND');
    });
    const degraded = await import('./config.ts');
    const dir = sandbox({
      ...GIT,
      '.markdownlint-cli2.jsonc': '{\n  // a comment\n  "config": { "MD013": 60 }\n}\n',
    });
    expect((await degraded.configuredGeometry(dir))?.unreadable).toBeUndefined();
    vi.doUnmock('markdownlint/promise');
    vi.resetModules();
  });

  it('answers nothing when no configuration states a column', async () => {
    expect((await configuredGeometry(sandbox(GIT)))?.ceiling).toBeUndefined();
  });
});

/**
 * The files markdownlint-cli2 does not lint, which the formatter and the report must not touch.
 * The patterns are tubes-fleet's, matched as cli2 matches them: micromatch, dotfiles included,
 * relative to the directory of the `.markdownlint-cli2.*` file.
 */
describe('ignoredBy — what the markdownlint-cli2 configuration leaves out', () => {
  const IGNORES = [
    '**/node_modules',
    '**/CHANGELOG.md',
    '.changeset/*.md',
    '**/src/fixtures/**',
    '.trail/**',
    'AGENTS.md',
  ];
  const FILES = [
    'CHANGELOG.md',
    'apps/a/CHANGELOG.md',
    '.changeset/brave-fox.md',
    'apps/a/src/fixtures/x.md',
    '.trail/notes.md',
    'AGENTS.md',
    'node_modules/pkg/README.md',
    'docs/guide.md',
    'apps/a/AGENTS.md',
  ];

  it('reads the ignores of the cli2 file, relative to its directory', async () => {
    const dir = sandbox({
      ...GIT,
      '.markdownlint-cli2.jsonc': JSON.stringify({ ignores: IGNORES }),
      ...Object.fromEntries(FILES.map((file) => [file, '# T\n'])),
    });
    const ignored = await ignoredBy(FILES.map((file) => join(dir, file)));
    const names = [...ignored.keys()].map((file) => file.slice(dir.length + 1)).sort();
    expect(names).toEqual(FILES.slice(0, 7).sort());
    expect(ignored.get(join(dir, 'AGENTS.md'))).toContain('.markdownlint-cli2.jsonc');
  });

  it('ignores nothing without a cli2 file', async () => {
    const dir = sandbox({ ...GIT, '.markdownlint.json': '{}', 'CHANGELOG.md': '# T\n' });
    expect((await ignoredBy([join(dir, 'CHANGELOG.md')])).size).toBe(0);
  });

  /** `gitignore`, `true` or a file name, defers to git, which knows every `.gitignore` of the tree. */
  it.each([[true], ['.gitignore']])('asks git when gitignore is %p', async (gitignore) => {
    const dir = sandbox({
      '.gitignore': 'gen/\n',
      '.markdownlint-cli2.jsonc': JSON.stringify({ gitignore }),
      'gen/a.md': '# T\n',
      'docs/b.md': '# T\n',
    });
    spawnSync('git', ['init', '-q'], { cwd: dir });
    const ignored = await ignoredBy([join(dir, 'gen/a.md'), join(dir, 'docs/b.md')]);
    expect([...ignored.keys()]).toEqual([join(dir, 'gen/a.md')]);
  });

  it('does not ask git when gitignore is unset', async () => {
    const dir = sandbox({ '.gitignore': 'gen/\n', '.markdownlint-cli2.jsonc': '{}', 'gen/a.md': '# T\n' });
    spawnSync('git', ['init', '-q'], { cwd: dir });
    expect((await ignoredBy([join(dir, 'gen/a.md')])).size).toBe(0);
  });
});

afterAll(cleanupSandboxes);
