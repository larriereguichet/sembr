import { readFileSync } from 'node:fs';
import { DEFAULTS } from '@larriereguichet/sembr-core/geometry';
import { describe, expect, it } from 'vitest';
import { check, enforcing, fix, tally } from './fixtures/rules.ts';
import { render } from './markdown/document.ts';
import { format } from './markdown/reflow.ts';

/** The package default, and the ceiling a 120-column repository sets. */
const CEILINGS = [100, 120];

/**
 * The lines a ceiling and `minLine` apply to: prose, which a blank line and a heading are not.
 * One definition, because the two reference texts measure the same claim — stated twice,
 * a fixture growing a construct the filter must skip would silently leave the two measuring
 * different sets, both green.
 */
const prose = (text: string) => text.split('\n').filter((line: string) => line.trim() !== '' && !line.startsWith('#'));

/** Every reflow must leave the rendered document identical (SemBr rule 2). */
const stable = (source: string) => {
  const out = format(source);
  expect(render(out)).toBe(render(source));
  return out;
};

/** The lockstep contract: what the formatter emits, the rules accept. */
const lockstep = async (source: string) => {
  const out = stable(source);
  expect(await enforcing(out)).toHaveLength(0);
  return out;
};

describe('format — reflow to semantic line breaks', () => {
  it('breaks after a sentence and unwraps the old fill', async () => {
    expect(await lockstep('Une phrase. Une deuxième phrase courte.')).toBe('Une phrase.\nUne deuxième phrase courte.');
  });

  it('leaves YAML front matter untouched, reflows the body', async () => {
    const out = await lockstep('---\nname: x\ntitle: y\n---\n\nUne phrase. Une autre.');
    expect(out.startsWith('---\nname: x\ntitle: y\n---\n')).toBe(true);
    expect(out).toContain('Une phrase.\nUne autre.');
  });

  it('reflows a body between a thematic break and a later one', async () => {
    // Leading `---` + a blank line is a rule, not front matter: the block must
    // still break into sentences.
    expect(await lockstep('---\n\nChapitre un. Du texte ici.\n\n---\n\nChapitre deux. Encore.')).toContain(
      'Chapitre un.\nDu texte ici.',
    );
  });

  it('never opens a line on French clitic or closing punctuation', async () => {
    const long =
      'Un début assez long pour forcer un repli quelque part au milieu de la ligne' +
      ' entière ( oui ) ; une suite tout aussi longue derrière le point-virgule ici.';
    for (const line of (await lockstep(long)).split('\n')) {
      expect(line.trimStart()).not.toMatch(/^[;:!?»,)]/);
    }
  });

  it('keeps a bold question whole and renders it as emphasis', async () => {
    const out = await lockstep('**Qui possède le port ?** La couture k8s tranche la question.');
    expect(render(out)).toContain('<strong>Qui possède le port ?</strong>');
  });

  it('closes an underscore span opened before an internal question mark', async () => {
    const out = await lockstep('_Qui possède le port ?_ La couture k8s tranche la question ici.');
    expect(render(out)).toContain('<em>Qui possède le port ?</em>');
  });

  it('starts a fresh bold sentence on its own line', async () => {
    const out = await lockstep('IPv4 fixe (relevé 2026-08). **Pas de CGNAT** : ports 0-65535 ouverts vraiment.');
    expect(out).toMatch(/\n\*\*Pas de CGNAT\*\*/);
  });

  it('does not glue two sentences around a literal asterisk', async () => {
    const out = await lockstep('Un calcul 5 * 3 fait quinze. Ensuite une autre phrase distincte.');
    expect(out).toMatch(/quinze\.\nEnsuite/);
  });

  it('escapes a leading bullet marker so it stays prose, not a list', async () => {
    const out = await lockstep('Design-first et revue. + 2FA vérifiée sur les six applications.');
    expect(out).toMatch(/\n\\\+ 2FA/);
    expect(render(out)).not.toContain('<ul>');
  });

  it('escapes a leading heading run, not only a single hash', async () => {
    const out = await lockstep('Voir la documentation complète ici. ## Titre reste de la prose.');
    expect(render(out)).not.toContain('<h2>');
  });

  it('keeps a numbered clause off the start of a line, without escaping', async () => {
    // `d'étape 1.` must not wrap so `1.` opens a line (an ordered list) — and it
    // is glued, not escaped: `1\.` would read as its own sentence to SEMBR003.
    const out = await lockstep(
      'Le cross-mapping artificiel du test se règle à l’étape 1. Ensuite une autre ' +
        'phrase bien distincte vient conclure le paragraphe proprement.',
    );
    expect(out).not.toContain('\\1');
    expect(render(out)).not.toContain('<ol>');
  });

  it('keeps an abbreviation before a proper noun on one line, default config', async () => {
    // `cf. ADR-0065` must not split — and with no per-test abbreviations, proving
    // the formatter and the rule share the same default list.
    const out = await lockstep('Le transcode est servi par Caddy, cf. ADR-0065 pour le détail.');
    expect(out).not.toMatch(/cf\.\s*$/m);
  });

  it('pulls a closing » back onto the sentence it closes', async () => {
    const out = await lockstep('On rappelle : « tout est chiffré au repos. » La suite ensuite.');
    for (const line of out.split('\n')) expect(line.trimStart()).not.toMatch(/^»/);
  });

  it('splits around a literal asterisk while keeping real emphasis whole', async () => {
    const out = await lockstep('Un calcul 5 * 3 fait quinze. *Attention* à ce point précis ici.');
    expect(out).toMatch(/quinze\.\n\*Attention\*/);
  });

  it('keeps a strong span spanning two sentences on one line', async () => {
    const out = await lockstep('**Est-ce A ? Ou plutôt B ?** La réponse vient ensuite.');
    expect(render(out)).toContain('<strong>Est-ce A ? Ou plutôt B ?</strong>');
  });

  it('does not treat a snake_case underscore as emphasis', async () => {
    const out = await lockstep('config_prod échoue souvent hier soir. _Voici_ la raison.');
    expect(out).toMatch(/soir\.\n_Voici_/);
  });

  it('escapes a leading > run even with no following space', async () => {
    const out = await lockstep('Une première phrase ici. >>flux enchaîne les étapes.');
    expect(render(out)).not.toContain('<blockquote>');
  });

  it('leaves a setext heading and its underline untouched', async () => {
    const out = await lockstep('Mon Titre De Section\n---\n\nUn paragraphe de texte ici.');
    expect(out).toContain('Mon Titre De Section\n---');
  });

  it('reflows around a thematic break without absorbing it', async () => {
    const out = await lockstep('Chapitre un du texte. Deux phrases ici présentes.\n\n---\n\nChapitre deux ensuite.');
    expect(out).toContain('\n\n---\n\n');
    expect(out).toContain('Chapitre un du texte.\nDeux phrases ici présentes.');
  });

  it('never breaks inside an emphasis span wider than the wrap width', async () => {
    // The span is >88 columns and holds a `?`; wrapping inside it would strand
    // its opening `**` and SEMBR003 would flag the re-exposed boundary.
    const out = await lockstep(
      '**Le port 443 est-il vraiment ouvert sur cette machine précise ? La couture ' +
        'k8s tranche enfin la question ici.** On vérifie ensuite le reste.',
    );
    expect(render(out)).toContain('<strong>');
  });

  /**
   * **And breaks inside one when no sentence ends in it**,
   * which is the other half of the same condition.
   * The test above is the control: a span holding a sentence end stays whole,
   * because a break there leaves an unclosed delimiter on the line and the shared splitter cannot
   * see the span, so `SEMBR003` flags the re-exposed boundary.
   * Holding none, the interior is ordinary prose to the splitter and to the column alike —
   * and a break at the contact of a delimiter is impossible rather than guarded against,
   * there being no space between `**` and its word.
   */
  it('breaks inside an emphasis span too wide to fit, when no sentence ends in it', async () => {
    const source =
      '**Une proposition continue et bien assez longue pour dépasser toute largeur étroite ' +
      'sans jamais finir une phrase** puis la suite.';
    const out = format(source, { width: 60 });
    expect(render(out)).toBe(render(source));
    expect(await enforcing(out)).toHaveLength(0);
    expect(render(out)).toContain('<strong>');
    expect(out.split('\n').filter((line: string) => line.length > 60)).toEqual([]);
  });

  /**
   * **The sentence end that is only one in context**,
   * and the defect that moved this decision out of `mask`.
   * A span ending on `?` or `!` holds one sentence when the fragment is measured alone and a
   * mid-block boundary when it is read in the document: the splitter cut after the `?`,
   * the closing `**` opened the next unit, and the span rendered as literal asterisks.
   *
   * Which is why the geometry layer decides this and the meaning layer does not.
   * `mask` hides the span whole, so `sentencesOf` reads the atom it always read,
   * and no predicate has to guess what the splitter will do with a fragment it never sees.
   */
  it.each([
    ['?', '**Is this a continuous proposition long enough to pass the chosen width?** Yes, a tail.'],
    ['!', '**Une proposition continue et bien assez longue pour dépasser la largeur !** Et la fin.'],
    ['.', '**Une proposition continue et bien assez longue pour dépasser la largeur.** Et la fin.'],
  ])('keeps the render when a wide span ends on "%s"', async (_mark, source) => {
    const out = format(source, { width: 60 });
    expect(render(out)).toBe(render(source));
    expect(await enforcing(out)).toHaveLength(0);
  });

  /**
   * **A run of spaces inside a span makes empty pieces,
   * and an empty piece is whitespace at the end of a line.**
   * The top-level tokenising drops them; the span split did not,
   * so two spaces left a trailing space the formatter had introduced, and three left two —
   * a hard break, so the render moved and the file was refused where before it reflowed.
   */
  it('drops the empty pieces a run of spaces inside a wide span would make', () => {
    const source = `**${'Un deux trois quatre cinq six   sept huit neuf dix onze douze treize quatorze'}**`;
    const out = format(source, { width: 35 });
    expect(render(out)).toBe(render(source));
    expect(out.split('\n').filter((line: string) => /\s$/.test(line))).toEqual([]);
  });

  /**
   * **`=` alone on a line makes a setext heading of the line before it**,
   * which is a render change the block-marker gluing exists to prevent — and it knew `-`,
   * the same character's level-two form, but not `=`.
   *
   * Found by review on the emphasis change, and older than it:
   * a `=` only lands alone when the tokens either side are atoms wide enough to take their own
   * lines, which this case builds out of a tag and a link.
   */
  it('never leaves a lone "=" to underline the line above it', () => {
    const source = '<span data-a="b : c">x</span> = [texte](http://x.example) et la suite du texte ici.';
    for (const width of [25, 30, 40]) {
      const out = format(source, { width });
      expect(render(out)).toBe(render(source));
      expect(out.split('\n').filter((line: string) => line.trim() === '=')).toEqual([]);
    }
  });

  it('leaves a single-character setext underline and its title alone', async () => {
    const out = await lockstep('Titre de niveau un\n=\n\nUn paragraphe de texte ici.');
    expect(out).toContain('Titre de niveau un\n=');
  });

  it('preserves a hard line break instead of reflowing it away', async () => {
    const source = 'Une phrase avec un retour dur.  \nLa ligne suivante reste distincte.';
    const out = await lockstep(source);
    expect(out).toBe(source);
  });

  it('keeps YAML front matter with a blank line intact', async () => {
    const out = await lockstep('---\ntitle: Post\ndate: 2026-01-01\n\ntags:\n  - foo\n---\n\nLe corps. Deux phrases.');
    expect(out).toContain('date: 2026-01-01');
    expect(out).toContain('Le corps.\nDeux phrases.');
  });

  it('reflows an alert body one-sentence-per-line, marker kept alone', async () => {
    const out = await lockstep('> [!WARNING]\n> Attention absolue ici. Et une deuxième phrase.');
    expect(out).toContain('> [!WARNING]\n> ');
    expect(out).toMatch(/ici\.\n> Et/);
  });

  /**
   * The marker guard allowed one `>`,
   * so a nested alert was not recognised and its marker was joined to the
   * body — destroying the alert.
   * micromark implements no alert extension,
   * so it reads the marker as ordinary text and the render check sees nothing:
   * this is the one damage that guard exists to prevent, and the file was written.
   */
  it('keeps a nested alert marker alone on its line', async () => {
    const out = await lockstep('> > [!NOTE]\n> > Du texte dans une note imbriquée. Et la suite.');
    expect(out).toContain('> > [!NOTE]\n> > ');
  });

  it('reflows around a hard line break instead of skipping the block', async () => {
    const out = await lockstep('Une phrase. Une deuxième phrase distincte.  \nLa suite reste ici.');
    expect(out).toContain('  \n');
    expect(out).toMatch(/Une phrase\.\nUne deuxième/);
  });

  it('sees emphasis on an indented list continuation, not indented code', async () => {
    const out = await lockstep('10. Un début de phrase ici. *Deux. Phrases* ici bien maintenant.');
    expect(render(out)).toContain('<em>Deux. Phrases</em>');
  });

  it('keeps a number ending a list-item continuation line, not a phantom bullet', async () => {
    // A continuation line opening `403. …` or `2023) …` is prose: an ordered list
    // cannot interrupt a paragraph, so stripping it as a bullet drops the number.
    const out = await lockstep(
      '- Un service exposé publiquement sans le tunnel actif renvoie une erreur →\n' +
        '  403. La suite du raisonnement occupe encore un bon bout de la phrase ici.',
    );
    expect(out).toContain('403.');
    expect(render(out)).toContain('403.');
  });

  it('pulls a closing » and its trailing stop onto the sentence, no orphan dot', async () => {
    // `« … ».` splits to a `».` fragment the closer must swallow whole, or a lone
    // `.` is stranded on its own line and the render gains a space before it.
    const out = await lockstep("On veut « traduire ce qu'on régénère ». La phrase suivante arrive ici.");
    expect(render(out)).not.toContain(' . ');
    for (const line of out.split('\n')) expect(line.trimStart()).not.toMatch(/^[».]/);
  });

  it('never opens a wrapped line on a closing » carried past the width', async () => {
    // Long enough that the wrap must break, with the quote closing right at the
    // seam: `».` must ride back, never open the continuation line (SEMBR001).
    const out = await lockstep(
      '- Le petit outil maison réutilise la bibliothèque interne déjà en place, si le service' +
        " externe ne couvre pas le cas « traduire un sous-titre qu'on vient de régénérer ».",
    );
    for (const line of out.split('\n')) expect(line.trimStart()).not.toMatch(/^»/);
  });

  it('stops wrapping a sentence when a clause break would expose an interior boundary', async () => {
    // The parenthetical holds a `?`; wrapped, a line would start `vidéo ?)` and the
    // rule reads it as a whole question. The sentence is emitted unbroken instead.
    const out = await lockstep(
      '- **Gate** (le sous-titre récupéré appartient-il bien à la vidéo ?) puis un contrôle' +
        ' de synchronisation vient ensuite confirmer que tout est correct ici maintenant.',
    );
    expect(render(out)).toContain('vidéo ?)');
  });

  it('stops wrapping around an interior parenthetical question list', async () => {
    const out = await lockstep(
      '- Il pose deux questions bien personnelles à la toute fin du message reçu hier soir' +
        ' (fin de La Filature ? vente de poivre ?).',
    );
    expect(render(out)).toContain('poivre ?)');
  });

  it('carries a French-spaced mark after a closer, never onto its own line', async () => {
    // `« … » !` sets a space before the `!` (French typography); the closer must
    // still swallow it, or the `!` is stranded on a line (SEMBR001).
    const out = await lockstep('Il a dit « Wha ? » ! La conversation reprend juste après ici.');
    for (const line of out.split('\n')) expect(line.trimStart()).not.toMatch(/^[!»]/);
  });

  it('copies unclosed front matter verbatim instead of merging the keys as prose', async () => {
    // micromark has no front-matter extension here, so an opener with no closing
    // `---` reads as a paragraph; reflowing it would merge separate keys onto one
    // line — broken YAML the render check cannot see. The keys stay untouched.
    const out = await lockstep('---\ntitle: Hello World\nauthor: Jane Doe\n\nLe corps. Deux phrases.');
    expect(out).toContain('title: Hello World\nauthor: Jane Doe');
    expect(out).toContain('Le corps.\nDeux phrases.');
  });

  it('restores emphasis nested inside a link, not a leaked placeholder', async () => {
    // Emphasis is masked before the link around it, so the link atom holds the
    // emphasis placeholder; a single restore pass would leak a private-use char.
    const out = await lockstep('Voir [**gras** ici](http://x) pour comprendre la suite du propos.');
    expect(render(out)).toContain('<strong>gras</strong>');
    expect(out).not.toMatch(/[]/);
  });

  it('masks an inline HTML comment so its punctuation is not a sentence break', async () => {
    const out = await lockstep(
      'Le texte continue <!-- prettier-ignore --> et se poursuit encore un long moment tranquille ici.',
    );
    expect(out).toContain('<!-- prettier-ignore -->');
  });

  it('keeps an inline triple-backtick run off a line start, not a code fence', async () => {
    const out = await lockstep(
      'Un exemple de trois backticks ``` au beau milieu du texte qui doit vraiment rester ' +
        'littéral et inline sans jamais ouvrir de bloc de code ici.',
    );
    expect(render(out)).not.toContain('<pre>');
  });

  it('pulls a clitic colon opening a fragment back onto the previous line', async () => {
    const out = await lockstep('Fin. : suite un peu plus longue pour la lisibilité de la ligne ici.');
    for (const line of out.split('\n')) expect(line.trimStart()).not.toMatch(/^:/);
  });

  it('does not drop a standalone punctuation mark between two sentences', async () => {
    const out = await lockstep('Il crie très fort. ! et la foule lui répond aussitôt en écho ici.');
    expect(render(out)).toContain('!');
    // The mark survives, glued to the sentence before it — and the space that holds it
    // there is now U+202F, because the formatter applies `SEMBR002`'s substitution and
    // the rule reports that space too. Asserted with the escape: `/fort\. !/` passed
    // only while the two tools disagreed about it.
    expect(out).toMatch(/fort\.\u202f!/);
  });

  it('preserves CRLF line endings rather than rewriting the whole file to LF', () => {
    const out = format('Une phrase. Une deuxième phrase bien distincte.\r\nLa suite reste ici.');
    expect(out).toContain('\r\n');
    expect(out).not.toMatch(/[^\r]\n/);
  });
});

