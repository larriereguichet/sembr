import { readFileSync } from 'node:fs'
import { applyFixes } from 'markdownlint'
import { describe, expect, it } from 'vitest'
import { check, enforcing, fix } from './fixtures/rules'
// @ts-expect-error — plain ESM JavaScript, shipped as-is.
import { render } from './format.mjs'

const NBSP = ' '
const THIN_NBSP = ' '

// `render` — the document as the reader sees it, which no fix may change — is
// imported from the formatter so the rule tests and the shipped code agree on
// what "the rendered output" is.

describe('SEMBR001 — orphan punctuation', () => {
  it('reports a line opening on punctuation the previous one lost', async () => {
    expect(await check('SEMBR001', 'Une phrase coupée\n: trop tôt.')).toHaveLength(1)
  })

  it('leaves a line that opens on a word alone', async () => {
    expect(await check('SEMBR001', 'Une phrase coupée\nau bon endroit.')).toHaveLength(0)
  })

  it('ignores a code block indented inside a list item', async () => {
    // The reason these rules read micromark tokens rather than the raw lines:
    // an indented block inside a list is code, and a hand-rolled line scan
    // cannot tell it from a wrapped paragraph.
    const doc = ['- Une étape :', '', '      : pas de la prose', ''].join('\n')
    expect(await check('SEMBR001', doc)).toHaveLength(0)
  })
})

describe('SEMBR002 — non-breaking spaces', () => {
  it('reports an ordinary space before French punctuation, and fixes it', async () => {
    const doc = 'Deux règles : une ; et une autre !'
    expect(await check('SEMBR002', doc)).toHaveLength(3)
    expect(await fix('SEMBR002', doc)).toBe(
      `Deux règles${NBSP}: une${THIN_NBSP}; et une autre${THIN_NBSP}!`,
    )
  })

  it('fixes the space inside French quotation marks', async () => {
    expect(await fix('SEMBR002', 'Il a dit « oui » hier.')).toBe(
      `Il a dit «${NBSP}oui${NBSP}» hier.`,
    )
  })

  it('says nothing about a colon inside a code span', async () => {
    expect(await check('SEMBR002', 'La valeur `{ a : 1 }` est un objet.')).toHaveLength(0)
  })

  it('does not read the "!" of an image as punctuation', async () => {
    expect(await check('SEMBR002', 'Une capture ![écran](a.png) ici.')).toHaveLength(0)
  })

  it('leaves an English line alone', async () => {
    expect(await check('SEMBR002', 'Two rules: one, and another.')).toHaveLength(0)
  })
})

describe('SEMBR006 — a stray non-breaking space', () => {
  /**
   * The inverse of `SEMBR002`, and its complement: that rule reports an ordinary space
   * where French typography wants a non-breaking one, this one a non-breaking space where
   * nothing wants it. Invisible in the source, and a place the line cannot break — which
   * is a break decided by a character nobody can see.
   */
  it('reports one in the middle of a sentence and makes it ordinary', async () => {
    const doc = 'Deux\u00a0mots collés par une insécable que rien ne demande ici.'
    expect(await check('SEMBR006', doc)).toHaveLength(1)
    expect(await fix('SEMBR006', doc)).toBe(
      'Deux mots collés par une insécable que rien ne demande ici.',
    )
  })

  it('reports a thin one too, and the French spacing keeps both', async () => {
    expect(await check('SEMBR006', 'Deux\u202fmots, et rien de plus.')).toHaveLength(1)
    expect(await check('SEMBR006', 'Deux règles\u00a0: une\u202f; et une autre !')).toHaveLength(0)
    // The space *before* an opening guillemet is an ordinary word space: the mark binds
    // to the word after it, which is why `SEMBR002` only ever fixes the one that follows.
    expect(await check('SEMBR006', 'Il a dit «\u00a0oui\u00a0» hier soir.')).toHaveLength(0)
    expect(await check('SEMBR006', 'Il a dit\u00a0« oui » hier soir.')).toHaveLength(1)
  })

  it('leaves one inside a code span alone, where it is a literal', async () => {
    expect(await check('SEMBR006', 'La valeur `a\u00a0b` est littérale.')).toHaveLength(0)
  })

  it('is one of the enforcing rules, so the switch they share turns it on', async () => {
    const reported = await enforcing('Deux\u00a0mots collés par une insécable, et la suite.')
    expect(reported.map((e) => e.ruleNames[0])).toContain('SEMBR006')
  })
})

