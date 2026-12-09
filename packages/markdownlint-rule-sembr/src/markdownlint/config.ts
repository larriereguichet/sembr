/**
 * Reads the repository's markdownlint configuration for `sembr-format`.
 *
 * `configuredRules` finds the file markdownlint would use and returns its rule configuration.
 * `ceilingOf`, `styleOf`, `shortSentenceOf`, `abbreviationsOf` and `spacingOf` each read one fact from it,
 * and `configuredGeometry` returns them together.
 * `ignoredBy` reads the other half of a cli2 file: which files markdownlint does not lint.
 *
 * The formatter wraps to a column and MD013 fails on one.
 * The formatter packs sentences or not, and `SEMBR003` names which.
 * Reading both from the configuration spares a repository stating them twice.
 *
 * Only an explicit value counts.
 * A configuration that is silent about MD013, or sets it to `true` or `false`,
 * states no column, and the formatter's own default stands.
 * Reading markdownlint's built-in 80 from that silence would reflow a whole tree to 80 columns.
 */

import { spawnSync } from 'node:child_process';
import fs, { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import micromatch from 'micromatch';
import { BREAK_STYLE_NAMES, columnOf, SPACING_NAMES, stringList } from './parameters.ts';

/**
 * A markdownlint rule configuration as read from disk.
 * The values are `unknown`, so every reader must narrow an entry before it uses it.
 */
export type RuleConfig = Record<string, unknown>;

/**
 * What one directory settles: a configuration and the file that stated it,
 * or the path of a file that cannot be parsed.
 * An unparsable file settles nothing.
 * It is a refusal and never a fallback.
 */
type Settled = { config: RuleConfig; from: string } | { unreadable: string };

/**
 * Everything the formatter reads from a repository's markdownlint configuration.
 * Each field is independent: a configuration may state a doctrine and no column, or the reverse.
 */
export type Geometry = {
  ceiling?: number | undefined;
  style?: string | false | undefined;
  shortSentence?: number | undefined;
  abbreviations?: string[] | undefined;
  spacing?: false | undefined;
  from?: string | undefined;
  unreadable?: string | undefined;
};

/**
 * The candidate file names, by family: plain `markdownlint` files, then `markdownlint-cli2` files.
 * Each family is in markdownlint-cli2's own order, copied from its two tables.
 *
 * The plain family comes first.
 * cli2 lists `.markdownlint-cli2.*` first when it finds a configuration,
 * but it settles the rules with `markdownlintConfig || markdownlintOptions?.config`.
 * So the plain file's rules win over the cli2 file's `config` block.
 *
 * `||` does not merge, so the family is the unit.
 * The first plain file that loads ends the search for its directory,
 * even when it says nothing about MD013: cli2 then ignores the cli2 file's `config` wholly.
 * Measured: with `.markdownlint.json` = `{"MD041": false}` beside a cli2 file stating 200,
 * markdownlint-cli2 enforces its built-in 80.
 * Falling through to the cli2 file would read a column markdownlint does not use,
 * and the formatter would write lines MD013 rejects.
 * The scan also stops at the first file within a family, because cli2 takes the first match there.
 *
 * The two families differ in shape.
 * A `markdownlint-cli2` file holds the rule configuration under `config`.
 * A plain `markdownlint` file is the rule configuration.
 */
const CONFIGS = [
  [
    '.markdownlint.jsonc',
    '.markdownlint.json',
    '.markdownlint.yaml',
    '.markdownlint.yml',
    '.markdownlint.cjs',
    '.markdownlint.mjs',
  ],
  ['.markdownlint-cli2.jsonc', '.markdownlint-cli2.yaml', '.markdownlint-cli2.cjs', '.markdownlint-cli2.mjs'],
];

/**
 * Matches the keys that name the line-length rule.
 * markdownlint matches a rule by its identifier or any of its aliases, ignoring case,
 * so `md013` and `line-length` are the same key as `MD013`.
 */
const MD013 = /^(?:md013|line-length)$/i;

/**
 * Builds a configuration key matcher from a rule's names.
 * The matcher is anchored, and case-insensitive as markdownlint is.
 *
 * `SEMBR003` and `SEMBR002` are built from the rules' own `names`,
 * so an alias added to a rule is matched here without another edit.
 * `MD013` stays literal, because its spellings are markdownlint's.
 */
const named = (names: readonly string[]) => new RegExp(`^(?:${names.join('|')})$`, 'i');
const SEMBR003 = named(BREAK_STYLE_NAMES);
const SEMBR002 = named(SPACING_NAMES);

/**
 * Returns what a configuration states for one rule, under any of its spellings.
 *
 * The last spelling wins, because that is what markdownlint does.
 * Measured: `{MD013: {line_length: 90}, 'line-length': {line_length: 500}}` is enforced at 500,
 * and the reverse order at 90.
 *
 * A later spelling replaces an earlier one even when it states nothing.
 * `{MD013: {line_length: 90}, md013: true}` is enforced at markdownlint's built-in 80.
 * `{'line-length': {line_length: 90}, MD013: false}` turns the rule off.
 * Both must read as `undefined` here, never as 90: when nothing is stated the default applies,
 * not a value markdownlint has overwritten.
 *
 * Every reading goes through this function, so markdownlint's rule has one implementation.
 */
function lastStated<T>(
  config: RuleConfig | undefined,
  names: RegExp,
  read: (entry: unknown) => T | undefined,
): T | undefined {
  let stated: T | undefined;
  for (const [key, entry] of Object.entries(config ?? {})) {
    if (names.test(key)) stated = read(entry);
  }
  return stated;
}

/** Returns the explicit MD013 column of a rule configuration, or `undefined` if it states none. */
export const ceilingOf = (config: RuleConfig | undefined): number | undefined =>
  lastStated(config, MD013, (entry) => columnOf((entry as { line_length?: unknown } | null)?.line_length));

/**
 * Returns the break doctrine a rule configuration states under `SEMBR003`.
 * `sembr-format` obeys the key the rule already reads, so the doctrine is stated once.
 */
export const styleOf = (config: RuleConfig | undefined): string | false | undefined =>
  lastStated(config, SEMBR003, (entry) => {
    // `false` is returned as `false`, never as silence.
    // A configuration that turns the rule off names neither doctrine,
    // so `sembr-format` refuses the file.
    // Reading it as silence would rewrite the tree under the default doctrine.
    if (entry === false) return false;
    const style = (entry as { style?: unknown } | null)?.style;
    return typeof style === 'string' ? style : undefined;
  });

/**
 * Returns the longest sentence that may share a line, as `SEMBR003`'s `short_sentence` states it.
 * A value that is not a column states nothing here, and the rule reports it.
 */
export const shortSentenceOf = (config: RuleConfig | undefined): number | undefined =>
  lastStated(config, SEMBR003, (entry) => columnOf((entry as { short_sentence?: unknown } | null)?.short_sentence));

/**
 * Returns the abbreviations a rule configuration states under `SEMBR003`.
 * The rule and `sembr-format` must agree on where a sentence ends,
 * or the reflow makes a break the rule does not report.
 *
 * `stringList` decides what counts as such a list, for this reading and for the rule alike.
 */
export const abbreviationsOf = (config: RuleConfig | undefined): string[] | undefined =>
  lastStated(config, SEMBR003, (entry) => stringList((entry as { abbreviations?: unknown } | null)?.abbreviations));

/**
 * Returns `false` when a configuration turns `SEMBR002` off, `undefined` otherwise.
 *
 * Only an explicit disable is read.
 * Whether a rule is on is markdownlint's own resolution (`default`, the tags, every alias),
 * and a second implementation here could diverge from it.
 * A configuration that is silent about the rule has not asked for ordinary spaces,
 * so the formatter applies the substitution the rule would report.
 */
export const spacingOf = (config: RuleConfig | undefined): false | undefined =>
  lastStated(config, SEMBR002, (e) => (e === false ? false : undefined));

/**
 * How a configuration file is read, and whether a failure of the reader is evidence about the file.
 *
 * `authoritative` is true only for markdownlint's own reader:
 * a file it cannot parse is a file markdownlint would refuse to run with.
 * The fallback reads `.json` and nothing else, so its failure says nothing about the file.
 */
type Reader = {
  authoritative: boolean;
  text: (path: string) => unknown;
  extend: (config: RuleConfig, from: string) => unknown;
};

let reader: Reader | undefined;
/**
 * Returns markdownlint's own `readConfig`, with markdownlint-cli2's parsers for JSONC and YAML.
 * Both are imported lazily, once, and both are optional peers:
 * a consumer who installed this package without them must still be able to format.
 *
 * The two imports are resolved separately, so that a missing one does not cost the other.
 * Without the parsers, `readConfig` still reads `.json` and resolves a top-level `extends`.
 * Without `readConfig`, `JSON.parse` reads `.json` and nothing else,
 * and `--ceiling` covers the rest.
 */
async function configReader(): Promise<Reader> {
  if (reader) return reader;
  const absent = () => undefined;
  // @ts-expect-error — `markdownlint-cli2` ships no declarations for its parsers.
  const parsers = await import('markdownlint-cli2/parsers').then((m) => m.default, absent);
  const md = await import('markdownlint/promise').then((m) => m, absent);
  reader = md
    ? {
        authoritative: true,
        text: (path: string) => md.readConfig(path, parsers),
        extend: (config: RuleConfig, from: string) =>
          md.extendConfig(config, from, parsers, fs as Parameters<typeof md.extendConfig>[3]),
      }
    : {
        authoritative: false,
        text: (path: string) => JSON.parse(readFileSync(path, 'utf8')),
        extend: (config: RuleConfig) => config,
      };
  return reader;
}

/**
 * Imports a `.cjs` or `.mjs` configuration.
 *
 * `pathToFileURL` is needed because a Windows path, and a relative one,
 * are not valid import specifiers.
 * A `.cjs` module's `module.exports` arrives as the namespace's `default`,
 * as an ESM `export default` does.
 */
async function loadModule(path: string): Promise<unknown> {
  const module = await import(pathToFileURL(path).href);
  return module.default ?? module;
}

/**
 * Returns where the search stops: the repository root,
 * taken as the first ancestor holding a `.git`, or `startDir` itself when there is none.
 *
 * markdownlint-cli2 bounds its own ascent at the directory it was invoked in.
 * Without a bound,
 * a `.markdownlint.json` in a home directory could decide the column a checkout is reflowed to.
 */
function searchRoot(startDir: string): string {
  for (let dir = startDir; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return dir;
    if (dirname(dir) === dir) return startDir;
  }
}

/**
 * Returns the first configuration file of `names` that `dir` holds, with its rule configuration.
 * The configuration is `{}` where the file loads but states no rules.
 *
 * An absent candidate is skipped.
 * A candidate that is present and fails to load ends the scan, and is returned with its `error`.
 * `options` is the file as loaded: for a cli2 file, the options around `config`, `ignores` among them.
 */
async function loadFamily(
  dir: string,
  names: readonly string[],
): Promise<{ config: RuleConfig; path: string; options?: unknown; error?: Error } | undefined> {
  for (const name of names) {
    const path = join(dir, name);
    // Absence is asked with `existsSync`, never inferred from an error.
    // A file that is present and fails to load (a dangling `extends`, say) settles the family.
    // Skipping it would read a column from a file markdownlint never reaches:
    // markdownlint-cli2 refuses to run at all with such a file.
    //
    // The error cannot tell absent from broken. `readConfig` reports `ENOENT` and a bare
    // `import()` reports `ERR_MODULE_NOT_FOUND`, but under a bundler's loader a missing module
    // arrives as "Failed to load url", with no code at all.
    if (!existsSync(path)) continue;
    // The reader is built here, after `existsSync`, because importing it is slow:
    // `markdownlint/promise` costs 74.8 ms and `markdownlint-cli2/parsers` 12.8 ms.
    // A tree with no configuration never pays for it.
    const read = await configReader();
    try {
      const loaded = /\.[cm]js$/.test(name) ? await loadModule(path) : await read.text(path);
      const config = (
        name.includes('-cli2') ? ((loaded as { config?: RuleConfig } | null)?.config ?? {}) : loaded
      ) as RuleConfig;
      // `extendConfig` is markdownlint's own folding of an `extends` chain.
      // It also resolves an `extends` naming an installed package,
      // such as `@company/markdownlint-config`.
      // A cyclic chain hangs, as markdownlint itself does on one (measured).
      return { path, config: (await read.extend(config, path)) as RuleConfig, options: loaded };
    } catch (error) {
      // Present and unusable: the family is settled, with an error.
      return { path, config: {}, error: error as Error };
    }
  }
  return undefined;
}

/**
 * Walks up from `startDir` to the repository root for the configuration markdownlint would use,
 * so the command works from a subdirectory.
 *
 * A family that loads settles its directory, whether it states a column or not (see `CONFIGS`).
 * A directory with no configuration hands the question to its parent.
 */
export async function configuredRules(startDir: string): Promise<Settled | undefined> {
  const start = resolve(startDir);
  const stop = searchRoot(start);
  for (let dir = start; ; dir = dirname(dir)) {
    for (const names of CONFIGS) {
      const found = await loadFamily(dir, names);
      if (!found) continue;
      if (found.error) {
        // The cause is printed here, once per directory, because it is a parser dump.
        // The refusal it explains stays one line per file.
        console.error(`sembr-format: cannot read ${found.path}: ${found.error.message}`);
        // Refusing needs the authoritative reader.
        // Without the optional `markdownlint` peer the fallback is `JSON.parse`,
        // which fails on a `.jsonc` with a comment, the shape this package's README prescribes.
        // That failure says nothing about the file, so this warns and the defaults stand.
        if (!(await configReader()).authoritative) return undefined;
        return { unreadable: found.path };
      }
      return { config: found.config, from: found.path };
    }
    if (dir === stop || dirname(dir) === dir) return undefined;
  }
}

/**
 * Returns everything `sembr-format` reads from the repository's markdownlint configuration,
 * with the file that stated it.
 * Returns `undefined` when no configuration up the tree settles the question.
 *
 * The bin calls this one function, so the tests of the configuration search exercise what ships.
 */
export async function configuredGeometry(startDir: string): Promise<Geometry | undefined> {
  const settled = await configuredRules(startDir);
  if (!settled) return undefined;
  // A configuration that cannot be parsed settles nothing, and this tool writes files.
  // Reflowing at the default column would ignore the column the file states,
  // where markdownlint refuses to run at all with that file.
  // The refusal is carried in the result, not thrown:
  // read once per directory, reported once per file.
  if ('unreadable' in settled) return { unreadable: settled.unreadable };
  return {
    ceiling: ceilingOf(settled.config),
    style: styleOf(settled.config),
    shortSentence: shortSentenceOf(settled.config),
    abbreviations: abbreviationsOf(settled.config),
    spacing: spacingOf(settled.config),
    from: settled.from,
  };
}

/**
 * Which files a markdownlint-cli2 file leaves out: its `ignores`, and whether it defers to git.
 * `from` is the file, and its directory is the base the patterns are relative to.
 */
type Scope = { from: string; ignores: string[]; gitignore: boolean };

/** The scopes already settled, by directory. */
const scopes = new Map<string, Scope | undefined>();

/**
 * Returns the scope of the nearest `.markdownlint-cli2.*` file, from `dir` up to the repository root.
 *
 * Only a cli2 file carries `ignores` and `gitignore`.
 * A plain `.markdownlint.*` file is a rule configuration and has neither,
 * so it does not stop the search, as it does for the rules in `configuredRules`.
 * A cli2 file that cannot be loaded leaves nothing out: `configuredRules` reports it.
 */
async function scopeOf(dir: string): Promise<Scope | undefined> {
  if (scopes.has(dir)) return scopes.get(dir);
  let scope: Scope | undefined;
  const stop = searchRoot(dir);
  for (let at = dir; ; at = dirname(at)) {
    const found = await loadFamily(at, CONFIGS[1]);
    if (found) {
      const { ignores, gitignore } = (found.options ?? {}) as { ignores?: unknown; gitignore?: unknown };
      scope = {
        from: found.path,
        ignores: stringList(ignores) ?? [],
        gitignore: gitignore === true || typeof gitignore === 'string',
      };
      break;
    }
    if (at === stop || dirname(at) === at) break;
  }
  scopes.set(dir, scope);
  return scope;
}

/** Returns a relative path and each of its parent directories: `a`, `a/b`, `a/b/c.md`. */
const withParents = (path: string) => path.split('/').map((_, i, parts) => parts.slice(0, i + 1).join('/'));

/**
 * Returns, for each of `files` that markdownlint-cli2 would not lint, what leaves it out.
 *
 * `ignores` is matched as cli2 matches it: micromatch, dotfiles included,
 * relative to the directory of the cli2 file.
 * A pattern naming a directory leaves out everything under it,
 * so each parent of the path is matched too.
 *
 * `gitignore`, `true` or the name of the ignore files, is answered by `git check-ignore`,
 * once per cli2 file. git knows every `.gitignore` of the tree, which a second matcher would not.
 * When git cannot answer, the files are kept and the reason is printed once.
 */
export async function ignoredBy(files: readonly string[]): Promise<Map<string, string>> {
  const ignored = new Map<string, string>();
  const forGit = new Map<string, string[]>();
  for (const file of files) {
    const path = resolve(file);
    const scope = await scopeOf(dirname(path));
    if (!scope) continue;
    const local = relative(dirname(scope.from), path).split(sep).join('/');
    if (local.startsWith('..')) continue;
    if (withParents(local).some((part) => micromatch.isMatch(part, scope.ignores, { dot: true }))) {
      ignored.set(file, scope.from);
      continue;
    }
    if (scope.gitignore) forGit.set(scope.from, [...(forGit.get(scope.from) ?? []), file]);
  }
  for (const [from, asked] of forGit) {
    const git = spawnSync('git', ['check-ignore', '--stdin', '-z'], {
      cwd: dirname(from),
      input: asked.map((file) => resolve(file)).join('\0'),
      encoding: 'utf8',
    });
    // `check-ignore` exits 1 when nothing is ignored, and 128 when it cannot answer.
    if (git.error || (git.status !== 0 && git.status !== 1)) {
      console.error(`cannot ask git what ${from} leaves out: ${git.error?.message ?? git.stderr.trim()}`);
      continue;
    }
    const hits = new Set(git.stdout.split('\0'));
    for (const file of asked) if (hits.has(resolve(file))) ignored.set(file, `${from} (gitignore)`);
  }
  return ignored;
}