/**
 * The geometry governs every break this formatter makes,
 * and until these tests the width was read from `process.env` at module load —
 * so the 308 lines above all exercised one value, and no test could have varied it.
 * It is the axis most worth covering: measured over 42 documents at width 120,
 * moving the other knob alone took breaks landing on a clause boundary from 48 % to 67 %.
 */
describe('the width and the minimum line are arguments, not an environment', () => {
  // A comma at roughly 70 characters: reachable by the backwards hunt at width 88 while
  // `minLine` is under 70, out of reach above it, and irrelevant at a width that fits.
  const sentence = `${'mot '.repeat(15)}virgule, ${'suite '.repeat(8)}fin.`;

  it('breaks a sentence the width cannot hold', () => {
    expect(format(sentence, { width: 88 }).split('\n')).toHaveLength(2);
  });

  it('leaves the same sentence whole when the width holds it', () => {
    expect(format(sentence, { width: 140 }).split('\n')).toHaveLength(1);
  });

  /**
   * **A sentence-final mark is a boundary, and `!` and `?` were missing from the set.**
   * The formatter's own regex held `.;:,—»)` only,
   * so a wrap inside a sentence carrying an exclamation or a question — a quotation,
   * a parenthetical — passed it over and filled to the column instead.
   * Nothing caught it: `emit` splits per sentence,
   * so the marks appear mid-sentence rarely enough that 137 tests stayed green
   * when the set was widened.
   * Measured over 42 documents at width 120:
   * lines ending on a function word fell from 55 to 40, and lines over the limit from 18 to 17.
   */
  it.each([['!'], ['?'], ['.'], [';'], [',']])('breaks on a boundary ending in %s', (mark) => {
    const sentence = `${'mot '.repeat(10)}fin${mark} ${'suite '.repeat(10)}bout.`;
    const [first] = format(sentence, { width: 60 }).split('\n');
    expect(first).toMatch(new RegExp(`fin\\${mark}$`));
  });

  it('breaks at the clause the hunt can still reach', () => {
    const [first] = format(sentence, { width: 88, minLine: 30 }).split('\n');
    expect(first).toMatch(/virgule,$/);
  });

  /** A floor above the clause forbids that break, so the line fills to the width. */
  it('falls back to filling when no boundary is allowed to carry the break', () => {
    const [first] = format(sentence, { width: 88, minLine: 80 }).split('\n');
    expect(first).not.toMatch(/virgule,$/);
  });

  it('takes both numbers from DEFAULTS when none are given', () => {
    expect(format(sentence)).toBe(format(sentence, DEFAULTS));
  });

  /**
   * The minimal strand, in its two shapes.
   * Filling to the width leaves the last word alone, so the cut has to move —
   * and where it moves to is the whole question.
   *
   * With a clause boundary the forward pass had already spent, the repair takes it:
   * the floor exists to stop an early boundary making an orphan *head*,
   * and it is lifted here because a stranded tail is the worse of the two.
   * With no boundary anywhere there is nothing to move to,
   * and refilling the two lines evenly is a break chosen by the column,
   * which this formatter takes as a last resort — not because the spec forbids it,
   * item 6 permitting one to satisfy a length constraint,
   * but because a boundary carries meaning and a column carries none.
   */
  it('takes a boundary below the floor rather than leaving the last word alone', () => {
    const lines = format(`court, ${'motmotmot '.repeat(3)}fin.`, { width: 40 }).split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe('court,');
    expect(lines[1].split(' ').length).toBeGreaterThan(1);
  });

  /**
   * **Both sides of the repair's cut are bounded, and each needs its own test** —
   * the licence fixture cannot provide them, because it always has a late boundary to take,
   * so it reported every line inside the ceiling while this sentence did not.
   *
   * One early comma and nothing else, at 118 columns.
   * Taking that comma gives a head of 9 and a tail of 108: past a 100-column ceiling,
   * and shorter at the head than the 21-column strand the repair set out to remove.
   * Both measured before the bounds existed.
   * So the comma is refused on two counts and a fill takes the break.
   */
  it('refuses a boundary that overruns the width or beats the strand it replaces', () => {
    const sentence =
      'Pourtant, la reconciliation complete des identifiants Keycloak et des comptes PeerTube demandait une passe exhaustive.';
    const lines = format(sentence, { width: 100 }).split('\n');
    expect(lines.map((line: string) => line.length)).toEqual([86, 31]);
    expect(lines[0]).not.toBe('Pourtant,');
  });

  /**
   * With no boundary anywhere, both remaining options are breaks the column chose —
   * a stranded tail is the forward fill's remainder — so the one without an orphan wins,
   * and `minLine` applies to both of its ends.
   */
  it('fills to leave no orphan when no boundary can hold the break', () => {
    const lines = format(`${'motmotmot '.repeat(12)}fin.`, { width: 100 }).split('\n');
    expect(lines).toHaveLength(2);
    expect(lines.map((line: string) => line.length)).toEqual([89, 34]);
  });

  /** And where there is room for neither end, the strand stands: three bad options. */
  it('leaves the strand when the sentence is too short to re-cut', () => {
    const lines = format(`${'motmotmot '.repeat(4)}fin.`, { width: 40 }).split('\n');
    expect(lines.map((line: string) => line.length)).toEqual([39, 4]);
  });

  /** SemBr rule 2 holds at every width, which is what makes a width safe to change. */
  it('never changes the rendered document, whatever the width', () => {
    for (const width of [40, 72, 88, 120, 200]) {
      expect(render(format(sentence, { width }))).toBe(render(sentence));
    }
  });
});

