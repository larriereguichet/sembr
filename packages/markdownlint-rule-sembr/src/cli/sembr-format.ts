#!/usr/bin/env node
/**
 * `sembr-format [options] file…` reflows each file to semantic line breaks, in place.
 *
 * It reads a file, reflows it,
 * and writes only when the rendered document is unchanged (SemBr rule 2).
 * The reflow itself is `../markdown/reflow.ts`, which has no argv and no I/O.
 *
 * The ceiling is a column limit, from a `markdownlint` MD013 or a house style.
 * It is the default width, and the threshold the report counts lines against.
 *
 * - `DEFAULTS` in the core's `geometry.ts` explains how `wrap` uses the width.
 * - `overLong` says why the count is close to MD013's and not the same.
 * - `../markdownlint/config.ts` says why the limit is read from the configuration.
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
import { configuredGeometry, ignoredBy } from '../markdownlint/config.ts';
import { columnOf } from '../markdownlint/parameters.ts';

/**
 * What one directory settles for a run: the options the engine receives,
 * where the numbers came from, and why the file may be refused.
 *
 * It extends `Options` and not `Settings`.
 * The abbreviations and the spacing are passed as stated or left `undefined`,
 * because `reflow` reads `undefined` as its own default.
 * A `false` written here would turn a configuration's silence into a decision.
 * Only `ceiling` and `width` are required, because this bin always settles them.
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
  --short-sentence <n>
                  under semantic-breaks-only, the longest sentence that may
                  share a line (default: SEMBR003's short_sentence, else any)
  --help          this text

A file is left untouched when the reflow would change the rendered document
(SemBr rule 2). The exit status is 1 if any file was skipped, 2 on a bad option.`;

/**
 * Reads a column flag, and stops the run on a bad value before the first write.
 *
 * `parseArgs` returns strings.
 * `Number('')` is `0` and `Number('12 lignes')` is `NaN`.
 * Either would pass silently: `length > NaN` is false for every line,
 * so the formatter would wrap nothing and still report success.
 *
 * `columnOf` decides what counts as a column,
 * so the flag and the configuration cannot disagree about it.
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

/**
 * Parses the command line strictly.
 * An unknown option, or one missing its value, is a typo in a command about to rewrite files.
 * Neither is read as "no files given".
 */