describe('SEMBR003 — one sentence per line', () => {
  it('reports a sentence ending mid-line and breaks it', async () => {
    const doc = 'La première. La seconde.'
    expect(await check('SEMBR003', doc)).toHaveLength(1)
    expect(await fix('SEMBR003', doc)).toBe('La première.\nLa seconde.')
  })

  it('repeats the list marker width so the break stays inside the item', async () => {
    expect(await fix('SEMBR003', '- La première. La seconde.')).toBe(
      '- La première.\n  La seconde.',
    )
  })

  it('knows an abbreviation is not the end of a sentence', async () => {
    expect(await check('SEMBR003', 'Voir e.g. la version 0.2.0. Elle commande.')).toHaveLength(1)
  })

  it('takes extra abbreviations from the configuration', async () => {
    // `chap.` is not in the default list, so `chap. Trois` splits — until the
    // configuration adds it.
    const doc = 'Voir chap. Trois du manuel pour la suite.'
    expect(await check('SEMBR003', doc)).toHaveLength(1)
    expect(await check('SEMBR003', doc, { abbreviations: ['chap.'] })).toHaveLength(0)
  })

  it('does not split a default abbreviation before a capitalised word', async () => {
    // `sentence-splitter` ends a sentence at `cf.` when a capital follows, taking
    // the proper noun for a new sentence. A known abbreviation stitches it back,
    // and `cf.` is one by default — so with no configuration the rule and the
    // formatter (which keeps them together) agree.
    const doc = 'Servi par Caddy, cf. ADR-0065 pour le détail.'
    expect(await check('SEMBR003', doc)).toHaveLength(0)
  })

  it('still sees a real sentence end that precedes an abbreviation tail', async () => {
    const doc = 'Le transcode est servi. cf. ADR-0065 pour le détail.'
    expect(await check('SEMBR003', doc)).toHaveLength(1)
  })

  it('does not swallow a French break at an English abbreviation look-alike', async () => {
    // `No.` and friends are in sentence-splitter's default English list but not
    // ours: a French sentence ending on such a token before a capital is a real
    // break, not an abbreviation.
    const doc = 'On garde le paragraphe No. Cela arrive de temps en temps.'
    expect(await check('SEMBR003', doc)).toHaveLength(1)
  })

  it('leaves a heading alone: it is one unit whatever it contains', async () => {
    expect(await check('SEMBR003', '# Un titre. Avec deux phrases.')).toHaveLength(0)
  })

  it('says nothing about a full stop inside a link destination', async () => {
    expect(
      await check('SEMBR003', 'Voir [la page](https://x.example/a.b c.d) pour la suite.'),
    ).toHaveLength(0)
  })

  it('keeps a French-spaced mark riding on a closer inside one sentence', async () => {
    // `« … » !` sets a space before the `!`; the closer run must swallow it, or
    // the stranded `!` reads as a boundary and the single sentence is falsely
    // split.
    expect(
      await check('SEMBR003', 'Un aparté (voir « ça » !) puis la suite continue ici.'),
    ).toHaveLength(0)
  })
})

