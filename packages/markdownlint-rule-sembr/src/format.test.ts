import { readFileSync } from 'node:fs';
import { DEFAULTS } from '@larriereguichet/sembr-core/geometry';
import { describe, expect, it } from 'vitest';
import { check, enforcing, fix, tally } from './fixtures/rules.ts';
import { render } from './markdown/document.ts';
import { format } from './markdown/reflow.ts';

/** The package default, and the ceiling a 120-column repository sets. */
const CEILINGS = [100, 120];

/**
 * The prose lines of a text: those that are neither blank nor a heading.
 * A ceiling and `minLine` apply to these lines only.
 * Both reference texts share this one filter, so they always measure the same set.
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
    // A leading `---` followed by a blank line is a thematic break, not front matter.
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
    // `1.` must not open a line, where it would start an ordered list.
    // It is glued, not escaped: `SEMBR003` would read `1\.` as a sentence of its own.
    const out = await lockstep(
      'Le cross-mapping artificiel du test se règle à l’étape 1. Ensuite une autre ' +
        'phrase bien distincte vient conclure le paragraphe proprement.',
    );
    expect(out).not.toContain('\\1');
    expect(render(out)).not.toContain('<ol>');
  });

  it('keeps an abbreviation before a proper noun on one line, default config', async () => {
    // No abbreviation is configured here, so this also pins that the formatter and the rule
    // share the same default list.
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
    // The span is over 88 columns and holds a `?`.
    // A break inside it would strand its opening `**`,
    // and SEMBR003 would flag the exposed boundary.
    const out = await lockstep(
      '**Le port 443 est-il vraiment ouvert sur cette machine précise ? La couture ' +
        'k8s tranche enfin la question ici.** On vérifie ensuite le reste.',
    );
    expect(render(out)).toContain('<strong>');
  });

  /**
   * The control is 'never breaks inside an emphasis span wider than the wrap width'.
   * A span holding a sentence end stays whole.
   * A break there leaves an unclosed delimiter on the line,
   * the shared splitter cannot see the span, and `SEMBR003` flags the exposed boundary.
   *
   * A span holding no sentence end is ordinary prose to the splitter and to the column.
   * No break can fall between `**` and its word, because no space separates them.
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
   * A span ending on `?` or `!` holds one sentence when the fragment is measured alone.
   * Read in the document, the same mark is a mid-block boundary.
   * A splitter that cuts after it leaves the closing `**` to open the next unit,
   * and the span renders as literal asterisks.
   *
   * So the geometry layer decides this, not the meaning layer.
   * `mask` hides the span whole and `sentencesOf` reads it as one atom.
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
   * A run of spaces inside a span splits into empty pieces,
   * and an empty piece is whitespace at the end of a line.
   * Two trailing spaces are a hard break, which changes the render.
   */
  it('drops the empty pieces a run of spaces inside a wide span would make', () => {
    const source = `**${'Un deux trois quatre cinq six   sept huit neuf dix onze douze treize quatorze'}**`;
    const out = format(source, { width: 35 });
    expect(render(out)).toBe(render(source));
    expect(out.split('\n').filter((line: string) => /\s$/.test(line))).toEqual([]);
  });

  /**
   * A `=` alone on a line makes a setext heading of the line before it, which changes the render.
   * The block-marker gluing prevents it for `=` as it does for `-`, the level-two form.
   *
   * A `=` lands alone only when the tokens on either side are atoms wide
   * enough to take their own lines.
   * This case builds them from a tag and a link.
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
   * The marker guard recognises any depth of `>`.
   * Otherwise a nested alert's marker is joined to its body, which destroys the alert.
   * micromark implements no alert extension and reads the marker as ordinary text,
   * so the render check cannot see that damage.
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
    // A continuation line opening `403. …` or `2023) …` is prose:
    // an ordered list cannot interrupt a paragraph.
    // Stripping it as a bullet would drop the number.
    const out = await lockstep(
      '- Un service exposé publiquement sans le tunnel actif renvoie une erreur →\n' +
        '  403. La suite du raisonnement occupe encore un bon bout de la phrase ici.',
    );
    expect(out).toContain('403.');
    expect(render(out)).toContain('403.');
  });

  it('pulls a closing » and its trailing stop onto the sentence, no orphan dot', async () => {
    // `« … ».` splits to a `».` fragment that the closer must swallow whole.
    // Otherwise a lone `.` is stranded on its own line and the render gains a space before it.
    const out = await lockstep("On veut « traduire ce qu'on régénère ». La phrase suivante arrive ici.");
    expect(render(out)).not.toContain(' . ');
    for (const line of out.split('\n')) expect(line.trimStart()).not.toMatch(/^[».]/);
  });

  it('never opens a wrapped line on a closing » carried past the width', async () => {
    // The wrap must break, and the quote closes right at the seam.
    // `».` must ride back and never open the continuation line (SEMBR001).
    const out = await lockstep(
      '- Le petit outil maison réutilise la bibliothèque interne déjà en place, si le service' +
        " externe ne couvre pas le cas « traduire un sous-titre qu'on vient de régénérer ».",
    );
    for (const line of out.split('\n')) expect(line.trimStart()).not.toMatch(/^»/);
  });

  it('stops wrapping a sentence when a clause break would expose an interior boundary', async () => {
    // The parenthetical holds a `?`.
    // Wrapped, a line would start `vidéo ?)` and the rule would read it as a whole question.
    // So the sentence is emitted unbroken.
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
    // French typography sets a space before the `!` in `« … » !`.
    // The closer must still swallow it, or the `!` is stranded on a line (SEMBR001).
    const out = await lockstep('Il a dit « Wha ? » ! La conversation reprend juste après ici.');
    for (const line of out.split('\n')) expect(line.trimStart()).not.toMatch(/^[!»]/);
  });

  it('copies unclosed front matter verbatim instead of merging the keys as prose', async () => {
    // micromark has no front-matter extension here,
    // so an opener with no closing `---` reads as a paragraph.
    // Reflowing it would merge separate keys onto one line:
    // broken YAML that the render check cannot see.
    const out = await lockstep('---\ntitle: Hello World\nauthor: Jane Doe\n\nLe corps. Deux phrases.');
    expect(out).toContain('title: Hello World\nauthor: Jane Doe');
    expect(out).toContain('Le corps.\nDeux phrases.');
  });

  it('restores emphasis nested inside a link, not a leaked placeholder', async () => {
    // Emphasis is masked before the link around it,
    // so the link atom holds the emphasis placeholder.
    // A single restore pass would leak a private-use character.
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
    // The mark stays glued to the sentence before it.
    // The space holding it there is U+202F,
    // because the formatter applies `SEMBR002`'s substitution.
    expect(out).toMatch(/fort\.\u202f!/);
  });

  it('preserves CRLF line endings rather than rewriting the whole file to LF', () => {
    const out = format('Une phrase. Une deuxième phrase bien distincte.\r\nLa suite reste ici.');
    expect(out).toContain('\r\n');
    expect(out).not.toMatch(/[^\r]\n/);
  });
});

/**
 * The width and `minLine` govern every break the formatter makes,
 * so each test here varies one of them.
 */