/**
 * The reference text: the MIT licence as a Markdown document, in `fixtures/licence.md`.
 *
 * It is the right material and not a convenience.
 * MIT's grant is **one sentence of some seventy words with eight comma-separated clauses**,
 * and it ships hard-wrapped at about 78 columns — six lines,
 * not one of them ending where the sentence turns.
 * That is the defect SemBr names, in a document nearly every repository already holds,
 * so the before/after here is the package's whole claim measured on real prose.
 *
 * The file holds the document and nothing else, no explanation of itself.
 * The other fixtures carry theirs in an HTML comment, which `htmlFlow` skips,
 * so a header costs them no finding either; what it would still move here is the line counts below.
 *
 * It is also where the two open defects are measured:
 * both are asserted as the current output and not as the target,
 * so fixing either turns this red on purpose.
 */
describe('the reference text — the MIT licence, reflowed', () => {
  const licence = readFileSync(new URL('./fixtures/licence.md', import.meta.url), 'utf8');

  it.each(CEILINGS)('leaves the rendered licence identical at %i columns', (width) => {
    // On a licence this is the check that counts: the words are the artefact, and a
    // reflow that altered one would be a modified licence. The render comparison is
    // what makes reformatting legal text safe at all.
    expect(render(format(licence, { width }))).toBe(render(licence));
  });

  /**
   * **Nothing past the ceiling, and nothing under `minLine`.**
   * The repair had the right to exceed the limit while its only alternatives were a stranded tail
   * or a joined line, and it took that right 39 times over a 42-document corpus before the third
   * preference existed — of which 30 lines carried internal punctuation,
   * so they were not even the rewrite-this-sentence case.
   * Filling when no boundary is available settles both,
   * because the strand it replaces is a column-chosen break too.
   *
   * What survives, and cannot be fixed here, is this licence's copyright sentence:
   * 126 columns and not one comma, so wherever it breaks, the column chose.
   * It is a sentence to rewrite, which is what `sembr-format`'s report is for.
   */
  it.each(CEILINGS)('keeps every line inside %i columns and above the minimum', (width) => {
    const lines = prose(format(licence, { width }));
    expect(lines.filter((line: string) => line.length > width)).toEqual([]);
    expect(lines.filter((line: string) => line.length < DEFAULTS.minLine)).toEqual([]);
  });

  it.each(CEILINGS)('is accepted by the rules it formats for, at %i columns', async (width) => {
    expect(await enforcing(format(licence, { width }))).toHaveLength(0);
  });

  /**
   * The before/after, as a number rather than a claim.
   * The source breaks the grant five times, on `copy`, `deal`, `rights`, `sell` and `is`:
   * **none** of them where the sentence turns.
   * The reflow breaks it five times too — and every one lands on a clause boundary.
   *
   * It landed two of four while the backwards hunt was bounded by a lookback of 30;
   * the other two ended on `and` and `the`.
   * Dropping that bound to `minLine` is what took it to five of five.
   */
  it('lands every grant break on a clause, where the source landed none', () => {
    const grant = (text: string) =>
      (text.split('\n\n').find((block) => block.startsWith('Permission is hereby')) ?? '').split('\n').slice(0, -1);
    const onBoundary = (lines: string[]) => lines.filter((line: string) => /[,:;]$/.test(line)).length;

    expect(grant(licence)).toHaveLength(5);
    expect(onBoundary(grant(licence))).toBe(0);

    const reflowed = grant(format(licence, { width: 100 }));
    expect(reflowed).toHaveLength(5);
    expect(onBoundary(reflowed)).toBe(5);
  });

  it('reflows to fewer lines as the ceiling rises', () => {
    // 20 source lines, every break at a column. Wider means fewer breaks, which is the
    // whole reason a ceiling under the limit costs quality.
    const counts = CEILINGS.map((width) => format(licence, { width }).split('\n').length);
    expect(counts).toEqual([19, 17]);
  });

  /**
   * The function-word tell, which `STYLE-GUIDE.md` specifies and no rule implements:
   * a line ending on an article, a preposition or a conjunction broke mid-clause,
   * since no clause ends there.
   * It is the half `SEMBR003` cannot see — that rule reads where a sentence *starts*,
   * so neither a stranded tail nor this is anything it reports —
   * and the better proxy for "a break the column chose".
   *
   * **One left, and it is the irreducible one.**
   * Three survived the first version and two the stranded-tail repair;
   * lifting the lookback's bound on the backwards hunt took it to zero,
   * and the fill fallback put one back — on the copyright sentence,
   * which has no internal punctuation at all, so any break in it is the column's.
   * Over a 42-document corpus at width 120 the same geometry took 174 to 46,
   * and breaks landing on a clause boundary from 48% to 67%.
   */
  it.each(CEILINGS)('ends one line on a function word, at %i columns', (width) => {
    const tells = format(licence, { width })
      .split('\n')
      .filter((line: string) => /\s(and|or|the|of|to|in|a|an|for|with|that)$/i.test(line));
    expect(tells).toHaveLength(1);
    // The sentence with no comma in it, so nothing semantic could have taken the break.
    expect(tells[0]).toContain('The above copyright notice');
  });
});