describe('SEMBR004 — split code span', () => {
  it('reports a code span that continues on the next line', async () => {
    expect(await check('SEMBR004', 'Appeler `maFonction(\nargument)` ici.')).toHaveLength(1)
  })

  it('reports a double-backtick span too', async () => {
    // A backtick count cannot see this one, which is why the rule reads tokens.
    expect(await check('SEMBR004', 'Appeler ``a`b\nc`` ici.')).toHaveLength(1)
  })

  it('leaves a fenced block alone', async () => {
    expect(await check('SEMBR004', '```js\nconst a = 1\n```')).toHaveLength(0)
  })
})

describe('corpus', () => {
  // Prose written before the rules existed, by someone not thinking about them:
  // invented examples agree with the rule that produced them, real text does not.
  //
  // One language per file, which is what makes an *absence* assertable: a single
  // mixed document can say where a rule fires, never where it must not.
  const english = readFileSync(new URL('./fixtures/corpus.md', import.meta.url), 'utf8')
  const french = readFileSync(new URL('./fixtures/corpus.fr.md', import.meta.url), 'utf8')
  /** Named, because a loop over both reports a failing test and not a failing fixture. */
  const both: [string, string][] = [
    ['corpus.md', english],
    ['corpus.fr.md', french],
  ]

  it('reports the French spacing, and only where it is missing', async () => {
    const errors = await check('SEMBR002', french)
    // The colon mid-sentence, the list's lead-in, and the two list semicolons —
    // and nothing from the table, the code block, the code span or the image,
    // which all carry a space before one of the same marks.
    expect(errors.map((error) => error.lineNumber)).toEqual([20, 23, 25, 26])
  })

  it('has nothing to say about an English document', async () => {
    // The rule's premise: an ordinary space before `;` or `:` is a mistake in
    // French and does not occur in English prose, which is why one rule serves
    // both languages. The English half is a file of its own so that this can be
    // a test.
    expect(await check('SEMBR002', english)).toHaveLength(0)
  })

  it('sees every sentence that ends mid-line, and no heading', async () => {
    const lines = async (corpus: string) =>
      (await check('SEMBR003', corpus)).map((error) => error.lineNumber)
    // Not the clause semicolons — `it's cheap; retrofitted`, `another way**; it
    // fails` — which end a clause and not a sentence; not the table row in the
    // French file, whose `!` would read as a sentence end.
    expect(await lines(english)).toEqual([20, 21, 24])
    expect(await lines(french)).toEqual([20])
  })

  it.each(both)('finds nothing to say about the breaks in %s', async (_name, corpus) => {
    expect(await check('SEMBR001', corpus)).toHaveLength(0)
    expect(await check('SEMBR004', corpus)).toHaveLength(0)
  })

  it.each(both)(
    "leaves %s's rendered output untouched — the only MUST NOT",
    async (_name, corpus) => {
      // SemBr 1.0, rule 2: "A semantic line break MUST NOT alter the final
      // rendered output of the document." Both fixable rules are checked against
      // the renderer rather than against a reading of the code.
      const fixed = applyFixes(corpus, [
        ...(await check('SEMBR002', corpus)),
        ...(await check('SEMBR003', corpus)),
      ])
      expect(fixed).not.toBe(corpus)
      expect(render(fixed)).toBe(render(corpus))
    },
  )
})

describe('SEMBR003 — the per-line/whole-block seam', () => {
  it('is stricter on hand-written multi-line emphasis by design', async () => {
    // Lockstep is on FORMATTER output: the formatter never breaks inside an
    // emphasis span. When a human wraps one across lines, the span is unclosed on
    // line 1, so the shared splitter cannot see it there and the rule flags the
    // mid-line end. Pinned so nobody "relaxes" the rule to match the formatter.
    expect(await check('SEMBR003', '**Deux phrases. Ici\nsuite** ok.')).toHaveLength(1)
    // The same content on one line — the span closed — is not flagged.
    expect(await check('SEMBR003', '**Deux phrases. Ici** puis une suite.')).toHaveLength(0)
  })

  it('reads a masked code span inside emphasis as a word (FILLER stays a word char)', async () => {
    // sentencesOf runs micromark on the text the rule masks — a code span becomes
    // a run of word-char 'x'. A boundary inside a strong span that also holds a
    // code span must still count as inside, so the rule does not flag it. If
    // FILLER ever became punctuation or space, this would break.
    const doc = 'La règle **tient `même. ici` toujours** dans un cas précis.'
    expect(await check('SEMBR003', doc)).toHaveLength(0)
  })
})

