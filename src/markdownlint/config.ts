/**
 * The repository's markdownlint configuration, as this tool reads it.
 *
 * `configuredRules` is the subject: it finds the file markdownlint would use and hands
 * back its rule configuration. `ceilingOf` and `styleOf` are two readings on top, and
 * `configuredGeometry` composes what `sembr-format` needs — the module was named and
 * documented for the column alone, which was one of those readings.
 *
 * **Why read it at all.** `sembr-format` wraps to a column and markdownlint's MD013 fails
 * on one; it packs sentences or not and `SEMBR003` names which. Those are the same facts,
 * so they are stated once, where markdownlint already reads them, and a repository is
 * spared writing them twice on a format command line.
 *
 * **Only an explicit value counts.** A configuration silent about MD013, or saying `true`,
 * or `false`, has stated nothing about the column, and the formatter's own default stands.
 * Reading markdownlint's built-in 80 out of that silence would reflow a whole tree to 80
 * columns because it never mentioned the rule — the unsafe direction.
 */
import fs, { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stringList } from '../prose/sentences.ts';
import { SPACING_NAMES } from '../prose/spacing.ts';
import { BREAK_STYLE_NAMES } from '../prose/styles.ts';

/**
 * The candidates, by family, each family in markdownlint-cli2's own order — its two
 * tables copied rather than chosen here, so this reads the file markdownlint would read.
 *
 * **The plain family comes first, and that order is not the obvious one.** cli2 lists
 * `.markdownlint-cli2.*` first when *finding* a configuration, then settles the rules
 * with `markdownlintConfig || markdownlintOptions?.config` — the plain file's rules
 * winning over the cli2 file's `config` block.
 *
 * **And `||` is not a merge, which is why the family is the unit.** The first plain file
 * that loads ends the search for its directory, even when it says nothing about MD013:
 * once it exists, cli2 ignores the cli2 file's `config` wholly. Measured on a directory
 * holding `.markdownlint.json` = `{"MD041": false}` and a cli2 file stating 200,
 * markdownlint-cli2 reports its built-in 80 — so falling through to the cli2 file read a
 * column markdownlint does not use, and the formatter would write lines MD013 rejects.
 * The same reason stops the scan at the first file *within* a family, cli2 taking the
 * first match there too.
 *
 * The two families differ in shape, and that is the other trap: a `markdownlint-cli2`
 * file holds the rule configuration under `config`, where a plain `markdownlint` file
 * *is* the rule configuration.
 */
/**
 * A markdownlint rule configuration as read from disk: keys this tool does not know, and
 * entries whose shape is the rule's own business. `unknown` rather than `any`, so every
 * reader below has to narrow before it believes anything.
 */
export type RuleConfig = Record<string, unknown>;

/**
 * What one directory settles: a configuration and the file that stated it, or the path of
 * one that cannot be parsed — which settles nothing and is a refusal, not a fallback.
 */
type Settled = { config: RuleConfig; from: string } | { unreadable: string };

/**
 * Everything the formatter reads out of a repository's markdownlint configuration. Each
 * field is independent: a configuration may state a doctrine and no column, or the
 * reverse, and the abbreviations are stated or not whatever the other two say.
 */
export type Geometry = {
  ceiling?: number | undefined;
  style?: string | false | undefined;
  abbreviations?: string[] | undefined;
  spacing?: false | undefined;
  from?: string | undefined;
  unreadable?: string | undefined;
};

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

/** A column is a positive whole number of characters; anything else states none. */
export const columnOf = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;

/**
 * How a configuration may name the line-length rule: markdownlint matches a rule by its
 * identifier or any of its aliases, ignoring case, so `md013` and `line-length` are the
 * same key as `MD013`. Reading only the last of the three answered `undefined` to a
 * repository that had stated its column — and silently, since nothing is printed on a
 * miss.
 */
const MD013 = /^(?:md013|line-length)$/i;

/**
 * How a configuration may name the break-style rule, built from the rule's own `names`
 * rather than spelled again. MD013's spellings above are legitimately copied — they are
 * markdownlint's — but ours have an author, and a second declaration here would drift the
 * next time an alias is added. This branch added one.
 */
/** A rule's names as a configuration key matcher: anchored, and case-insensitive as
 * markdownlint is. One builder, so a copy cannot drop the flag or an anchor and read a
 * key wrong in silence. `MD013` stays literal above: those spellings are markdownlint's. */