function parse() {
  try {
    return parseArgs({
      options: {
        ceiling: { type: 'string' },
        width: { type: 'string' },
        'min-line': { type: 'string' },
        style: { type: 'string' },
        'short-sentence': { type: 'string' },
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

// No file is an error. A loop over nothing would exit 0,
// which a hook or a CI step reads as "every file is clean".
// An `xargs` that passed no argument, or a glob that matched nothing, would go unnoticed.
if (files.length === 0) {
  console.error(`sembr-format: no file given\n\n${USAGE}`);
  process.exit(2);
}

// The flags are validated once, before any file is read: a bad value is no single file's fault.
const asked = {
  ceiling: count('ceiling', values.ceiling, undefined),
  width: count('width', values.width, undefined),
  minLine: count('min-line', values['min-line'], DEFAULTS.minLine),
  style: values.style,
  shortSentence: count('short-sentence', values['short-sentence'], undefined),
};

// The doctrine decides what the output looks like, and a misspelt one has no safe fallback.
if (asked.style !== undefined && !isStyle(asked.style)) {
  console.error(`sembr-format: --style "${asked.style}" is not one of ${Object.values(STYLES).join(', ')}`);
  process.exit(2);
}

// When the flags alone determine the width, a `--min-line` at or above it is a misuse.
// It is refused here, before any file is read.
// A width that comes from a configuration is checked per file, in `refusalOf`.
const flagWidth = asked.width ?? asked.ceiling;
if (flagWidth !== undefined && asked.minLine >= flagWidth) {
  console.error(
    `sembr-format: --min-line ${asked.minLine} leaves no room under a width of ${flagWidth}, so no
boundary could ever carry a break. Lower it, or raise the width.`,
  );
  process.exit(2);
}

/** The geometries already settled, by directory. A batch is usually one directory. */
const cache = new Map<string, Geometry>();

/**
 * Returns the geometry for one file.
 * A flag wins, then the markdownlint configuration of the file's directory, then the default.
 *
 * It is resolved per file because markdownlint resolves per file too.
 * `sembr-format docs/adr/*.md`, run from the repository root,
 * must honour a `docs/adr/.markdownlint.json`.
 * Otherwise the formatter writes a column that MD013 rejects.
 */
async function geometryFor(file: string): Promise<Geometry> {
  const dir = dirname(resolve(file));
  let geometry = cache.get(dir);
  if (geometry === undefined) {
    geometry = geometryIn(await configuredGeometry(dir));
    cache.set(dir, geometry);
    // Warned once per directory: the warning is about a geometry, not about a file.
    // A refusal is thrown once per file instead, because each file is then skipped and named.
    warnIfNarrow(geometry);
  }
  // Thrown, not returned: the file loop's `catch` prints `file: message`
  // and counts the file as skipped.
  if (geometry.refusal !== undefined) throw new Error(geometry.refusal);
  return geometry;
}

/**
 * Settles the geometry from the flags and one directory's configuration.
 *
 * A refusal is carried in the result, not thrown: the geometry is settled once per directory,
 * and the refusal is reported once per file.
 */
function geometryIn(settled: ConfiguredGeometry | undefined): Geometry {
  const configured = asked.ceiling === undefined ? settled?.ceiling : undefined;
  const ceiling = asked.ceiling ?? configured ?? DEFAULTS.width;
  const width = asked.width ?? ceiling;
  // Without a flag, the doctrine comes from the configuration, where `SEMBR003` reads it.
  // The formatter and the rule then obey the same doctrine.
  const style = asked.style ?? settled?.style ?? STYLES.SENTENCE_PER_LINE;
  // Each value names its own source,
  // because a configuration may state a doctrine and no column, or the reverse.
  // The source goes in the refusal message, for a reader who typed neither number:
  // an MD013 stating 40 meets the default `minLine` of 30.
  const from = configured === undefined ? undefined : settled?.from;
  const styleFrom = asked.style === undefined && settled?.style !== undefined ? settled.from : undefined;
  return {
    ceiling,
    width,
    minLine: asked.minLine,
    // The engine takes the geometric permission, not the doctrine's name.
    packSentences: packsSentences(style),
    shortSentence: asked.shortSentence ?? settled?.shortSentence,
    // Read from the configuration, never from a flag.
    // A flag would let one run disagree with `SEMBR003` about where a sentence ends.
    // An abbreviation belongs to the document's language, not to one run.
    abbreviations: settled?.abbreviations,
    // `false` only where the configuration says so. `reflow` reads `undefined` as the default.
    spacing: settled?.spacing,
    from,
    refusal: refusalOf({ style, width, from, styleFrom, unreadable: settled?.unreadable }),
  };
}

/** Returns ` (from <file>)`, or nothing when the value was typed and not read. */
const said = (from: string | undefined) => (from === undefined ? '' : ` (from ${from})`);

/**
 * Returns why this geometry cannot be used, or `undefined` when it can.
 *
 * An unknown style in the configuration is refused, never read as the default.
 * This is the tool that writes: read as the default,
 * `semantic-break-only` would rewrite a whole tree one sentence per line and exit 0.
 *
 * A `minLine` at or above the width is refused too.
 * `latestCut` ends its scan as soon as the head falls below `minLine`,
 * so the hunt for a boundary would never run and the column would choose every break.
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
  // The column and the doctrine are the only two values a configuration states
  // that have no safe default. A caller who typed both needs nothing from the file,
  // so an unreadable configuration is refused only when one of them is missing.
  if (unreadable !== undefined && (asked.ceiling === undefined || asked.style === undefined)) {
    return `${unreadable} cannot be parsed, so nothing settles the column or the doctrine`;
  }
  // Checked before `isStyle`, which would report a style named "false".
  // The configuration turned the doctrine off, and nothing here may pick one.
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
 * Warns when `minLine` is more than half the width,
 * which leaves little room to hunt for a boundary.
 *
 * It stays silent when the geometry is refused.
 * A `minLine` at or above the width is also more than half of it,
 * and a second message would bury the refusal.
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
// A file markdownlint does not lint is not this tool's either.
// It is skipped with a note and fails nothing, so a hook may pass every staged file.
const ignored = await ignoredBy(files);

for (const file of files) {
  const by = ignored.get(file);
  if (by !== undefined) {
    console.error(`${file}: ignored by ${by}`);
    continue;
  }
  // A failure on one file is counted and skipped, never fatal,
  // so a batch such as a pre-commit hook always processes every file.
  // The `try` covers the read, the reflow, the render and the write.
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