/**
 * One rule with a `style`, which is markdownlint's own answer to two legitimate
 * conventions on one subject — `MD003 heading-style`, `MD004 ul-style`,
 * `MD048 code-fence-style`, each reading `params.config.style`. Measured on the 49
 * built-in rules: no variant form, no competing pair, and nine numbers retired because a
 * superseded rule is deleted rather than kept beside its successor.
 */
describe('SEMBR003 — the break style', () => {
  it('answers to all three of its names as a configuration key', async () => {
    const doc = '# T\n\nUne phrase. Une autre.\n'
    for (const key of ['SEMBR003', 'sembr-break-style', 'sembr-one-sentence-per-line']) {
      expect(await check(key, doc), key).toHaveLength(1)
    }
  })

  /**
   * **The seam that was a coincidence.** A setext heading is prose to a negative
   * "everything but code and tables" filter and a heading to micromark, so subtracting
   * `atxHeading` by hand reported a line `sembr-format` will never reflow: the rule asked
   * for a break the formatter could not make, and `--fix` was the only way out. Asking
   * micromark for `paragraph` gives exactly the set the formatter touches.
   */
  it('leaves a setext heading alone, as the formatter does', async () => {
    const doc = 'Une phrase. Une autre.\n====\n\nUn para. Et une suite.\n'
    const errors = await check('SEMBR003', doc)
    expect(errors.map((e) => e.lineNumber)).toEqual([4])
  })

  /** The spec's item 4 is the default, so a configuration that says nothing is conformant. */
  it('enforces one sentence per line when no style is given', async () => {
    expect(await check('SEMBR003', '# T\n\nUne phrase. Une autre.\n')).toHaveLength(1)
    expect(
      await check('SEMBR003', '# T\n\nUne phrase. Une autre.\n', {
        style: 'one-sentence-per-line',
      }),
    ).toHaveLength(1)
  })

  /**
   * A typo in the style decides how a whole tree gets written, so it is reported rather
   * than silently read as the default — the safe direction for a value nothing else
   * validates.
   */
  it('reports an unknown style instead of falling back to the default', async () => {
    const errors = await check('SEMBR003', '# T\n\nUne phrase seule.\n', { style: 'sentences' })
    expect(errors).toHaveLength(1)
    expect(errors[0].errorDetail).toContain('Unknown style "sentences"')
  })

  /**
   * Under the second doctrine this rule **stands aside**, and that is the design rather
   * than a gap: judging whether a break had something better to take needs the column,
   * and a rule sees only its own config entry — measured, it cannot read
   * `MD013.line_length`. `sembr-format` can, so there the formatter is the enforcement.
   *
   * The cost is that nothing lints the breaks then, so a hand-edited document drifts
   * until someone reruns the formatter.
   */
  it('accepts two sentences on a line under semantic-breaks-only', async () => {
    const doc = '# T\n\nUne phrase. Une autre.\n'
    expect(await check('SEMBR003', doc)).toHaveLength(1)
    expect(await check('SEMBR003', doc, { style: 'semantic-breaks-only' })).toHaveLength(0)
  })

  /** Asking for the gate as well is asking for a check that is not written. */
  it('refuses a line_length under that style rather than implying it gates', async () => {
    const errors = await check('SEMBR003', '# T\n\nUne phrase. Une autre.\n', {
      style: 'semantic-breaks-only',
      line_length: 120,
    })
    expect(errors).toHaveLength(1)
    expect(errors[0].errorDetail).toContain('does not gate yet')
  })
})

