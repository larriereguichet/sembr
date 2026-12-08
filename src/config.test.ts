import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
// @ts-expect-error — plain ESM JavaScript, shipped as-is.
import { abbreviationsOf, ceilingOf, configuredGeometry, spacingOf, styleOf } from './config.mjs'
import { GIT, cleanupSandboxes, sandbox } from './fixtures/sandbox.ts'

const CLI2 = (ceiling: number) =>
  `export default { config: { MD013: { line_length: ${ceiling} } } }\n`
const PLAIN = (ceiling: number) => `{ "MD013": { "line_length": ${ceiling} } }\n`

describe('ceilingOf — the column a rule configuration states', () => {
  it('reads an explicit MD013 length', () => {
    expect(ceilingOf({ MD013: { line_length: 120 } })).toBe(120)
  })

  /**
   * Silence is not a statement, and this is the whole safety of reading a config:
   * markdownlint's own MD013 default is 80, so inferring it from a file that never
   * mentions the rule would reflow a tree to 80 columns nobody asked for.
   */
  it.each([
    ['says nothing about MD013', {}],
    ['turns MD013 on without a length', { MD013: true }],
    ['turns MD013 off', { MD013: false }],
    ['gives a length as a string', { MD013: { line_length: '120' } }],
    ['gives a nonsense length', { MD013: { line_length: 0 } }],
  ])('states no column when it %s', (_, config) => {
    expect(ceilingOf(config)).toBeUndefined()
  })

  /**
   * The last spelling wins **even when it states nothing**, which is the half that was
   * missing: a later key took the place of an earlier one only while it carried a length
   * of its own, so `{ MD013: { line_length: 90 }, md013: true }` read 90 where markdownlint
   * enforces its built-in 80, and `{ 'line-length': { line_length: 90 }, MD013: false }`
   * read 90 where markdownlint has the rule off. Both are the two failures this module
   * exists to prevent, arrived at from the other side.
   */
  it.each([
    ['replaces a length with a bare true', { MD013: { line_length: 90 }, md013: true }],
    ['turns the rule off afterwards', { 'line-length': { line_length: 90 }, MD013: false }],
    [
      'replaces a length with a nonsense one',
      { MD013: { line_length: 90 }, md013: { line_length: 0 } },
    ],
  ])('states no column when a later spelling %s', (_, config) => {
    expect(ceilingOf(config)).toBeUndefined()
  })
})