describe('the width and the minimum line are arguments, not an environment', () => {
  // A comma at roughly 70 characters.
  // At width 88 the backwards hunt reaches it while `minLine` is under 70, and not above that.
  // At a width that holds the whole sentence it does not matter.
  const sentence = `${'mot '.repeat(15)}virgule, ${'suite '.repeat(8)}fin.`;

  it('breaks a sentence the width cannot hold', () => {
    expect(format(sentence, { width: 88 }).split('\n')).toHaveLength(2);
  });

  it('leaves the same sentence whole when the width holds it', () => {
    expect(format(sentence, { width: 140 }).split('\n')).toHaveLength(1);
  });

  /**
   * A sentence-final mark is a boundary, so `!` and `?` belong to the set beside `.;:,—»)`.
   * `emit` splits per sentence,
   * so these marks appear mid-sentence only in a quotation or a parenthetical.
   * A wrap that ignored them there would fill to the column.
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
   * Filling to the width can leave the last word alone on its line, so the cut has to move.
   *
   * When an earlier clause boundary exists, the repair takes it, even below `minLine`.
   * The floor stops an early boundary making an orphan head,
   * and a stranded tail is worse than that.
   *
   * When no boundary exists, the repair refills the two lines evenly.
   * The column chooses that break, so the formatter takes it only as a last resort.
   * Item 6 of the specification permits it.
   */
  it('takes a boundary below the floor rather than leaving the last word alone', () => {
    const lines = format(`court, ${'motmotmot '.repeat(3)}fin.`, { width: 40 }).split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe('court,');
    expect(lines[1].split(' ').length).toBeGreaterThan(1);
  });

  /**
   * Both sides of the repair's cut are bounded.
   * The licence fixture cannot show it, because it always has a late boundary to take.
   *
   * This sentence is 118 columns with one early comma and no other boundary.
   * Taking the comma gives a head of 9 and a tail of 108.
   * The tail passes the 100-column ceiling,
   * and the head is shorter than the 21-column strand the repair set out to remove.
   * So the comma is refused on both counts and a fill takes the break.
   */
  it('refuses a boundary that overruns the width or beats the strand it replaces', () => {
    const sentence =
      'Pourtant, la reconciliation complete des identifiants Keycloak et des comptes PeerTube demandait une passe exhaustive.';
    const lines = format(sentence, { width: 100 }).split('\n');
    expect(lines.map((line: string) => line.length)).toEqual([86, 31]);
    expect(lines[0]).not.toBe('Pourtant,');
  });

  /**
   * With no boundary anywhere, the column chooses the break whether the tail is stranded or not.
   * So the fill that leaves no orphan wins, and `minLine` applies to both of its ends.
   */
  it('fills to leave no orphan when no boundary can hold the break', () => {
    const lines = format(`${'motmotmot '.repeat(12)}fin.`, { width: 100 }).split('\n');
    expect(lines).toHaveLength(2);
    expect(lines.map((line: string) => line.length)).toEqual([89, 34]);
  });

  /** Where there is room for neither end, the strand stands. */
  it('leaves the strand when the sentence is too short to re-cut', () => {
    const lines = format(`${'motmotmot '.repeat(4)}fin.`, { width: 40 }).split('\n');
    expect(lines.map((line: string) => line.length)).toEqual([39, 4]);
  });

  /** SemBr rule 2 holds at every width. */
  it('never changes the rendered document, whatever the width', () => {
    for (const width of [40, 72, 88, 120, 200]) {
      expect(render(format(sentence, { width }))).toBe(render(sentence));
    }
  });
});