const named = (names: readonly string[]) => new RegExp(`^(?:${names.join('|')})$`, 'i');
const SEMBR003 = named(BREAK_STYLE_NAMES);
const SEMBR002 = named(SPACING_NAMES);

/**
 * What a configuration states for one rule, by any of its spellings — **the last one
 * wins, because that is what markdownlint does.** Measured: `{MD013: {line_length: 90},
 * 'line-length': {line_length: 500}}` is enforced at 500, and the reverse at 90. A
 * docblock here called it unspecified and took the first, which in one of the two orders
 * had the formatter write to 500 where MD013 enforced 90.
 *
 * **A later spelling replaces an earlier one even when it states nothing**, which is the
 * whole of "the last one wins" and was the missing half. A `?? stated` kept the earlier
 * value alive, so `{MD013: {line_length: 90}, md013: true}` read 90 where markdownlint
 * enforces its built-in 80, and `{'line-length': {line_length: 90}, MD013: false}` read 90
 * where markdownlint has the rule off entirely — the same two failures again, reached from
 * the other side. Nothing stated means the default applies, never a value from a key
 * markdownlint has already overwritten.
 *
 * One function because the rule is markdownlint's, not ours, and a change to it must have
 * one site: the column and the doctrine only differ in which key they read.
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

/** The explicit MD013 column of a rule configuration, or undefined if it states none. */
export const ceilingOf = (config: RuleConfig | undefined): number | undefined =>
  lastStated(config, MD013, (entry) => columnOf((entry as { line_length?: unknown } | null)?.line_length));

/**
 * The break doctrine a rule configuration states, read so that it is stated **once**,
 * beside the rule it configures: `SEMBR003` is where a markdownlint user already writes
 * it, and `sembr-format` obeying the same key is what spares them writing it twice. The
 * formatter reads `MD013.line_length` from that same configuration for the same reason.
 */
export const styleOf = (config: RuleConfig | undefined): string | false | undefined =>
  lastStated(config, SEMBR003, (entry) => {
    // **`false` read as such, never as silence.** It was read as silence, so a repository
    // that had turned the doctrine off still had its tree rewritten under the default one
    // — by the tool that writes, exit 0 — while `SEMBR002: false` was honoured two lines
    // down. There is nothing to fall back to here: a default doctrine is one of the two
    // this rule names, and a configuration saying `false` named neither, so `cli.ts`
    // refuses the file.
    if (entry === false) return false;
    const style = (entry as { style?: unknown } | null)?.style;
    return typeof style === 'string' ? style : undefined;
  });

/**
 * The abbreviations a rule configuration states, read beside the doctrine and for the
 * same reason: the rule and `sembr-format` have to agree about where a sentence ends, or
 * a configuration buys a break the reflow makes and the rule does not report.
 *
 * What counts as such a list is `stringList`'s to say, in the module that consumes it, so
 * this reading and the rule's cannot come to disagree about it — the same split as
 * `columnOf`, which `cli.ts` reuses to validate a flag.
 */
export const abbreviationsOf = (config: RuleConfig | undefined): string[] | undefined =>
  lastStated(config, SEMBR003, (entry) => stringList((entry as { abbreviations?: unknown } | null)?.abbreviations));

/**
 * `false` when a configuration turns `SEMBR002` off, `undefined` otherwise.
 *
 * **Only an explicit disable is read.** Whether a rule is on is markdownlint's own
 * resolution — `default`, the tags, every alias — and a second implementation of it here
 * would be free to diverge from the authority, which is the drift the configuration search
 * exists to avoid. A configuration silent about the rule has not asked for ordinary
 * spaces, so the formatter applies the substitution the rule would report.
 */
export const spacingOf = (config: RuleConfig | undefined): false | undefined =>
  lastStated(config, SEMBR002, (e) => (e === false ? false : undefined));

/**
 * `markdownlint`'s own `readConfig`, with markdownlint-cli2's parsers — which is what
 * reads the JSONC and YAML forms. Both imported lazily and once, and both optional:
 * `report-cli.ts` documents the same pnpm strictness for `markdownlint`, and a consumer
 * who installed this package without them must still be able to format.
 *
 * **Resolved separately, because one missing must not cost the other.** Under a single
 * `Promise.all` a tree without the parsers lost `readConfig` with them and fell back to
 * `JSON.parse` — so `.jsonc`, with its comments, and every YAML form became unreadable,
 * and the ceiling silently became the default. `readConfig` alone still reads `.json` and
 * still resolves a top-level `extends`; without it, `JSON.parse` reads `.json` and
 * nothing else, which `--ceiling` covers.
 */
