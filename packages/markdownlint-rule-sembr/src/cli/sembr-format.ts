#!/usr/bin/env node
/**
 * `sembr-format [options] file…` — reflow each file to semantic line breaks in place.
 *
 * A thin bin around `format`: read, reflow,
 * and write only when the rendered document is unchanged (SemBr rule 2).
 * Kept separate from the reflow so that module stays a pure,
 * importable pair of functions with no argv or I/O.
 *
 * The ceiling is the one number a caller usually has:
 * a column limit from a `markdownlint` MD013 or a house style.
 * It is the default width, because `wrap` hunts backwards from the width —
 * see `DEFAULTS` in the core's `geometry.ts`, which has the arithmetic —
 * and it is also the threshold the report counts against —
 * see `overLong` for why that count is close to MD013's and not the same.
 * `config.ts` says why the number is read rather than typed again.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { Options } from '@larriereguichet/sembr-core/geometry';
import { DEFAULTS } from '@larriereguichet/sembr-core/geometry';
import { isStyle, packsSentences, STYLES } from '@larriereguichet/sembr-core/styles';
import { render } from '../markdown/document.ts';
import { overLong, reflow } from '../markdown/reflow.ts';
import type { Geometry as ConfiguredGeometry } from '../markdownlint/config.ts';
import { columnOf, configuredGeometry } from '../markdownlint/config.ts';

/**
 * What one directory settles for this run: what the engine is told,
 * plus where the numbers came from and why the file may be refused.
 *
 * **`Options` and not `Settings`**, which is the point:
 * the abbreviations and the spacing are passed as stated or not at all,
 * because `reflow` reads silence as its own default and a `false` written here would turn a
 * configuration's silence into a decision.
 * Only the two numbers this bin always settles are required.
 */
type Geometry = Options & {
  ceiling: number;
  width: number;
  from?: string | undefined;
  refusal?: string | undefined;
};

const USAGE = `sembr-format [options] <file…>

Reflow Markdown files to semantic line breaks, in place.

  --ceiling <n>   column limit: the default width, and what the report counts
                  lines against (default: your MD013.line_length, else ${DEFAULTS.width})
  --width <n>     column a line aims at; below the ceiling for shorter lines
  --min-line <n>  shortest a wrapped line may be, at either end: the earliest a
                  break may fall, and the shortest remainder the stranded-tail
                  repair will accept (default ${DEFAULTS.minLine})
  --style <name>  break doctrine, also read from SEMBR003's own style setting:
                  one-sentence-per-line (default) or semantic-breaks-only
  --help          this text

A file is left untouched when the reflow would change the rendered document
(SemBr rule 2). The exit status is 1 if any file was skipped, 2 on a bad option.`;

/**
 * `parseArgs` hands back strings, and `Number('')` is `0` while `Number('12 lignes')` is `NaN`.
 * Either would pass silently: `length > NaN` is false for every line,
 * so the formatter would wrap nothing and still report success over a rewritten tree.
 * A bad value stops the run before the first write.
 *
 * What counts as a column is `columnOf`'s to say, in the module named after the concept,
 * so the flag and the configuration cannot come to disagree about it.
 */
function count<T extends number | undefined>(name: string, raw: unknown, fallback: T): number | T {
  if (raw === undefined) return fallback;
  const value = columnOf(Number(raw));
  if (value === undefined) {
    console.error(`sembr-format: --${name} wants a positive whole number, not "${raw}"`);
    process.exit(2);
  }
  return value;
}

const { values, positionals: files } = parse();

/** Strict on purpose: an unknown option, or one missing its value, is a typo in a
 * command about to rewrite files — so neither is read as "no files given". */