/**
 * The reference text: the MIT licence as a Markdown document, in `fixtures/licence.md`.
 *
 * MIT's grant is one sentence of some seventy words with eight comma-separated clauses.
 * It ships hard-wrapped at about 78 columns: six lines,
 * none of them ending where the sentence turns.
 *
 * The file holds the document and no provenance header.
 * The other fixtures carry theirs in an HTML comment, which `htmlFlow` skips.
 * Here a header would still move the line counts these tests assert.
 *
 * A test that pins a known defect asserts the current output, not the target.
 * Fixing the defect turns that test red on purpose.
 */
describe('the reference text — the MIT licence, reflowed', () => {
  const licence = readFileSync(new URL('./fixtures/licence.md', import.meta.url), 'utf8');

  it.each(CEILINGS)('leaves the rendered licence identical at %i columns', (width) => {
    // The words of a licence are the artefact:
    // a reflow that altered one would be a modified licence.
    expect(render(format(licence, { width }))).toBe(render(licence));
  });

  /**
   * Nothing passes the ceiling, and nothing is under `minLine`.
   * When no boundary is available the repair fills instead of exceeding the ceiling.
   * The strand that the fill replaces is a break the column chose too.
   *
   * The licence's copyright sentence is 126 columns with no comma, so the column chooses its break.
   * It is a sentence to rewrite, and `sembr-format`'s report points at such lines.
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
   * The source breaks the grant five times, on `copy`, `deal`, `rights`, `sell` and `is`.
   * None of those is where the sentence turns.
   * The reflow breaks it five times too, each time on a clause boundary.
   *
   * The backwards hunt must reach back as far as `minLine` for this:
   * a shorter lookback leaves some of these lines ending on `and` or `the`.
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
    // 20 source lines, broken at a column. A wider ceiling means fewer breaks.
    // At 120 the source's break after `MERCHANTABILITY,` fits, so it is kept as the author's.
    const counts = CEILINGS.map((width) => format(licence, { width }).split('\n').length);
    expect(counts).toEqual([19, 18]);
  });

  /**
   * The function-word tell, which `STYLE-GUIDE.md` specifies.
   * A line ending on an article, a preposition or a conjunction broke mid-clause,
   * since no clause ends there.
   * `SEMBR003` cannot see it, because that rule reads where a sentence starts.
   *
   * One tell is left, and no geometry can remove it.
   * The copyright sentence has no internal punctuation, so the column chooses any break in it.
   */
  it.each(CEILINGS)('ends one line on a function word, at %i columns', (width) => {
    const tells = format(licence, { width })
      .split('\n')
      .filter((line: string) => /\s(and|or|the|of|to|in|a|an|for|with|that)$/i.test(line));
    expect(tells).toHaveLength(1);
    // This sentence holds no comma, so no boundary could take the break.
    expect(tells[0]).toContain('The above copyright notice');
  });
});