/**
 * How a configuration file is read, and whether its failure is evidence.
 *
 * `authoritative` is the field that matters: only `markdownlint`'s own reader failing
 * says the file is one markdownlint would refuse. The fallback reads `.json` and nothing
 * else, so its failure says something about the reader instead.
 */
type Reader = {
  authoritative: boolean;
  text: (path: string) => unknown;
  extend: (config: RuleConfig, from: string) => unknown;
};

let reader: Reader | undefined;
async function configReader(): Promise<Reader> {
  if (reader) return reader;
  const absent = () => undefined;
  // @ts-expect-error — `markdownlint-cli2` ships no declarations for its parsers.
  const parsers = await import('markdownlint-cli2/parsers').then((m) => m.default, absent);
  const md = await import('markdownlint/promise').then((m) => m, absent);
  reader = md
    ? {
        // **Only this reader's failure is evidence about the file.** It is markdownlint's
        // own, so a file it cannot parse is a file markdownlint would refuse to run with.
        authoritative: true,
        text: (path: string) => md.readConfig(path, parsers),
        extend: (config: RuleConfig, from: string) =>
          md.extendConfig(config, from, parsers, fs as Parameters<typeof md.extendConfig>[3]),
      }
    : {
        // The fallback reads `.json` and nothing else, so its failure on a `.jsonc` or a
        // YAML form says nothing — and `configuredRules` must not refuse on it, or a
        // consumer who installed this package alone cannot format at all.
        authoritative: false,
        text: (path: string) => JSON.parse(readFileSync(path, 'utf8')),
        extend: (config: RuleConfig) => config,
      };
  return reader;
}

/**
 * `pathToFileURL`: a Windows path, and a relative one, are not valid import specifiers.
 * A `.cjs` module's `module.exports` arrives as the namespace's `default`, as does an ESM
 * `export default`.
 */
async function loadModule(path: string): Promise<unknown> {
  const module = await import(pathToFileURL(path).href);
  return module.default ?? module;
}

/**
 * Where the search stops: the repository root, taken as the first ancestor holding a
 * `.git`, and `startDir` itself when there is none.
 *
 * markdownlint-cli2 bounds its own ascent at the directory it was invoked in. An
 * unbounded one would let a `.markdownlint.json` sitting in a home directory decide the
 * column a checkout is reflowed to — a reimplementation that diverges on its stopping
 * rule is the kind that gets debugged once per user.
 */
function searchRoot(startDir: string): string {
  for (let dir = startDir; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return dir;
    if (dirname(dir) === dir) return startDir;
  }
}

/**
 * The first configuration file of `names` that `dir` holds and that loads, with the rule
 * configuration inside it — `{}` where the file loads but states no rules.
 *
 * A candidate that is absent, unreadable or unparsable is skipped rather than fatal:
 * `markdownlint` itself is what reports a broken configuration, and a second, worse error
 * message here would help nobody. Absence is one of those, every reader throwing on a
 * missing path, so no `existsSync` is owed per candidate.
 */