describe('configuredGeometry — what the repository states', () => {
  /**
   * The form this package's own repository uses, and the one the first version of this
   * reader could not read — so `sembr-format` run here silently fell back to its default
   * instead of the 100 the repository states. The mechanism not working in the one
   * repository that ships it is why the reading is delegated to markdownlint's own
   * `readConfig` and markdownlint-cli2's parsers rather than hand-rolled.
   */
  it('reads the JSONC form, comments and all', async () => {
    const dir = sandbox({
      ...GIT,
      '.markdownlint-cli2.jsonc':
        '{\n  // la colonne\n  "config": { "MD013": { "line_length": 100 } }\n}\n',
    })
    expect((await configuredGeometry(dir))?.ceiling).toBe(100)
  })

  it('reads the YAML form', async () => {
    const dir = sandbox({ ...GIT, '.markdownlint.yaml': 'MD013:\n  line_length: 110\n' })
    expect((await configuredGeometry(dir))?.ceiling).toBe(110)
  })

  it('reads a markdownlint-cli2 module, whose config sits under `config`', async () => {
    const dir = sandbox({ ...GIT, '.markdownlint-cli2.mjs': CLI2(120) })
    expect(await configuredGeometry(dir)).toEqual({
      ceiling: 120,
      from: join(dir, '.markdownlint-cli2.mjs'),
    })
  })

  it('reads a plain markdownlint JSON, which *is* the config', async () => {
    const dir = sandbox({ ...GIT, '.markdownlint.json': PLAIN(90) })
    expect((await configuredGeometry(dir))?.ceiling).toBe(90)
  })

  it('does not read a cli2 file as if it were a plain one', async () => {
    // The two shapes are the trap: picking the wrong one finds nothing where the
    // repository did state a column, and the formatter would silently use its default.
    const dir = sandbox({
      ...GIT,
      '.markdownlint.json': '{ "config": { "MD013": { "line_length": 90 } } }\n',
    })
    expect((await configuredGeometry(dir))?.ceiling).toBeUndefined()
  })

  /** `readConfig`'s own doing, and the third gap a hand-rolled loader had. */
  it('follows an extends chain to the column the base states', async () => {
    const dir = sandbox({
      ...GIT,
      'base.json': PLAIN(64),
      '.markdownlint.json': '{ "extends": "./base.json" }\n',
    })
    expect((await configuredGeometry(dir))?.ceiling).toBe(64)
  })

  /**
   * The precedence that matters, and it is the counter-intuitive one: cli2 *finds*
   * `.markdownlint-cli2.*` first but settles the rules with
   * `markdownlintConfig || markdownlintOptions?.config`, so the plain file's rules win.
   * Reading the other one here would have the formatter write lines MD013 then rejects —
   * and this test asserted exactly that, until `markdownlint-cli2` was asked.
   */
  /**
   * The two shapes `readConfig` cannot reach: a JS module, which arrives by `import()`,
   * and a cli2 file, whose `extends` sits inside `config` and so is never top-level.
   * Both answered undefined where markdownlint reads a column.
   */
  it.each([
    ['.markdownlint.mjs', "export default { extends: './base.json' }\n"],
    ['.markdownlint-cli2.jsonc', '{ "config": { "extends": "./base.json" } }\n'],
  ])('follows an extends chain out of %s', async (name, content) => {
    const dir = sandbox({ ...GIT, 'base.json': PLAIN(64), [name]: content })
    expect((await configuredGeometry(dir))?.ceiling).toBe(64)
  })

  /** The extending file wins over what it extends, as markdownlint merges them. */
  it('lets the extending file override the column it inherits', async () => {
    const dir = sandbox({
      ...GIT,
      'base.json': PLAIN(64),
      '.markdownlint.json': '{ "extends": "./base.json", "MD013": { "line_length": 90 } }\n',
    })
    expect((await configuredGeometry(dir))?.ceiling).toBe(90)
  })

  it('prefers the plain file over the cli2 one, as markdownlint-cli2 itself does', async () => {
    const dir = sandbox({
      ...GIT,
      '.markdownlint-cli2.mjs': CLI2(120),
      '.markdownlint.json': PLAIN(72),
    })
    expect((await configuredGeometry(dir))?.ceiling).toBe(72)
  })

  /**
   * **`||` is not a merge, so a family that loads settles its directory.** With a plain
   * file saying nothing about MD013 beside a cli2 file stating 200, markdownlint-cli2
   * applies its own built-in 80 — it does not fall back to the cli2 file's `config`.
   * Reading 200 there had the formatter write lines MD013 then rejects, which is the very
   * failure the precedence fix was for.
   */
  it('stops at a plain file that states no column, rather than reading the cli2 one', async () => {
    const dir = sandbox({
      ...GIT,
      '.markdownlint.json': '{ "MD041": false }\n',
      '.markdownlint-cli2.jsonc': '{ "config": { "MD013": { "line_length": 200 } } }\n',
    })
    expect((await configuredGeometry(dir))?.ceiling).toBeUndefined()
  })

  /** And the first file *within* a family settles it too, cli2 taking the first match. */
  it('stops at the first file of a family, not the first that states a column', async () => {
    const dir = sandbox({
      ...GIT,
      '.markdownlint.jsonc': '{ "MD041": false }\n',
      '.markdownlint.json': PLAIN(100),
    })
    expect((await configuredGeometry(dir))?.ceiling).toBeUndefined()
  })

  /** markdownlint matches a rule by identifier or alias, ignoring case; so does this. */
  it.each([['md013'], ['line-length'], ['LINE-LENGTH'], ['MD013']])(
    'reads the column stated under %s',
    async (key) => {
      const dir = sandbox({ ...GIT, '.markdownlint.json': `{ "${key}": { "line_length": 70 } }\n` })
      expect((await configuredGeometry(dir))?.ceiling).toBe(70)
    },
  )

  /**
   * A present file that will not load settles its family badly: no column, and no falling
   * through to another file. markdownlint-cli2 takes the first match in a family too, and
   * refuses to run at all on a broken one — so reading a column out of the *next*
   * candidate would be reading one markdownlint never reaches.
   */
  it.each([
    ['cannot be parsed', { '.markdownlint.json': '{ this is not json\n' }],
    [
      'extends a file that is not there',
      { '.markdownlint.json': '{ "extends": "./gone.json" }\n' },
    ],
  ])('states no column when the configuration %s', async (_, broken) => {
    const dir = sandbox({
      ...GIT,
      ...broken,
      '.markdownlint.mjs': 'export default { MD013: { line_length: 64 } }\n',
    })
    expect((await configuredGeometry(dir))?.ceiling).toBeUndefined()
  })

  it('finds the repository root from a subdirectory', async () => {
    const dir = sandbox({ ...GIT, '.markdownlint.json': PLAIN(72), 'docs/adr/.keep': '' })
    expect((await configuredGeometry(join(dir, 'docs', 'adr')))?.ceiling).toBe(72)
  })

  /**
   * The bound is the point: unbounded, a `.markdownlint.json` in a home directory would
   * decide the column a checkout is reflowed to. Here the configuration sits one level
   * above the root, so it is out of reach.
   */
  it('does not climb past the repository root', async () => {
    const outer = sandbox({
      '.markdownlint.json': PLAIN(40),
      'repo/.git/HEAD': 'ref: refs/heads/main\n',
    })
    expect((await configuredGeometry(join(outer, 'repo')))?.ceiling).toBeUndefined()
  })

  /** No `.git` anywhere: nothing marks a root, so only the starting directory is read. */
  it('reads only the starting directory outside a repository', async () => {
    const dir = sandbox({ '.markdownlint.json': PLAIN(72), 'docs/.keep': '' })
    expect((await configuredGeometry(dir))?.ceiling).toBe(72)
    expect((await configuredGeometry(join(dir, 'docs')))?.ceiling).toBeUndefined()
  })

  /**
   * The doctrine, which had no unit test: it reached only through `spawnSync` in
   * `cli.test.ts`, so the reading itself was never pinned — and it is read out of the
   * same settled configuration as the column, by the same last-spelling-wins rule.
   */
  it.each([['SEMBR003'], ['sembr-break-style'], ['sembr-one-sentence-per-line']])(
    'reads the doctrine stated under %s',
    async (key) => {
      const dir = sandbox({
        ...GIT,
        '.markdownlint.json': `{ "${key}": { "style": "semantic-breaks-only" } }\n`,
      })
      expect((await configuredGeometry(dir))?.style).toBe('semantic-breaks-only')
    },
  )

  it('reads the column, the doctrine and the abbreviations independently', async () => {
    const all = sandbox({
      ...GIT,
      '.markdownlint-cli2.jsonc':
        '{ "config": { "MD013": { "line_length": 90 }, "SEMBR003": { "style": "semantic-breaks-only", "abbreviations": ["fig."] } } }\n',
    })
    expect(await configuredGeometry(all)).toMatchObject({
      ceiling: 90,
      style: 'semantic-breaks-only',
      abbreviations: ['fig.'],
    })

    // Each field stated without the others: none of the three implies another.
    const styleOnly = sandbox({
      ...GIT,
      '.markdownlint.json': '{ "SEMBR003": { "style": "semantic-breaks-only" } }\n',
    })
    expect(await configuredGeometry(styleOnly)).toMatchObject({
      ceiling: undefined,
      style: 'semantic-breaks-only',
      abbreviations: undefined,
    })
    const columnOnly = sandbox({ ...GIT, '.markdownlint.json': PLAIN(90) })
    expect(await configuredGeometry(columnOnly)).toMatchObject({
      ceiling: 90,
      style: undefined,
      abbreviations: undefined,
    })
  })

  /**
   * The abbreviations, read for the same reason as the doctrine and under the same keys:
   * the rule and the formatter have to agree about where a sentence ends. A list stated
   * under one spelling of the rule and nothing under a later one leaves nothing stated,
   * which is `lastStated`'s rule and not a special case here.
   */
  it.each([['SEMBR003'], ['sembr-break-style'], ['sembr-one-sentence-per-line']])(
    'reads the abbreviations stated under %s',
    async (key) => {
      const dir = sandbox({
        ...GIT,
        '.markdownlint.json': `{ "${key}": { "abbreviations": ["fig.", "tab."] } }\n`,
      })
      expect((await configuredGeometry(dir))?.abbreviations).toEqual(['fig.', 'tab.'])
    },
  )

  /**
   * **Both halves of "a list of strings", and no filesystem for either.** `stringList` is
   * what rejects these, and the element half is the half that matters: `[42]` throws
   * `a.toLowerCase is not a function` out of `sentence-splitter` mid-lint, so a reading
   * that checked only `Array.isArray` would hand that straight to the splitter.
   */
  it.each([['fig.'], [3], [['fig.', 3]], [[null]], [{}]])(
    'states no abbreviations for %p',
    (value) => {
      expect(abbreviationsOf({ SEMBR003: { abbreviations: value } })).toBeUndefined()
    },
  )

  it('reads an empty list as a stated empty list, which is what it is', () => {
    expect(abbreviationsOf({ SEMBR003: { abbreviations: [] } })).toEqual([])
  })

  /**
   * **Only an explicit disable counts**, as only an explicit length counts for the column.
   * Whether a rule is on is markdownlint's own resolution — `default`, tags, aliases — and
   * reimplementing it here would be a second authority free to diverge from the first. A
   * configuration that says nothing has not asked for ordinary spaces.
   */
  it.each([['SEMBR002'], ['sembr-non-breaking-space']])(
    'reads the spacing turned off under %s',
    (key) => {
      expect(spacingOf({ [key]: false })).toBe(false)
    },
  )

  it.each([[true], [{}], [undefined]])('says nothing about the spacing for %p', (value) => {
    expect(spacingOf({ SEMBR002: value })).toBeUndefined()
  })

  it('says nothing about the spacing when no key mentions the rule', () => {
    expect(spacingOf({ MD013: { line_length: 90 } })).toBeUndefined()
  })

  /**
   * The doctrine turned off, read as such and not as silence: `sembr-format` has no
   * doctrine to fall back to, so this is what lets it refuse rather than pick one.
   */
  it.each([['SEMBR003'], ['sembr-break-style']])(
    'reads the doctrine turned off under %s',
    (key) => {
      expect(styleOf({ [key]: false })).toBe(false)
    },
  )

  it.each([[true], [{}], [undefined]])('says nothing about the doctrine for %p', (value) => {
    expect(styleOf({ SEMBR003: value })).toBeUndefined()
  })

  /**
   * **Only the authoritative reader's failure is evidence.** `markdownlint` is an optional
   * peer; without it the reader falls back to `JSON.parse`, which reads `.json` and
   * nothing else — so a `.jsonc` carrying a comment, the shape this package's own README
   * prescribes, fails to parse for a reason that says nothing about the file. Refusing on
   * it refused *every* file in such a repository, which is the opposite of the fallback's
   * purpose: a consumer who installed this package alone must still be able to format.
   */
  it('does not call a configuration unreadable when only the optional peer could read it', async () => {
    vi.resetModules()
    vi.doMock('markdownlint/promise', () => {
      throw new Error('ERR_MODULE_NOT_FOUND')
    })
    // @ts-expect-error — plain ESM JavaScript, shipped as-is.
    const degraded = await import('./config.mjs')
    const dir = sandbox({
      ...GIT,
      '.markdownlint-cli2.jsonc': '{\n  // a comment\n  "config": { "MD013": 60 }\n}\n',
    })
    expect((await degraded.configuredGeometry(dir))?.unreadable).toBeUndefined()
    vi.doUnmock('markdownlint/promise')
    vi.resetModules()
  })

  it('answers nothing when no configuration states a column', async () => {
    expect((await configuredGeometry(sandbox(GIT)))?.ceiling).toBeUndefined()
  })
})

afterAll(cleanupSandboxes)