/**
 * The French spacing is a single-line substitution that preserves the render,
 * so the formatter applies it.
 * Otherwise a reflowed document would satisfy `SEMBR003` and still fail `SEMBR002`.
 * Sharing the corrector lets `lockstep` assert every enforcing rule.
 *
 * A repository that wants ordinary spaces sets `SEMBR002: false`, and the formatter reads it there.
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
   * A mark inside a link's text is prose, and the rule reports it there.
   * `MASKED_SPANS` carries `resource`, the `(destination)` half only.
   * Link text stays visible because a sentence can end in it.
   * The formatter masks the same half, or it leaves a document its own `SEMBR002` still reports.
   */
  it('substitutes inside a link text, where the rule reads', async () => {
    const source = 'Voir [la règle : stricte](https://exemple.fr/a) pour le détail ici.';
    const out = format(source, { width: 100 });
    expect(await check('SEMBR002', out)).toHaveLength(0);
    expect(out).toContain('la règle\u00a0: stricte');
    expect(render(out)).toBe(render(source));
  });

  /**
   * A full reference states its key in the second bracket, which the rule masks as `reference`.
   * The formatter masks it too.
   * A non-breaking space written into the key stops the label matching its definition.
   * The render then changes and the file is refused.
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
   * An attribute value is not prose: an `id`,
   * an `href` or a `data-*` read by a selector is a literal.
   * The formatter masks a tag whole, attributes included, as `SEMBR002` masks `htmlText` whole.
   * The render check cannot catch a substitution there, because `render` collapses runs of `\s`.
   */
  it('leaves a mark inside an inline HTML attribute alone', () => {
    const source = 'Un <span data-x="a : b">texte</span> ici, dans une phrase un peu plus longue.';
    expect(format(source, { width: 100 })).toBe(source);
  });

  /**
   * The control: a `<` that opens no tag is prose.
   * Masking from it to the next `>` would swallow a clause.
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
    // `exemple :` is one token, so no width can put the mark alone at the head of the next line.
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
 * A configured abbreviation must reach the formatter,
 * or the two tools disagree about where a sentence ends.
 * The rule then reports a document clean while the reflow breaks it mid-sentence.
 *
 * `lockstep` cannot catch this.
 * It asserts that the rules accept what the formatter emits,
 * and the rule says nothing about a line ending where it sees no sentence end.
 */
describe('format — the abbreviations a configuration states', () => {
  // `p.` is shipped in `DEFAULT_ABBREVIATIONS` and `fig.` is not.
  // So one fixture pins two claims: the declared list is honoured, and it adds to the shipped one.
  // A list that replaced the shipped one would break after `p.`.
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

  /** `e.g.` and `i.e.` never end a sentence, so the shipped list holds them. `etc.` can, so it does not. */
  it.each([['e.g.'], ['i.e.']])('knows %s without a declaration', async (abbreviation) => {
    const source = `Use one tool, ${abbreviation} Vale for prose, and keep the rest of the sentence on its line.`;
    expect(format(source, { width: 200 })).toBe(source);
    expect(await check('SEMBR003', `# T\n\n${source}\n`)).toHaveLength(0);
  });
});