function parse() {
  try {
    return parseArgs({
      options: {
        ceiling: { type: 'string' },
        width: { type: 'string' },
        'min-line': { type: 'string' },
        style: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
      allowPositionals: true,
    });
  } catch (error) {
    console.error(`sembr-format: ${(error as Error).message}\n\n${USAGE}`);
    process.exit(2);
  }
}

if (values.help) {
  console.log(USAGE);
  process.exit(0);
}

// No file is a refusal, not a success. `for (const f of [])` exits 0 over nothing,
// which reads as "every file is clean" to a hook or a CI step — and that is how a
// `xargs` that passed no argument, or a glob that matched nothing, goes unnoticed.
if (files.length === 0) {
  console.error(`sembr-format: no file given\n\n${USAGE}`);
  process.exit(2);
}

// The flags are validated once, up front: a bad value there is a typo in a command about
// to rewrite files, and it cannot be any one file's fault.
const asked = {
  ceiling: count('ceiling', values.ceiling, undefined),
  width: count('width', values.width, undefined),
  minLine: count('min-line', values['min-line'], DEFAULTS.minLine),
  style: values.style,
};

// The doctrine decides what the output looks like, so a typo in it is not a value to
// shrug at — and unlike the numbers it has no safe reading to fall back on.
if (asked.style !== undefined && !isStyle(asked.style)) {
  console.error(`sembr-format: --style "${asked.style}" is not one of ${Object.values(STYLES).join(', ')}`);
  process.exit(2);
}

// A width the flags fully determine is the caller's doing, so a pair that disables the
// tool is a misuse: refused up front, before a single file is read. A width that comes
// from a configuration is that file's business instead, and handled per file below.
const flagWidth = asked.width ?? asked.ceiling;
if (flagWidth !== undefined && asked.minLine >= flagWidth) {
  console.error(
    `sembr-format: --min-line ${asked.minLine} leaves no room under a width of ${flagWidth}, so no
boundary could ever carry a break. Lower it, or raise the width.`,
  );
  process.exit(2);
}

/**
 * The geometry for one file: the flag wins,
 * then that file's directory's markdownlint configuration, then the default.
 *
 * **Resolved per file, not once for the working directory**,
 * because markdownlint resolves per file too:
 * `sembr-format docs/adr/*.md` run from the repository root must honour a
 * `docs/adr/.markdownlint.json`, or the formatter writes a column MD013 rejects —
 * the drift this reading exists to prevent, in the one layout where the two disagree.
 * Cached by directory, since a batch is usually one.
 */
const cache = new Map<string, Geometry>();
async function geometryFor(file: string): Promise<Geometry> {
  const dir = dirname(resolve(file));
  let geometry = cache.get(dir);
  if (geometry === undefined) {
    geometry = geometryIn(await configuredGeometry(dir));
    cache.set(dir, geometry);
    // **Warned on the miss, because the warning qualifies a geometry and not a file.**
    // Per file it printed four times over four files, and would print forty-two over the
    // `xargs -0 sembr-format` batch this tool is built for, drowning the per-file report
    // it exists to qualify. A refusal is the other way round — thrown below, once per
    // file, because each file is then skipped and named.
    warnIfNarrow(geometry);
  }
  // Thrown, not returned: the loop's own `catch` already prints `file: message` and counts
  // the file as skipped, so a second return shape made every caller test `.error` first
  // for byte-identical behaviour — and left this path, the only one a configuration can
  // reach, untested.
  if (geometry.refusal !== undefined) throw new Error(geometry.refusal);
  return geometry;
}

/**
 * The geometry the flags and one directory's configuration settle on,
 * with a refusal carried rather than thrown:
 * it is settled once per directory and reported once per file,
 * so the two cannot be the same statement.
 */
function geometryIn(settled: ConfiguredGeometry | undefined): Geometry {
  const configured = asked.ceiling === undefined ? settled?.ceiling : undefined;
  const ceiling = asked.ceiling ?? configured ?? DEFAULTS.width;
  const width = asked.width ?? ceiling;
  // The doctrine comes from the same configuration as the column, and for the same
  // reason: `SEMBR003` reads it there, so stating it on this command line as well would
  // let the formatter and the rule drift into obeying different doctrines.
  const style = asked.style ?? settled?.style ?? STYLES.SENTENCE_PER_LINE;
  // The provenance goes in the message because the reader this reaches is the one who
  // typed neither number: an MD013 stating 40 takes the default `minLine` of 30.
  //
  // **Each reading carries its own, because a configuration may state a doctrine and no
  // column, or the reverse.** Derived from the column, the style's refusal dropped the
  // file name in exactly the case where the reader has no other way to find it.
  const from = configured === undefined ? undefined : settled?.from;
  const styleFrom = asked.style === undefined && settled?.style !== undefined ? settled.from : undefined;
  return {
    ceiling,
    width,
    minLine: asked.minLine,
    // The doctrine's name stops here: the engine takes the geometric permission, so the
    // vocabulary stays beside the rule that declares it.
    packSentences: packsSentences(style),
    // Read, never typed: a flag would let one run disagree with `SEMBR003` about where a
    // sentence ends, which is the drift this reading exists to prevent. Unlike the column
    // and the doctrine, an abbreviation is a property of the document's language rather
    // than of the run, so there is nothing for a caller to override per invocation.
    abbreviations: settled?.abbreviations,
    // `false` only where the configuration says so; `reflow` reads silence as the default.
    spacing: settled?.spacing,
    from,
    refusal: refusalOf({ style, width, from, styleFrom, unreadable: settled?.unreadable }),
  };
}

/** ` (from <file>)`, or nothing when the value was typed rather than read. */
const said = (from: string | undefined) => (from === undefined ? '' : ` (from ${from})`);

/**
 * Why this geometry cannot be used, if it cannot.
 *
 * **A doctrine the configuration gets one letter wrong was read as the default**,
 * and this is the tool that *writes*:
 * `semantic-break-only` rewrote a whole tree one sentence per line, exit 0, nothing on stderr,
 * and the user's only warning arrived afterwards from `SEMBR003` — the rule,
 * on the same file, reporting the unknown style the formatter had already acted past.
 * `--style` was validated up front and this was not.
 *
 * `minLine` and the width are validated apart,
 * so nothing else stops a pair that disables the tool:
 * `latestCut` ends its scan as soon as the head falls below `minLine`,
 * so a `minLine` at or above the width means the hunt for a boundary never runs one iteration and
 * every break is the column's — silently, from a formatter whose whole purpose is the opposite.
 */
function refusalOf({
  style,
  width,
  from,
  styleFrom,
  unreadable,
}: {
  style: string | false;
  width: number;
  from: string | undefined;
  styleFrom: string | undefined;
  unreadable: string | undefined;
}): string | undefined {
  // The column and the doctrine are the only two things a configuration states that have
  // no safe default, so a caller who typed both has left nothing for the file to settle:
  // refusing then would be a refusal with no subject.
  if (unreadable !== undefined && (asked.ceiling === undefined || asked.style === undefined)) {
    return `${unreadable} cannot be parsed, so nothing settles the column or the doctrine`;
  }
  // Before `isStyle`, which would report it as a style named "false": the configuration
  // did not misspell a doctrine, it asked for none, and nothing here may pick one.
  if (style === false) {
    return `the break doctrine is turned off${said(styleFrom)}, so there is none to apply`;
  }
  if (!isStyle(style)) {
    const names = Object.values(STYLES).join(', ');
    return `style "${style}"${said(styleFrom)} is not one of ${names}`;
  }
  if (asked.minLine >= width) {
    return `--min-line ${asked.minLine} leaves no room under a width of ${width}${said(from)}`;
  }
  return undefined;
}

/**
 * Whether the room left to hunt a boundary in is narrow enough to be worth a word.
 * Silent when the geometry is refused outright: the two conditions overlap —
 * a `minLine` at or above the width is also more than half of it —
 * and a warning about a geometry nothing will use only buries the refusal.
 */
function warnIfNarrow({
  width,
  from,
  refusal,
}: {
  width: number;
  from?: string | undefined;
  refusal?: string | undefined;
}): void {
  if (refusal !== undefined || asked.minLine * 2 <= width) return;
  console.error(
    `sembr-format: warning — --min-line ${asked.minLine} against a width of ${width}${said(from)} leaves ${width - asked.minLine} columns to hunt for a boundary in.`,
  );
}

let skipped = 0;
for (const file of files) {
  // One file's failure — unreadable, unwritable, or a reflow that changes the
  // render — is counted and skipped, never fatal, so a batch (a pre-commit hook
  // over the changed files) always processes every file. The read is not the
  // only thing that can throw: format/render and the write are inside too.
  try {
    const geometry = await geometryFor(file);
    if (geometry.from) console.log(`${file}: ceiling ${geometry.ceiling}, from ${geometry.from}`);
    const source = readFileSync(file, 'utf8');
    const { text: formatted, prose } = reflow(source, geometry);
    if (render(formatted) !== render(source)) {
      console.error(`${file}: REFUSED — the render changes`);
      skipped++;
      continue;
    }
    if (formatted !== source) writeFileSync(file, formatted);
    console.log(
      `${file}: ${source.split('\n').length} → ${formatted.split('\n').length} lines, ` +
        `${overLong(formatted, prose, geometry.ceiling)} over ${geometry.ceiling}`,
    );
  } catch (error) {
    console.error(`${file}: ${(error as Error).message}`);
    skipped++;
  }
}
process.exit(skipped > 0 ? 1 : 0);