/**
 * **One pass, not two.** The French spacing is a single-line substitution that preserves the
 * render, so the formatter applies it rather than leaving a document that satisfies `SEMBR003`
 * and still fails `SEMBR002`.
 * Sharing the corrector is what lets `lockstep` assert every enforcing rule
 * instead of switching that one off.
 *
 * A repository that wants ordinary spaces says so where it already says everything else,
 * `SEMBR002: false`, and the formatter reads it there.
 */
describe('format — the French spacing', () => {
  const fixture = readFileSync(new URL('./fixtures/ddfc.fr.md', import.meta.url), 'utf8');
  const declaration = fixture.slice(fixture.indexOf('# '));

  it('inserts the non-breaking spaces the rule reports, and leaves the render alone', async () => {
    const out = format(declaration, { width: 100 });
    expect(await check('SEMBR002', out)).toHaveLength(0);
    expect(render(out)).toBe(render(declaration));
    expect([...out].filter((c) => c === '\u00a0')).toHaveLength(4);
    expect([...out].filter((c) => c === '\u202f')).toHaveLength(14);
  });

  /**
   * **A mark inside a link's *text* is prose, and the rule reports it there.**
   * `MASKED_SPANS` carries `resource`, the `(destination)` half only,
   * with a comment saying link text stays visible because a sentence can end in it.
   * The formerly shared `ATOM` masked the whole `[text](url)`,
   * so the substitution skipped the text and `sembr-format` left a document its own `SEMBR002`
   * still reported — the claim this sharing exists to make,
   * false in the one construct no fixture held.
   */
  it('substitutes inside a link text, where the rule reads', async () => {
    const source = 'Voir [la règle : stricte](https://exemple.fr/a) pour le détail ici.';
    const out = format(source, { width: 100 });
    expect(await check('SEMBR002', out)).toHaveLength(0);
    expect(out).toContain('la règle\u00a0: stricte');
    expect(render(out)).toBe(render(source));
  });

  /**
   * The same claim read from the other side, and the case that broke it.
   * A full reference states its key in the second bracket,
   * which the rule masks as `reference`; this view did not,
   * so the formatter wrote a non-breaking space into a link key,
   * the label stopped matching its definition, and the file was refused —
   * for a render change the formatter had caused itself,
   * with a message naming neither the link nor the cause.
   */
  it("leaves a full reference's key alone, where the rule also does", async () => {
    const source = [
      'Voir [le texte][clef ; deux] ici, dans une phrase un peu plus longue.',
      '',
      '[clef ; deux]: https://example.org',
    ].join('\n');
    const out = await lockstep(source);
    expect(out).toContain('[clef ; deux]');
  });

  it('leaves a mark inside a link destination alone, where it is not prose', async () => {
    const source = 'Voir [la règle](https://exemple.fr/a?x=1 ; y) pour le détail complet ici.';
    expect(format(source, { width: 100 })).toBe(source);
  });

  /**
   * **An attribute value is not prose, and the render check cannot say so.**
   * The tag alternative stopped at the first space,
   * so a tag carrying an attribute was masked only as far as its name:
   * the substitution reached inside the value, `SEMBR002` reported nothing there —
   * it masks `htmlText` whole — and `render` collapses runs of `\s`, so the file was *written*.
   * An `id`, an `href` or a `data-*` read by a selector is a literal.
   */
  it('leaves a mark inside an inline HTML attribute alone', () => {
    const source = 'Un <span data-x="a : b">texte</span> ici, dans une phrase un peu plus longue.';
    expect(format(source, { width: 100 })).toBe(source);
  });

  /**
   * The control for the character class the fix rests on: a `<` that opens no tag is prose,
   * and masking from it to the next `>` would swallow a clause.
   */
  it('reads a bare comparison as the prose it is', () => {
    const source = 'Si a < b and c > d alors la suite de la phrase continue encore un peu ici.';
    expect(format(source, { width: 100 })).toBe(source);
  });

  it('leaves a mark inside a code span alone, as the rule does', async () => {
    const source = 'La valeur `{ a : 1 }` est un objet et la ligne continue encore un peu ici.';
    expect(format(source, { width: 100 })).toBe(source);
  });

  it('never breaks the line at the space it just made non-breaking', () => {
    // The whole point of the character: `exemple :` is one token, so no width can put
    // the mark alone at the head of the next line.
    const source = 'Un mot et puis une suite assez longue pour forcer une coupe : la fin.';
    for (const width of [30, 40, 50, 60]) {
      for (const line of format(source, { width }).split('\n')) {
        expect(line.trimStart().startsWith(':')).toBe(false);
      }
    }
  });

  it('keeps the ordinary spaces when the configuration turns the rule off', () => {
    const source = 'Deux règles : une ; et une autre, pour que la ligne soit assez longue.';
    expect(format(source, { width: 100, spacing: false })).toBe(source);
  });
});