/**
 * The second reference text: the *Déclaration des droits de la femme et de la citoyenne*,
 * Olympe de Gouges, 1791, in `fixtures/ddfc.fr.md`.
 *
 * The licence cannot stand in for it.
 * The licence is English, so `SEMBR002` finds nothing in it,
 * and its clause marks are commas and a single `:`.
 * This is French prose as Wikisource transcribes it,
 * with the ordinary spaces before `;` and `:` that French typography forbids.
 * The fixture is not edited to produce that spacing.
 *
 * It is also the only fixture that the rule's fix and the formatter both run on, in that order.
 * The fix corrects the spacing, the formatter reflows, and the render holds through both.
 *
 * The file's provenance sits in an HTML comment above the title,
 * and every test reads the document without it.
 * The rules skip an HTML block, so their counts would not move.
 * The line counts and the `prose` filter would.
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
    [100, 136],
    [120, 125],
  ])('reflows into %i-column lines, %i of them', (width, lines) => {
    expect(format(declaration, { width }).split('\n')).toHaveLength(lines);
  });

  it.each(CEILINGS)('leaves no line under the minimum at %i columns', (width) => {
    expect(prose(format(declaration, { width })).filter((l) => l.length < DEFAULTS.minLine)).toEqual([]);
  });

  /**
   * The subtitle is one emphasis span of 108 columns, masked whole.
   * `wrap` splits the restored token into its words when the span cannot fit behind the
   * line's continuation prefix.
   * At 100 it cannot fit, so it breaks.
   * At 120 it fits, so it stays one token.
   *
   * `contPrefix` is empty for a top-level paragraph,
   * so here the span is compared against the width.
   * A span under a list marker is measured behind the marker.
   */
  it('breaks the subtitle where it cannot fit, and leaves it whole where it can', () => {
    const over = (width: number) => prose(format(declaration, { width })).filter((l) => l.length > width);
    // The line the span opens on. Its continuation does not hold these words,
    // so a break shows as this line being shorter than the span.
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
   * The source carries 18 ordinary spaces before a `;` or a `:`, and 5 sentences that end mid-line.
   */
  it('counts the ordinary spaces and the sentences that end mid-line', async () => {
    expect(await tally(declaration)).toEqual({ SEMBR002: 18, SEMBR003: 5 });
  });

  /**
   * The fix runs first, then the formatter: the order a French document needs.
   * The fix inserts the 18 non-breaking spaces:
   * 4 × U+00A0 before a `:` and 14 × U+202F before a `;`.
   * The reflow then breaks on those same marks.
   *
   * The breaks left are those `wrap` filled to the width,
   * where a sentence holds no boundary within reach.
   * Item 6 of the specification permits them.
   * `SEMBR005` reports the 4 that end on a function word.
   * One of the 4 is the break inside the subtitle, which the column chose.
   * The rule does not see one more, which ends on `toute`, a word its list does not hold.
   */
  it('fixes the spacing, then reflows, and the render holds through both', async () => {
    const spaced = await fix('SEMBR002', declaration);
    // Escaped, not typed: both characters are invisible in a source file.
    expect([...spaced].filter((c) => c === '\u00a0')).toHaveLength(4);
    expect([...spaced].filter((c) => c === '\u202f')).toHaveLength(14);

    const out = format(spaced, { width: 100 });
    expect(render(out)).toBe(render(declaration));
    expect(await tally(out)).toEqual({ SEMBR005: 4 });
  });
});

/**
 * The second doctrine, `semantic-breaks-only`:
 * the column decides whether to break, the meaning decides where.
 * Two whole sentences may share a line if they fit.
 *
 * It is a deliberate deviation from item 4 of the specification,
 * whose MUST puts a break after every sentence.
 * The deviation gives up the benefit the specification states for that item:
 * a change to one sentence shows as a change to one line.
 */