async function loadFamily(
  dir: string,
  names: readonly string[],
): Promise<{ config: RuleConfig; path: string; error?: Error } | undefined> {
  for (const name of names) {
    const path = join(dir, name);
    // **Absence is asked, not inferred from an error.** One bare catch conflated the two:
    // a `.markdownlint.json` with a dangling `extends` was skipped like a file that was
    // not there, the scan fell through to the cli2 family, and the formatter took *its*
    // column — 200 — where markdownlint-cli2 refuses to run at all. Reading a column out
    // of a file markdownlint would never reach is the failure the family-as-unit rule
    // exists to prevent.
    //
    // And the error cannot be sniffed: `readConfig` reports `ENOENT` and a bare `import()`
    // `ERR_MODULE_NOT_FOUND`, but under a bundler's loader the same missing module arrives
    // as "Failed to load url", with no code at all. So this `existsSync` is load-bearing
    // and not the redundant guard it looks like — it was removed once, on the reasoning
    // that every reader throws on a missing path, which was true only while absent and
    // broken meant the same thing here.
    if (!existsSync(path)) continue;
    // The reader is built here and not before the walk, because building it is the
    // expensive part: `markdownlint/promise` costs 74.8 ms to import and
    // `markdownlint-cli2/parsers` 12.8 ms, and awaiting them up front was 59 ms of a
    // 192 ms single-file run — paid by every tree that has no configuration at all.
    const read = await configReader();
    try {
      const loaded = /\.[cm]js$/.test(name) ? await loadModule(path) : await read.text(path);
      const config = (
        name.includes('-cli2') ? ((loaded as { config?: RuleConfig } | null)?.config ?? {}) : loaded
      ) as RuleConfig;
      // `extendConfig` is markdownlint's own chain folding, and it resolves an `extends`
      // naming an installed package — `@company/markdownlint-config`, the common shape —
      // where the hand-rolled `resolve(dirname(from), base)` it replaces could only do a
      // path, and answered `undefined` for the rest. A cyclic chain hangs, which is what
      // markdownlint itself does on one (measured): the behaviour is now uniform with the
      // authority rather than a second failure mode of our own.
      return { path, config: (await read.extend(config, path)) as RuleConfig };
    } catch (error) {
      // Present and unusable: the family is settled, and settled badly.
      return { path, config: {}, error: error as Error };
    }
  }
  return undefined;
}

/**
 * Walk up from `startDir` to the repository root for the configuration markdownlint would
 * use, so the command works from a subdirectory.
 *
 * A family that loads settles the question for its directory, whether or not it states a
 * column — see `CONFIGS` on why `||` makes the family the unit rather than the file. A
 * directory with no configuration at all hands the question to its parent.
 */
export async function configuredRules(startDir: string): Promise<Settled | undefined> {
  const start = resolve(startDir);
  const stop = searchRoot(start);
  for (let dir = start; ; dir = dirname(dir)) {
    for (const names of CONFIGS) {
      const found = await loadFamily(dir, names);
      if (!found) continue;
      if (found.error) {
        // The cause once per directory, because it is a parser dump and the refusal it
        // explains has to stay one line per file. `markdownlint` is what reports a broken
        // configuration properly; this says only what this tool could not read out of it.
        console.error(`sembr-format: cannot read ${found.path}: ${found.error.message}`);
        // **A refusal needs the authoritative reader.** Without the optional `markdownlint`
        // peer the fallback is `JSON.parse`, so a `.jsonc` with a comment — the shape this
        // package's README prescribes — fails for a reason about the reader and not the
        // file, and refusing on it refused every file in such a repository. Warn and let
        // the defaults stand, which is what the fallback is for.
        if (!(await configReader()).authoritative) return undefined;
        return { unreadable: found.path };
      }
      return { config: found.config, from: found.path };
    }
    if (dir === stop || dirname(dir) === dir) return undefined;
  }
}

/**
 * Everything this tool reads out of the repository's markdownlint configuration: the
 * column, the break doctrine, and the file that stated them. `undefined` when no
 * configuration up the tree settled the question.
 *
 * **One walk and one function because this is the seam that ships.** It was two —
 * `configuredCeiling` for the column, with `cli.ts` composing `configuredRules` plus
 * `ceilingOf` plus `styleOf` by hand — and so the twenty cases pinning JSONC and YAML
 * reading, family precedence, `extends` and the repository-root bound all exercised a
 * function no bin called, while `styleOf` had no unit test at all. The tested seam and the
 * shipped seam had come apart.
 *
 * Each field is independent: a configuration may state a doctrine and no column, or the
 * reverse, and the abbreviations are stated or not whatever the other two say.
 */
export async function configuredGeometry(startDir: string): Promise<Geometry | undefined> {
  const settled = await configuredRules(startDir);
  if (!settled) return undefined;
  // **A configuration that cannot be parsed settles nothing, and this is the tool that
  // writes.** It warned and then reflowed the tree at the default column — 100 where the
  // file asked for 60 — exit 0, where markdownlint refuses to run at all with that file.
  // Carried rather than thrown, like every other refusal: read once per directory,
  // reported once per file.
  if ('unreadable' in settled) return { unreadable: settled.unreadable };
  return {
    ceiling: ceilingOf(settled.config),
    style: styleOf(settled.config),
    abbreviations: abbreviationsOf(settled.config),
    spacing: spacingOf(settled.config),
    from: settled.from,
  };
}