/**
 * **A configured abbreviation has to reach the formatter,
 * or the two tools disagree about where a sentence ends** —
 * the rule reports a document clean while the reflow breaks it mid-sentence,
 * on one configuration, with nothing on stderr.
 *
 * `lockstep` cannot stand in for these: it asserts that what the formatter emits,
 * the rules accept,
 * and the rule has nothing to say about a line ending where it thinks no sentence does.
 * The disagreement is only visible from the formatter's side.
 */
describe('format — the abbreviations a configuration states', () => {
  // `p.` is shipped in `DEFAULT_ABBREVIATIONS` and `fig.` is not, so one fixture pins
  // both claims: the declared list is honoured, and it adds to the shipped one rather
  // than replacing it — a replacement would break after `p.`.
  const SOURCE = 'Voir p. 12 et fig. 3 pour le détail de la question qui nous occupe ici.';
  const DECLARED = { width: 200, abbreviations: ['fig.'] };

  it('breaks after an abbreviation nobody declared, and only there', async () => {
    expect(format(SOURCE, { width: 200 })).toBe(
      'Voir p. 12 et fig.\n3 pour le détail de la question qui nous occupe ici.',
    );
    expect(await check('SEMBR003', SOURCE)).toHaveLength(1);
  });

  it('leaves the sentence whole once the configuration declares it', async () => {
    expect(format(SOURCE, DECLARED)).toBe(SOURCE);
    expect(await check('SEMBR003', SOURCE, { abbreviations: ['fig.'] })).toHaveLength(0);
  });
});