describe('format — packing sentences', () => {
  const STYLE = { packSentences: true, width: 120 };

  /** Two sentences of 28 and 65 columns: 94 joined, under the ceiling. */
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
   * A sentence end is the specification's MUST and a clause end only its SHOULD.
   * So when both fit, the sentence end wins,
   * even though the later comma would fill more of the line.
   * Otherwise a line holds one whole sentence plus a fragment of the next.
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
   * Packing is measured on the restored text, not the masked one.
   * `mask` stands a code span or an emphasis run behind a placeholder of three characters,
   * so a masked group measures narrower than the line it becomes.
   * Three emphasis runs in 88 columns tell the two measurements apart:
   * masked, the text reads as 66.
   */
  it('measures a group restored, so emphasis and code spans count their real width', () => {
    const marked = '**Vale** enforces the prose rules. Install the **Google** or **Microsoft** package here.';
    expect(marked).toHaveLength(88);
    expect(format(marked, { ...STYLE, width: 90 }).split('\n')).toHaveLength(1);
    // At 86 the restored line does not fit, so the two sentences stay apart.
    expect(format(marked, { ...STYLE, width: 86 }).split('\n')).toHaveLength(2);
  });

  /**
   * A line holds several sentences only if each is whole and fits on it.
   * The tail of a sentence that wrapped is not a sentence, so it takes none behind it.
   *
   * At 60 columns the first sentence wraps, and the two short ones share the next line.
   */
  it('starts a fresh line after a sentence that wrapped', () => {
    const text =
      'Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda, mu nu xi omicron pi rho sigma tau. Short one. Two.';
    expect(
      format(text, { ...STYLE, width: 60 })
        .split('\n')
        .slice(1),
    ).toEqual(['lambda, mu nu xi omicron pi rho sigma tau.', 'Short one. Two.']);
  });

  it('keeps the width over sentences that have to wrap', () => {
    const text =
      'Premiere phrase assez longue pour depasser la largeur toute seule, avec une virgule. Deuxieme phrase, elle aussi un peu longue, pour voir.';
    const lines = format(text, { ...STYLE, width: 50 }).split('\n');
    expect(lines.every((line: string) => line.length <= 50)).toBe(true);
    expect(lines.length).toBeGreaterThan(2);
  });

  /**
   * Packing joins whole sentences and nothing else.
   * Each sentence is broken as `one-sentence-per-line` breaks it.
   * A sentence never starts on a line it cannot finish,
   * so a line never fills to the width and cuts the next sentence at the column.
   */
  it('breaks each sentence as the conformant doctrine does, then joins whole ones', () => {
    const text =
      'The earlier draft needed a third state there: a deadline sitting legitimately months past its date would have made the published alert rule cry through the whole wait. That whole problem is gone. One alarm, one meaning.';
    expect(format(text, STYLE)).toBe(
      [
        'The earlier draft needed a third state there:',
        'a deadline sitting legitimately months past its date would have made the published alert',
        'rule cry through the whole wait.',
        'That whole problem is gone. One alarm, one meaning.',
      ].join('\n'),
    );
  });

  /**
   * `shortSentence` is the longest sentence that may share a line.
   * Short ones pack up to the width, and a longer one keeps a line of its own.
   */
  /**
   * A break the source put between two sentences is the author's, and packing never undoes it.
   * Sentences the source put on one line stay there while they fit.
   * Only a run whose sentences end mid-line, such as a paragraph wrapped at a column,
   * is broken sentence by sentence.
   */
  describe('the breaks the source chose', () => {
    it('never joins two sentences the source put on separate lines', () => {
      expect(format('Short one.\nShort two.', STYLE)).toBe('Short one.\nShort two.');
    });

    it('keeps on one line the sentences the source put there, while they fit', () => {
      expect(format(TWO, { ...STYLE, shortSentence: 20 })).toBe(TWO);
      expect(format('Une. Deux.\nTrois.', STYLE)).toBe('Une. Deux.\nTrois.');
    });

    it('reads a paragraph wrapped at a column as one run', () => {
      const wrapped =
        'This is the core of the guide. Each mark\nanswers one question. If none applies, use plain\ntext.';
      expect(format(wrapped, STYLE)).toBe(wrapped.replaceAll('\n', ' '));
    });
  });

  /**
   * `shortSentence` is the longest sentence that may share a line,
   * in a run the source did not already lay out on one line.
   * Here the run spans 154 columns: it cannot stay on one line.
   */
  describe('the short sentence limit', () => {
    const A = 'This is the core of the guide.';
    const B = 'Each mark answers one question, and only one of them.';
    const C = 'If none of the marks applies, use plain text and move on to the next.';
    const RUN = `${A} ${B} ${C}`;

    it('packs any sentence that fits, when no limit is set', () => {
      expect(format(RUN, STYLE)).toBe(`${A} ${B}\n${C}`);
    });

    it('gives a sentence over the limit a line of its own', () => {
      expect(format(RUN, { ...STYLE, shortSentence: 40 })).toBe(`${A}\n${B}\n${C}`);
    });
  });

  it('never changes the rendered document', () => {
    for (const source of [TWO, '# T\n\n- un. deux.\n\n> trois. quatre.\n']) {
      expect(render(format(source, STYLE))).toBe(render(source));
    }
  });
});

