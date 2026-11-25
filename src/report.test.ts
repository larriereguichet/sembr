import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lint } from 'markdownlint/promise'
import { describe, expect, it } from 'vitest'
// @ts-expect-error — plain ESM JavaScript, shipped as-is.
import rules from './index.mjs'
// @ts-expect-error — plain ESM JavaScript, shipped as-is.
import { report } from './report.mjs'

/** A directory holding the given files, named by path relative to it. */
function withFiles(files: Record<string, string>): { dir: string; paths: string[] } {
  const dir = mkdtempSync(join(tmpdir(), 'sembr-report-'))
  const paths = Object.entries(files).map(([name, content]) => {
    const path = join(dir, name)
    writeFileSync(path, content)
    return path
  })
  return { dir, paths }
}

const MID_LINE = '# T\n\nUne phrase. Une autre sur la même ligne.\n'
const ORPHAN = '# T\n\nUne phrase coupée\n: trop tôt.\n'
const CLEAN = '# T\n\nUne seule phrase.\n'

describe('report', () => {
  it('counts each rule separately, per file', async () => {
    const { paths } = withFiles({ 'a.md': MID_LINE, 'b.md': ORPHAN })
    const found = await report(paths)

    expect(found.totals).toEqual({ SEMBR003: 1, SEMBR001: 1 })
    expect(found.total).toBe(2)
    expect(found.files.map((f: { counts: unknown }) => f.counts)).toEqual([
      { SEMBR003: 1 },
      { SEMBR001: 1 },
    ])
  })

  it('leaves a clean file out of the per-file list', async () => {
    const { paths } = withFiles({ 'clean.md': CLEAN })
    const found = await report(paths)

    expect(found.files).toEqual([])
    expect(found.total).toBe(0)
  })

  /**
   * The reason this lives in the package at all. A consumer who turns a rule off
   * cannot measure its own gap: `markdownlint-cli2` merges the directory's
   * configuration into whatever `--config` passes, and the `false` wins. Reading
   * the rules through the library instead is what makes the number obtainable.
   */
  it('counts a rule the directory configuration disables', async () => {
    const { paths } = withFiles({
      'doc.md': MID_LINE,
      '.markdownlint-cli2.jsonc': '{ "config": { "SEMBR003": false } }',
    })
    const found = await report([paths[0] as string])

    expect(found.totals).toEqual({ SEMBR003: 1 })
  })

  it('reports exactly what the rule itself reports', async () => {
    const { paths } = withFiles({ 'doc.md': MID_LINE })
    const direct = await lint({
      strings: { doc: MID_LINE },
      customRules: rules,
      config: { default: false, SEMBR003: true },
    })

    expect((await report(paths)).totals.SEMBR003).toBe(direct.doc?.length)
  })
})

/**
 * A document that disables the rule inside itself.
 *
 * `lint()` takes no configuration from the filesystem, which is what the module exists for,
 * but it honours configuration written in the document — `markdownlint-configure-file`,
 * `markdownlint-disable`, `markdownlint-disable-line`. A repository that turned a rule off
 * at the top of a file would read the same zero the CLI gives it, under a tool whose whole
 * claim is that it answers past the configuration.
 */
describe('report, past an inline directive', () => {
  const OFFENDING = 'Une phrase. Une autre sur la même ligne.\n'

  it('counts a rule a configure-file comment disables', async () => {
    const { paths } = withFiles({
      'doc.md': `<!-- markdownlint-configure-file { "SEMBR003": false } -->\n\n# T\n\n${OFFENDING}`,
    })
    expect((await report(paths)).totals).toEqual({ SEMBR003: 1 })
  })

  it('counts a rule a disable comment turns off for the rest of the file', async () => {
    const { paths } = withFiles({
      'doc.md': `# T\n\n<!-- markdownlint-disable SEMBR003 -->\n\n${OFFENDING}`,
    })
    expect((await report(paths)).totals).toEqual({ SEMBR003: 1 })
  })

  it('counts a line its own trailing comment disables', async () => {
    const { paths } = withFiles({
      'doc.md': `# T\n\nUne phrase. Une autre. <!-- markdownlint-disable-line -->\n`,
    })
    expect((await report(paths)).totals).toEqual({ SEMBR003: 1 })
  })
})

/**
 * A report is read next to the last one, so two runs over one list have to answer alike.
 *
 * `lint()` reads the files concurrently and keys its answer in completion order: asserting
 * the result object's own order failed one run in three on two files, which is how this was
 * found. The rows follow the argument list instead.
 */
describe('report, as a stable document', () => {
  const MANY = Object.fromEntries(
    ['d.md', 'c.md', 'b.md', 'a.md'].map((name) => [name, '# T\n\nUne phrase. Une autre.\n']),
  )

  it('returns the rows in the order they were asked for, every time', async () => {
    const { paths } = withFiles(MANY)
    for (let run = 0; run < 12; run++) {
      const found = await report(paths)
      expect(found.files.map((f: { file: string }) => f.file)).toEqual(paths)
    }
  })

  it('counts a path given twice once, and says so in the denominator', async () => {
    const { paths } = withFiles({ 'doc.md': '# T\n\nUne phrase. Une autre.\n' })
    const twice = await report([paths[0] as string, paths[0] as string])

    expect(twice.checked).toBe(1)
    expect(twice.files).toHaveLength(1)
    expect(twice.totals).toEqual({ SEMBR003: 1 })
  })

  it('counts a clean file in the denominator and not in the rows', async () => {
    const { paths } = withFiles({ 'clean.md': '# T\n\nUne seule phrase.\n' })
    const found = await report(paths)

    expect(found.checked).toBe(1)
    expect(found.files).toEqual([])
  })
})