/**
 * The half `SEMBR003` cannot see. It reads where a sentence *starts*, so a line ending
 * mid-clause is invisible to it — and over this package's own corpus the two are
 * different quantities: 432 mid-line sentence starts against 843 function-word endings,
 * falling to 0 and 48 after a reflow, measured at a width of 120.
 */
describe('SEMBR005 — the function-word tell', () => {
  it('flags a line ending on an article, a preposition or a conjunction', async () => {
    for (const word of ['the', 'and', 'of', 'le', 'et', 'pour']) {
      const doc = `# T\n\nUne ligne qui finit sur ${word}\nla suite de la phrase.\n`
      expect(await check('SEMBR005', doc), word).toHaveLength(1)
    }
  })

  /** Punctuation makes it a boundary, which is the exemption `STYLE-GUIDE.md` names. */
  it('exempts a function word that punctuation closes', async () => {
    expect(await check('SEMBR005', '# T\n\nUne ligne qui finit sur le,\nla suite ici.\n')).toEqual(
      [],
    )
  })

  /** A paragraph's last line ends because the paragraph does, not because a column chose. */
  it('exempts the last line of a paragraph', async () => {
    expect(await check('SEMBR005', '# T\n\nUne ligne qui finit sur the\n')).toEqual([])
  })

  /**
   * A hard line break is the author's break, not the column's — and `format` keeps it, so
   * the report could never be cleared by a reflow. Permanent, and inflating the one number
   * the rule exists to produce.
   */
  it('exempts a line a hard break ends', async () => {
    expect(
      await check('SEMBR005', '# T\n\nUne ligne qui finit sur the  \nla suite ici.\n'),
    ).toEqual([])
    expect(
      await check('SEMBR005', '# T\n\nUne ligne qui finit sur the\\\nla suite ici.\n'),
    ).toEqual([])
  })

  /**
   * Emphasis is prose — `MASKED_SPANS` carries neither `emphasis` nor `strong`, a sentence
   * being able to end inside one — so the word was always there and the tell was missed for
   * want of stripping the markers off it. Three lines over a 42-document corpus, against
   * 843: small, and a measure that misses silently is not.
   */
  it('sees a function word emphasis surrounds', async () => {
    expect(
      await check('SEMBR005', '# T\n\nThe external block first in the DOM *and*\nthen the rest.\n'),
    ).toHaveLength(1)
  })

  /**
   * A code span is a technical token, not the English word it spells — so the markers that
   * come off are emphasis's, and a backtick stays on.
   */
  it('leaves a code span alone', async () => {
    expect(await check('SEMBR005', '# T\n\nThe flag to pass is `the`\nthen the rest.\n')).toEqual(
      [],
    )
  })

  it('reads nothing outside a paragraph', async () => {
    const doc =
      '# Un titre qui finit sur the\n\n```\nune ligne de code and\n```\n\n| a | the |\n| - | - |\n'
    expect(await check('SEMBR005', doc)).toEqual([])
  })

  it('takes extra words for a third language', async () => {
    const doc = '# T\n\nEine Zeile endet auf der\ndie Fortsetzung hier.\n'
    expect(await check('SEMBR005', doc)).toEqual([])
    expect(await check('SEMBR005', doc, { function_words: ['der'] })).toHaveLength(1)
  })

  /**
   * It cannot be a gate, and this is why: `wrap`'s last resort emits one on purpose, when
   * a sentence holds no internal punctuation and the ceiling is in the way. So it carries
   * `sembr-measure` and not `sembr`, the switch the enforcing rules share — and giving it
   * that switch turned three lockstep tests red at once.
   */
  it('is off under the switch the enforcing rules share', async () => {
    const doc = '# T\n\nUne ligne qui finit sur the\nla suite de la phrase.\n'
    const reported = await enforcing(doc)
    expect(reported.filter((e) => e.ruleNames[0] === 'SEMBR005')).toEqual([])
    expect(await check('SEMBR005', doc)).toHaveLength(1)
  })
})