/**
 * Where a long sentence breaks.
 * A colon, a semicolon or a dash closes more than a comma does,
 * so the formatter prefers one of them to a later comma.
 */
describe('format — the strongest boundary that fits', () => {
  it('breaks after a colon rather than after the first item of the list it opens', () => {
    const text =
      '`sembr-format` reads three settings of `SEMBR003` from the same configuration: `style`, `short_sentence` and `abbreviations`.';
    expect(format(text, { width: 120 }).split('\n')[0]).toMatch(/configuration:$/);
  });
});

/**
 * `sentence-splitter` never ends a sentence after a number, because `1.` may number a list.
 * In running text, a number, a full stop and a capital end one sentence and open the next.
 */
describe('format — a sentence that ends on a number', () => {
  const TEXT =
    'Five such cases were run through `sembr-format` at a ceiling of 100. All five were rewritten, and the output was identical.';

  it('ends the sentence after the number', async () => {
    expect(format(TEXT, { width: 120 }).split('\n')[0]).toMatch(/100\.$/);
    expect(await check('SEMBR003', `# T\n\n${TEXT}\n`)).toHaveLength(1);
  });

  it('does not end it when a lowercase word follows', () => {
    expect(format('It ran at a ceiling of 100. then it stopped.', { width: 120 })).toBe(
      'It ran at a ceiling of 100. then it stopped.',
    );
  });
});

/**
 * A break the source put at a boundary of meaning is the author's, and the reflow keeps it.
 * A break that falls mid-clause, as a column leaves it, is joined and wrapped again.
 */
describe('format — the clause breaks the source chose', () => {
  const CLAUSE =
    'With that list in hand, the inverse rule took a dozen lines:\nreport a non-breaking space that no mark requires.';

  it('keeps a break after a clause, under either style', () => {
    expect(format(CLAUSE, { width: 120 })).toBe(CLAUSE);
    expect(format(CLAUSE, { width: 120, packSentences: true })).toBe(CLAUSE);
  });

  it('joins a break that falls mid-clause', () => {
    expect(format('The inverse rule took a dozen\nlines to write.', { width: 120 })).toBe(
      'The inverse rule took a dozen lines to write.',
    );
  });

  /** The clause break is kept, and the sentence it falls in starts a line of its own. */
  it('never starts a sentence with a kept break on a line it shares', () => {
    expect(format('Une. Deux, trois,\nquatre.', { width: 120, packSentences: true })).toBe(
      'Une.\nDeux, trois,\nquatre.',
    );
  });

  /** A line longer than the width was not laid out for it, so the comma it ends on is not a choice. */
  it('reflows a clause break the source put on a line wider than the width', () => {
    const wide = 'A source line that runs well past a narrow width, and ends on a comma,\nthen goes on.';
    expect(format(wide, { width: 40 }).split('\n')).not.toContain('then goes on.');
  });
});