/**
 * The second reference text: the *Déclaration des droits de la femme et de la citoyenne*,
 * Olympe de Gouges, 1791, in `fixtures/ddfc.fr.md`.
 *
 * The licence cannot stand in for it.
 * It is English, so `SEMBR002` finds nothing in it,
 * and of the clause marks the backwards hunt aims at it holds commas and a single `:`.
 * This is French prose as Wikisource transcribes it,
 * with the ordinary spaces before `;` and `:` that French typography forbids,
 * and with the long periods those marks punctuate.
 * The fixture is not edited to produce that spacing.
 *
 * It is also the only fixture the rule's fix and the formatter both run on, in that order:
 * the fix puts the spacing right, the formatter reflows, and the render holds through both.
 * Neither alone leaves the document clean — the fix leaves every sentence that ends mid-line,
 * the formatter every ordinary space.
 *
 * The file's provenance sits in an HTML comment above the title,
 * and every test reads the document without it.
 * The rules skip an HTML block, so their counts would not move;
 * the line counts and the `prose` filter would.
 */
describe('the reference text — the 1791 declaration, reflowed', () => {
  const fixture = readFileSync(new URL('./fixtures/ddfc.fr.md', import.meta.url), 'utf8');
  /** The document, without the provenance header that is not part of it. */
  const declaration = fixture.slice(fixture.indexOf('# '));

  it.each(CEILINGS)('leaves the rendered declaration identical at %i columns', (width) => {
    expect(render(format(declaration, { width }))).toBe(render(declaration));
  });

  it('is 78 lines of one-paragraph-per-line prose', () => {
    expect(declaration.split('\n')).toHaveLength(78);
  });

  it.each([
    [100, 134],
    [120, 123],
  ])('reflows into %i-column lines, %i of them', (width, lines) => {
    expect(format(declaration, { width }).split('\n')).toHaveLength(lines);
  });

  it.each(CEILINGS)('leaves no line under the minimum at %i columns', (width) => {
    expect(prose(format(declaration, { width })).filter((l) => l.length < DEFAULTS.minLine)).toEqual([]);
  });

  /**
   * **The line that used to be unshortenable, and the width that still leaves it whole.**
   * The subtitle is one emphasis span of 108 columns.
   * Hidden whole it was a single token no width could break —
   * the placeholder carries no space — and it overran a ceiling of 100 while fitting one of 120.
   *
   * It is still masked whole,
   * and `wrap` now splits the restored token into its words when the span cannot fit behind the
   * line's continuation prefix.
   * At 120 it fits, so it stays one token: the relaxation is for spans that need it,
   * and a span that would move whole to the next line is left to do so.
   * That is what makes the two widths differ here —
   * `contPrefix` is empty for a top-level paragraph, so the comparison is against the width,
   * but a span under a list marker is measured behind it.
   */
  it('breaks the subtitle where it cannot fit, and leaves it whole where it can', () => {
    const over = (width: number) => prose(format(declaration, { width })).filter((l) => l.length > width);
    // The line the span opens on. Only one of the two halves carries the words, the other
    // being its continuation, so the tell is that this one got shorter than the span.
    const opens = (width: number) => prose(format(declaration, { width })).filter((l) => l.includes('À décréter'))[0];

    expect(over(100)).toEqual([]);
    expect(opens(100).length).toBeLessThan(108);
    expect(over(120)).toEqual([]);
    expect(opens(120)).toHaveLength(108);
  });

  it.each(CEILINGS)('is accepted by the rules it formats for, at %i columns', async (width) => {
    expect(await enforcing(format(declaration, { width }))).toHaveLength(0);
  });

  /**
   * The gap the source carries, as a number: 18 ordinary spaces before a `;` or a `:`,
   * and 5 sentences that end mid-line.
   */
  it('counts the ordinary spaces and the sentences that end mid-line', async () => {
    expect(await tally(declaration)).toEqual({ SEMBR002: 18, SEMBR003: 5 });
  });

  /**
   * **The fix, then the formatter**, which is the order a French document needs.
   * The fix inserts the 18 non-breaking spaces — 4 × U+00A0 before a `:`,
   * 14 × U+202F before a `;` — and the reflow then breaks on those same marks.
   *
   * What survives is the breaks `wrap` filled to the width,
   * where a sentence holds no boundary within reach, which item 6 of the specification permits.
   * `SEMBR005` reports the 4 that end on a function word.
   * It does not see one more, which ends on `toute`, a word its list does not hold.
   *
   * **The fourth arrived with the emphasis narrowing, and it is honest.**
   * The break inside the subtitle is one the column chose,
   * which is the thing this measure measures:
   * the line is now under the ceiling and the cost of getting it there is counted,
   * where before the line simply overran and nothing was counted at all.
   */
  it('fixes the spacing, then reflows, and the render holds through both', async () => {
    const spaced = await fix('SEMBR002', declaration);
    // Escaped rather than typed: both are invisible in a source file, and the difference
    // between them is the whole assertion.
    expect([...spaced].filter((c) => c === '\u00a0')).toHaveLength(4);
    expect([...spaced].filter((c) => c === '\u202f')).toHaveLength(14);

    const out = format(spaced, { width: 100 });
    expect(render(out)).toBe(render(declaration));
    expect(await tally(out)).toEqual({ SEMBR005: 4 });
  });
});

