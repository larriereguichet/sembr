<!--
A frozen copy of this package's README at 0.4.0, and deliberately not kept in step with it.

What it carries that the prose fixtures do not is Markdown *structure*: tables, fenced
blocks, nested lists, inline and reference links, headings at four levels. The golden
harness needs a document the formatter must walk without damaging, and the four prose
fixtures are all one shape — paragraphs.

Frozen for two reasons, and the second is the load-bearing one.

A golden over a live file churns on every prose edit, and that churn reads as a behaviour
change. That much is a nuisance.

**And the formatter is a fixpoint.** Reflowed at 100 this file changes 428 lines; reflowed
again, none. So once the pending reflow of the live README lands, a golden
reading that file would pass byte-for-byte while exercising *no* decision of `wrap` at all.
The test would go quietly hollow, which is worse than churn, and nothing would say so.

Growing this corpus is therefore a deliberate act: copy, regenerate, review the diff.
-->

# markdownlint-rule-sembr

Five [markdownlint](https://github.com/DavidAnson/markdownlint)
rules in support of [semantic line breaks](https://sembr.org):
breaking a line at a boundary of meaning rather than at a fixed column.

Where that boundary falls is a question of meaning, and no rule answers it.
These check what a machine can decide around the break.

| Rule | Alias | Fixable |
| --- | --- | --- |
| [`SEMBR001`](#sembr001---line-starts-with-punctuation-that-belongs-to-the-previous-line) | `sembr-orphan-punctuation` | |
| [`SEMBR002`](#sembr002---ordinary-space-where-french-typography-requires-a-non-breaking-one) | `sembr-non-breaking-space` | ✓ |
| [`SEMBR003`](#sembr003---semantic-line-break-style) | `sembr-break-style` | ✓ |
| [`SEMBR004`](#sembr004---a-code-span-is-split-across-lines) | `sembr-split-inline-span` | |
| [`SEMBR005`](#sembr005---a-line-ends-on-a-function-word-so-the-break-fell-mid-clause) | `sembr-column-chosen-break` | |

## Install

```sh
npm install --save-dev markdownlint-rule-sembr
```

Node 22 or later, which is what `markdownlint-rule-helpers` requires.

In `.markdownlint-cli2.jsonc`:

```jsonc
{
  "customRules": ["markdownlint-rule-sembr"],
  "config": {
    // One sentence per line is a target more often than a starting point: on an
    // existing repository it reports every wrapped paragraph at once. Turn it on
    // when the reflow is done; `sembr-report` gives the figure meanwhile.
    "SEMBR003": false
  }
}
```

**The rules are opt-out, not opt-in.** Loading `customRules` enables all five,
as it does for any markdownlint rule: with `"default": true`,
or with no `config` at all, they are on.
Name the ones you do not want.

## Rules

### `SEMBR001` - Line starts with punctuation that belongs to the previous line

Tags: `whitespace`, `sembr`

Aliases: `sembr-orphan-punctuation`

A line opening on `:` `;` `!` `?` `»` `,` or `)` is a break made one character too
early.
The punctuation closes what the previous line said, and reading it alone at the start of
a line costs the reader a beat.

```markdown
<!-- Triggers -->
Une phrase coupée
: trop tôt.

<!-- Passes -->
Une phrase coupée :
au bon endroit.
```

### `SEMBR002` - Ordinary space where French typography requires a non-breaking one

Tags: `whitespace`, `sembr`

Aliases: `sembr-non-breaking-space`

Fixable: violations can be fixed by tooling

French puts a space before `;` `:` `!` `?` `%` and inside `«` `»`,
and that space must not break.
Written as an ordinary space, a renderer is free to end the line there and leave the
punctuation stranded at the start of the next one.

One rule serves both languages: an ordinary space in front of that punctuation is a
mistake in French and does not occur in English at all.

The fix inserts the right character — U+00A0 before `:` and inside the quotation marks,
U+202F (thin) before `;` `!` `?` `%`.

```markdown
<!-- Triggers -->
Deux règles : une ; et une autre !

<!-- Passes: the same line, with the spaces before the punctuation
     replaced by U+00A0 and U+202F -->
```

> [!NOTE]
> Those characters are invisible in a source file.
> Some teams would rather keep ordinary spaces in Markdown and apply French spacing when
> rendering; this rule is off in such a repository, which is what `"SEMBR002": false` is
> for.

### `SEMBR003` - Semantic line break style

Tags: `sembr`

Aliases: `sembr-break-style`, `sembr-one-sentence-per-line`

Parameters:

- `style`: which break doctrine to enforce (`string`, default `one-sentence-per-line`)
- `abbreviations`: full stops that do not end a sentence (`string[]`, default `[]`),
  read by `sembr-format` from this same key

Fixable: violations can be fixed by tooling

Two doctrines, one rule with a `style`,
which is markdownlint's own answer to a subject with more than one convention —
`MD003 heading-style`, `MD004 ul-style`, `MD048 code-fence-style`.
The second alias is the rule's old name, kept so a configuration written
against an earlier version still resolves, the way `MD025` carries both
`single-title` and `single-h1`.

| `style` | |
| --- | --- |
| `one-sentence-per-line` | The specification: a sentence ends, the next one starts a line. The default |
| `semantic-breaks-only` | The weaker reading: the column decides *whether* to break, the meaning decides *where*, so two whole sentences may share a line if they fit. A deliberate deviation from item 4 |

Under `semantic-breaks-only` this rule **stands aside** rather than checking.
Judging whether a break had something better to take needs the column,
and a rule sees only its own configuration entry —
it cannot read `MD013.line_length`.
`sembr-format` can, and does, so there the formatter is the enforcement.
The cost is that nothing lints your breaks under that doctrine:
a hand-edited document drifts until someone reruns the formatter.
A `line_length` on this rule is a request for the gate as well, which is not written,
and is refused rather than passing silently.

An unknown `style` is reported rather than read as the default,
and `sembr-format` refuses the file rather than writing it,
because it decides how a whole tree gets written:
`semantic-break-only`, one letter off, used to reflow everything
one sentence per line and exit 0.

`SEMBR003: false` is refused the same way, having asked for no doctrine at all,
and so is a configuration the reader cannot parse —
there is no default to fall back to that the file did not decline.
A typed `--style` passes the first, and `--ceiling` with `--style` the second:
between them they are everything a configuration settles that has no safe default.

The default enforces the one **MUST** of the specification about where a break falls.
Sentence boundaries come from
[sentence-splitter](https://github.com/textlint-rule/sentence-splitter),
which already knows about abbreviations, decimals and quotation marks.
Its list is English, so this package adds a French one —
`p.`, `ex.`, `cf.`, `réf.`, `env.`, `M.`, `Mme`, `éd.` —
and `abbreviations` adds to both rather than replacing them.
`sembr-format` reads that key out of your configuration as well,
because a list only this rule could see bought a break the reflow made
and the rule then had nothing to say about.

The fix repeats whatever prefix keeps the line in its block — a blockquote marker,
the indentation of a list item.

```markdown
<!-- Triggers -->
La première. La seconde.

<!-- Passes -->
La première.
La seconde.
```

Headings are left alone: a heading is one unit whatever punctuation it carries.

### `SEMBR004` - A code span is split across lines

Tags: `code`, `sembr`

Aliases: `sembr-split-inline-span`

A code span broken in two still renders, so nothing looks wrong —
but the identifier inside it can no longer be found by a search,
which is what people actually do with code in prose.

````markdown
<!-- Triggers -->
Call `myFunction(
argument)` here.

<!-- Passes -->
Call `myFunction(argument)` here.
````

### `SEMBR005` - A line ends on a function word, so the break fell mid-clause

Tags: `sembr-measure`

Aliases: `sembr-column-chosen-break`

Parameters:

- `function_words`: words a clause never ends on,
  added to the built-in English and French list (`string[]`, default `[]`)

Fixable: no — moving a break is reflowing, which is a formatter's job

The half `SEMBR003` cannot see.
That rule reads where a sentence *starts*,
so a line ending mid-clause is invisible to it,
and the two are different quantities:
a document wrapped at a column ends its lines on function words,
one not wrapped at all ends its sentences mid-line.
`sembr-report` gives both counts for your own documents.

A clause never closes on an article, a preposition, a conjunction or a pronoun,
so a line that ends on one broke where the column chose and not the meaning.
Punctuation after the word makes it a boundary, and the exemption applies there.
It applies to a paragraph's last line too, which ends because the paragraph does,
and to a line ending in a hard break,
which is the author's break and not the column's.

**It carries `sembr-measure`, not `sembr`, and that is deliberate.**
`sembr` is the switch for the rules that *enforce* the practice;
this one measures, and it cannot be a gate:
`sembr-format`'s last resort emits a column-chosen break on purpose
when a sentence holds no internal punctuation and the ceiling is in the way,
which item 6 of the specification permits.
A repository that turned this on as an error would be fighting its own `--fix`.
`sembr-report` counts by rule name rather than by tag, so it sees this either way —
which is what it is for.

One wart, named rather than hidden: markdownlint has no report-only rule,
so `"default": true` turns this one on like any other.
Switch it off there and read it through `sembr-report` instead.
This repository's own configuration does exactly that.

```markdown
<!-- Triggers -->
Une ligne qui finit sur le
mot suivant, ailleurs.

<!-- Passes -->
Une ligne qui finit sur le mot,
ailleurs.
```

## Reflowing a document

A lint rule can only edit the line it reports on, so `--fix` breaks after a sentence and
leaves the rest of the old wrapping where it was — one sentence per line,
and a staircase of short lines after it.
Reflowing means unwrapping the block first, which is a formatter's job.

```sh
npx sembr-format doc/*.md
```

It exits 0 when every file was processed, and 1 when at least one was skipped:
unreadable, under a configuration it refuses,
or left untouched because the reflow would change the render.
It exits 2 on a bad option or on no file at all, before it reads anything.

It joins each prose block, splits it into sentences, and wraps each one at the latest
boundary of meaning that fits — a clause end within reach, plain filling otherwise.
Headings, tables, code blocks and link definitions are copied through untouched.

It also inserts the non-breaking spaces `SEMBR002` reports, from that rule's own module,
which is one pass rather than two on French prose —
and the character is what then stops a line breaking before the mark.
A repository that would rather keep ordinary spaces says so where it says everything else,
`"SEMBR002": false`, and the formatter reads it there.

Here is the whole claim, on a document every repository holds.
MIT's warranty disclaimer ships hard-wrapped at about 78 columns,
three sentences over six lines, not one of them ending where the text turns:

```text
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

And at a ceiling of 100, every line ending on the clause it closes:

```text
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

### The column

| option | default | what it is |
| --- | --- | --- |
| `--ceiling` | 100 | the column limit: the default width, and what the report counts against |
| `--width` | the ceiling | the column a line aims at, for a document that wants shorter lines |
| `--min-line` | 30 | the shortest a wrapped line may be, at either end |
| `--style` | `SEMBR003`'s own | the break doctrine: `one-sentence-per-line` or `semantic-breaks-only` |

**The ceiling is read from your `markdownlint` configuration** when you pass no flag —
an explicit `MD013.line_length`, in the file `markdownlint` itself reads.
A repository that stated 120 there and 120 on this command line
would hold one fact in two places,
and the two drift the first time either moves.

The candidates are `markdownlint-cli2`'s own list in its own order,
and the reading is `markdownlint`'s own `readConfig` with cli2's parsers,
so every form it accepts is accepted here — JSONC, YAML, JSON, `.cjs`, `.mjs` —
and a top-level `extends` chain resolves.
A plain `.markdownlint.*` file wins over a `.markdownlint-cli2.*` one,
which is cli2's own precedence and not the order it searches in:
it finds the cli2 file first, then settles the rules with
`markdownlintConfig || markdownlintOptions?.config`.
The search climbs from **each file's own directory**,
because `markdownlint-cli2` settles the configuration per directory too:
`sembr-format docs/adr/*.md` run from the repository root
honours a `docs/adr/.markdownlint.json`,
or the formatter would write a column `MD013` rejects.
It stops at the repository root, the first ancestor holding a `.git`,
and does not climb at all where there is none:
unbounded, a `.markdownlint.json` in a home directory
could decide the column a checkout is reflowed to.

Only an explicit length counts: a configuration silent about `MD013`, or setting it to
`true` or `false`, has said nothing about the column,
and reading `markdownlint`'s built-in 80 out of that silence
would reflow a tree to a width nobody asked for.

The width is the ceiling itself and not the ceiling discounted by some margin,
because the hunt for a boundary runs *backwards* from the width.
Discounting would leave that margin of the limit permanently unused —
a break every `width` characters where the limit allowed more.

`--min-line` is one number forbidding one thing at both ends of a line:
the earliest a break may fall, so an early clause boundary cannot leave an orphan head,
and the shortest remainder the stranded-tail repair will accept.
There was a third option, a lookback bounding how far the hunt could run back,
and it was set too tight:
widening it moved more breaks onto a clause boundary,
cost a few lines over the limit, and left no new orphans.
The point where the gain stops is the point where the hunt's floor equals `--min-line`,
which is why there is no third number.

### The break doctrine

`sembr-format` obeys `SEMBR003`'s own `style`,
read from the same configuration as the column,
so the formatter and the linter cannot drift into different doctrines.
It reads that rule's `abbreviations` from there too,
for the same reason and with no flag to override it:
where a sentence ends is a property of the document's language,
not of one invocation.

```jsonc
"MD013": { "line_length": 120 },
"SEMBR003": { "style": "semantic-breaks-only", "abbreviations": ["fig.", "tab."] }
```

Under the default the formatter breaks after every sentence, which is the specification.
Under `semantic-breaks-only` it packs consecutive sentences while they fit the width,
so a break between two of them happens only when one is needed.
`--style` overrides the configuration for one run.

Packing greedily is why no ranking of boundaries is needed:
a group either fits and is emitted whole, or holds one sentence that overruns
and is then broken at a clause,
so every break between groups falls at a sentence end by construction.

A candidate is measured against the line the group will **end** on,
not against the whole group —
otherwise a group that once overran could take no further sentence,
however much room its last line had.

### No stranded tails

Filling to the width and stopping leaves the end of an overrunning sentence
alone on the next line, which is the very break SemBr objects to,
made by the formatter meant to end it.
So the last two lines are re-cut, in three preferences:

1. **a clause boundary**, including one the forward pass had already gone past;
2. **failing that, the two lines joined**, while that stays inside the ceiling;
3. **failing both, a plain fill** that leaves neither end short.

The third is a break chosen by the column, and the instinct is that the spec forbids
one.
It does not: item 6 permits a break "in order to clarify grammatical structure or satisfy
line length constraints",
and its only MUST NOT here is item 2, the rendered output.
Preferring a boundary is this tool's bias rather than a conformance rule —
and the stranded tail the fill replaces is a column-chosen break too,
being the remainder of the forward fill.
With no boundary to be had and the ceiling in the way,
both options are the column's, and the one without an orphan wins.
A sentence that reaches there holds no internal punctuation at all,
and is one to rewrite rather than to wrap.

Short is measured in columns, and the threshold is `--min-line`.
A token count would be the same notion in a second unit:
at a width of 80 a three-word tail can span twelve columns
where every other line is guaranteed thirty.
`--min-line` bounds only the breaks the **column** chose, never the ones the meaning
chose:
a clause ending after six columns earns its own line, which is what semantic line breaks
are.

**It renders both versions and compares them before writing anything**,
and refuses the file if they differ.
That is not ceremony: writing it turned up a blockquote continuation losing its marker,
a break that left `**` preceded by a space (which stops being emphasis),
a bare `>` line silently merging two paragraphs, and a sentence split inside
`` `overdueMinors !== 0` `` — the splitter does not know Markdown,
so the atoms are masked before it runs.

## Measuring the gap

Turning a rule off hides the one number that decides when to turn it back on.
`markdownlint-cli2` merges the directory's own configuration into whatever `--config` passes,
so the `false` wins and the CLI can only ever report nothing.

```sh
npx sembr-report doc/*.md
```

It reads the rules through the `markdownlint` library, which takes nothing from the
filesystem, and prints what each one would say.
From a checkout of this package, `npx sembr-report src/fixtures/*.md` prints:

```text
    5  src/fixtures/corpus.fr.md  (SEMBR002 4, SEMBR003 1)
    4  src/fixtures/corpus.md  (SEMBR003 3, SEMBR005 1)
   23  src/fixtures/ddfc.fr.md  (SEMBR002 18, SEMBR003 5)
    4  src/fixtures/licence.md  (SEMBR003 1, SEMBR005 3)

36 in 4 of 4 file(s) — SEMBR002 22, SEMBR003 10, SEMBR005 4
```

`SEMBR005` appears there although this repository's own configuration turns it off:
the report counts every rule the package ships,
including the ones a configuration disables —
a comment in the document as much as a file on disk,
since `markdownlint-configure-file` and `markdownlint-disable`
would otherwise silence it from the inside.
The rows come back in the order you asked for them, so two reports can be read side by side.
It is a report and not a gate, so it exits 0 whatever it finds — gating is what markdownlint
already does; it exits 1 only on no argument, a path it cannot read, or a missing
`markdownlint`, which is an optional peer dependency here.

## Against the specification

[SemBr 1.0](https://sembr.org) states thirteen rules.
What this package covers, and what it does not:

| Spec | | Here |
| --- | --- | --- |
| 4 | A break **MUST** occur after a sentence | `SEMBR003` with its default `style` — the only MUST about placement, fixable with `--fix`, and what `sembr-format` produces by default. Its `semantic-breaks-only` style deviates from this item on purpose, and says so |
| 2 | A break **MUST NOT** alter the rendered output | Checked against the renderer: the tests apply the fixes and the reflow to the fixtures and compare both renderings, whitespace collapsed as HTML collapses it, and `sembr-format` repeats the comparison before it writes a file |
| 9 | A break **MUST NOT** occur within a hyphenated word | By construction: the formatter splits a sentence into tokens on spaces and the fix replaces the whitespace after a sentence, so no break can fall inside a hyphenated word |
| 12, 13 | 80 characters **RECOMMENDED**, longer lines allowed for links and code | Not this package's business: `MD013` with `strict: false` already says exactly that |
| 5 | A break **SHOULD** occur after an independent clause (`,` `;` `:` `—`) | **No rule.** Deciding whether a comma separates independent clauses is the part no rule answers — but `sembr-format` prefers those marks whenever it must break, and `SEMBR005` counts the lines that end on a function word instead |
| 1, 3, 6, 7, 8, 10, 11 | MAY and SHOULD, on grouping and emphasis | Editorial: not machine-checkable |

`SEMBR001`, `SEMBR002` and `SEMBR004` are outside the specification.
It says where a break should fall; they say what a break must not damage on its way.
`SEMBR005` is outside it too, and in the other direction:
it measures how often a break fell where the column chose rather than the meaning,
which the specification permits (item 6) and a stricter house style need not.

## What the rules do not read

They run on the micromark token stream, so fenced and indented code blocks,
HTML blocks and tables are skipped whole, and code spans, link destinations,
reference labels, link definitions, autolinks, inline HTML and images are masked
inside a line before any rule sees it.
Link *text* stays visible: it is prose, and a sentence can end in it —
unless it is also the link's key, which a shortcut `[key]` and a collapsed `[key][]`
reference have no second bracket to hold.
There the text is prose to the reader and an identifier to the parser at once,
and a character written into it unresolves the link,
so it is masked like any other key.

## Issues and patches

The repository and its [issue tracker](https://codeberg.org/lutangar/markdownlint-rule-sembr/issues)
live on [Codeberg](https://codeberg.org/lutangar/markdownlint-rule-sembr).
The GitHub repository is a mirror:
it accepts neither issues nor pull requests.

## Licence

[MIT](LICENSE).