/**
 * The second doctrine, `semantic-breaks-only`:
 * **the column decides whether to break, the meaning decides where.**
 * Two whole sentences may share a line if they fit.
 *
 * It is a deliberate deviation from item 4 of the spec,
 * whose MUST puts a break after every sentence — unargued there,
 * and the spec's own stated benefit for it (a change to one sentence shows as a change to one line)
 * is what the deviation trades away.
 *
 * Measured over 42 documents at a width of 120:
 * it saves 139 lines against the conformant doctrine, 7 097 against 7 236.
 */
describe('format — packing sentences', () => {
  const STYLE = { packSentences: true, width: 120 };

  /** The passage this started from: 28 and 65 columns, 94 joined, under the ceiling. */
  const TWO = "Rules in force in this repo. Living document — edit it directly, don't create an ADR per rule.";

  it('puts two whole sentences on one line when they fit', () => {
    expect(format(TWO, STYLE)).toBe(TWO);
  });

  it('still splits them when packing is off, which is the default', () => {
    expect(format(TWO, { width: 120 }).split('\n')).toHaveLength(2);
  });

  it('packs as many short sentences as the width holds', () => {
    const three = 'This is the core of the guide. Each mark answers one question. If none applies, use plain text.';
    expect(format(three, STYLE)).toBe(three);
  });

  /**
   * The ranking, and the reason it is needed:
   * a sentence end is the spec's MUST where a clause end is only its SHOULD, so when both fit,
   * the sentence end wins even though the comma is later and would fill more of the line.
   * Otherwise a line ends up holding one whole sentence plus a fragment of the next,
   * which is the worse of the two.
   */
  it('prefers a sentence end over a later clause end', () => {
    const text = 'Une phrase courte ici. Une seconde phrase bien plus longue, avec une clause, et une fin.';
    const [first] = format(text, { ...STYLE, width: 70 }).split('\n');
    expect(first).toBe('Une phrase courte ici.');
  });

  it('falls back to a clause end when no sentence end fits', () => {
    const text = 'Une seule phrase assez longue, avec une clause au milieu, et puis une fin tranquille.';
    const [first] = format(text, { ...STYLE, width: 40 }).split('\n');
    expect(first).toMatch(/,$/);
  });

  /**
   * **Packing is measured on the restored text, not the masked one.**
   * `mask` stands a code span or an emphasis run behind a single private-use character,
   * so `**Google**` measures as one column:
   * a group that fitted on paper came out 124 columns wide under a 120 ceiling,
   * and the whole suite stayed green.
   * Three emphasis runs in 88 columns is the smallest case that tells the two measurements
   * apart — masked it reads as 64.
   */
  it('measures a group restored, so emphasis and code spans count their real width', () => {
    const marked = '**Vale** enforces the prose rules. Install the **Google** or **Microsoft** package here.';
    expect(marked).toHaveLength(88);
    expect(format(marked, { ...STYLE, width: 90 }).split('\n')).toHaveLength(1);
    // At 86 the restored line does not fit, so the two sentences stay apart.
    expect(format(marked, { ...STYLE, width: 86 }).split('\n')).toHaveLength(2);
  });

  /**
   * **A group is measured against the line it will end on, not against the whole of itself.**
   * Measured on the whole, a group that once overran could never take another sentence,
   * however much room its last line had —
   * so a break landed between two sentences where none was needed,
   * which is the one thing this doctrine is defined as not doing.
   * And nothing lints it: `SEMBR003` deliberately stands aside here,
   * so the formatter is the only enforcement there is.
   *
   * At 60 columns the second line spans 42 and the two short sentences 15, so they fit behind it.
   */
  it('joins a sentence onto the last line of a group that already wrapped', () => {
    const text =
      'Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda, mu nu xi omicron pi rho sigma tau. Short one. Two.';
    const lines = format(text, { ...STYLE, width: 60 }).split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe('lambda, mu nu xi omicron pi rho sigma tau. Short one. Two.');
  });

  /**
   * And the width still holds over such a group, which is what `wrap`'s own bail-out threatened:
   * it emits a sentence unbroken when any wrapped line is one the rule would flag,
   * and under this doctrine *every* packed line holds a mid-line sentence end.
   * So the bail-out had to stop reading SEMBR003 here —
   * the rule it defers to is the rule this doctrine suspends —
   * or a group of two sentences came out as one long line.
   */
  it('keeps the width over a packed group that has to wrap', () => {
    const text =
      'Premiere phrase assez longue pour depasser la largeur toute seule, avec une virgule. Deuxieme phrase, elle aussi un peu longue, pour voir.';
    const lines = format(text, { ...STYLE, width: 50 }).split('\n');
    expect(lines.every((line: string) => line.length <= 50)).toBe(true);
    expect(lines.length).toBeGreaterThan(2);
  });

  it('never changes the rendered document', () => {
    for (const source of [TWO, '# T\n\n- un. deux.\n\n> trois. quatre.\n']) {
      expect(render(format(source, STYLE))).toBe(render(source));
    }
  });
});
