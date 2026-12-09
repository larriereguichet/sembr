# markdownlint-rule-sembr

Five [markdownlint](https://github.com/DavidAnson/markdownlint)
rules for [semantic line breaks](https://sembr.org), and two commands.

A semantic line break ends a line where the meaning turns, not at a fixed column.
No rule can decide where the meaning turns. These rules check what a machine can decide around a break.
`sembr-format` reflows a document, and `sembr-report` counts what the rules would say.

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

In `.markdownlint-cli2.jsonc`:

```jsonc
{
  "customRules": ["markdownlint-rule-sembr"],
  "config": {
    // On an existing repository this rule reports every wrapped paragraph.
    // Turn it on once the documents are reflowed. Until then, `sembr-report` gives the count.
    "SEMBR003": false
  }
}
```

Loading `customRules` turns on all five rules, as markdownlint does for any rule. Set a rule to `false` to turn it off.

## Rules

### `SEMBR001` - Line starts with punctuation that belongs to the previous line

Tags: `whitespace`, `sembr`

Aliases: `sembr-orphan-punctuation`

A line must not start with `:` `;` `!` `?` `»` `,` or `)`.
That punctuation closes the previous line and belongs at its end.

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

French puts a space before `;` `:` `!` `?` `%` and inside `«` `»`. That space must be non-breaking.
With an ordinary space, a renderer may end the line there and start the next one on the punctuation.

The rule needs no language setting: English does not put a space there at all.

The fix inserts U+00A0 before `:` and inside the quotation marks,
and U+202F (thin) before `;` `!` `?` `%`.

```markdown
<!-- Triggers -->
Deux règles : une ; et une autre !

<!-- Passes: the same line, with the spaces before the punctuation
     replaced by U+00A0 and U+202F -->
```

> [!NOTE]
> Those characters are invisible in a source file.
> If you prefer ordinary spaces in the source and apply French spacing when rendering,
> turn the rule off with `"SEMBR002": false`.

### `SEMBR003` - Semantic line break style

Tags: `sembr`

Aliases: `sembr-break-style`, `sembr-one-sentence-per-line`

Parameters:

- `style`: the break style to enforce (`string`, default `one-sentence-per-line`)
- `abbreviations`: full stops that do not end a sentence (`string[]`, default `[]`)
- `short_sentence`: the longest sentence that may share a line, in columns (`number`, no default).
  Only `semantic-breaks-only` reads it.

Fixable: violations can be fixed by tooling

| `style` | What it asks |
| --- | --- |
| `one-sentence-per-line` | A new sentence starts a new line. This is item 4 of the specification, and the default |
| `semantic-breaks-only` | Short sentences may share a line. A long sentence keeps a line of its own, and breaks at a boundary of meaning. This deviates from item 4 on purpose |

`sembr-one-sentence-per-line` is the old name of the rule. It still works.

With the default style, the rule reports a sentence that starts in the middle of a line.
The fix breaks the line there and repeats the prefix of the block:
a blockquote marker, or the indentation of a list item.
Headings are not checked.

Sentence ends come from [sentence-splitter](https://github.com/textlint-rule/sentence-splitter),
which knows abbreviations, decimals and quotation marks.
Its abbreviation list is English, and it lacks `e.g.` and `i.e.`.
This package adds those two, and a French list:
`p.`, `ex.`, `cf.`, `réf.`, `env.`, `M.`, `Mme`, `éd.`.
It does not add `etc.`, because `etc.` can end a sentence.
`abbreviations` adds to all of them. `sembr-format` reads the same key.

With `semantic-breaks-only`, the rule checks nothing.
It would need the line length, and a markdownlint rule sees only its own configuration:
it cannot read `MD013.line_length`.
`sembr-format` can, so the formatter applies that style and nothing lints it.
A document edited by hand drifts until you run the formatter again.

Three configurations are refused, with an error and no fallback to the default:

- an unknown `style`, such as `semantic-break-only` with a letter missing;
- a `line_length` on this rule, which it cannot honour;
- for `sembr-format` only, `"SEMBR003": false` or a configuration file it cannot parse.

`sembr-format` writes a whole tree in one style, so it does not guess one.
Pass `--style` to run it without a readable `SEMBR003` entry,
and `--ceiling` as well when the configuration file cannot be parsed.

```markdown
<!-- Triggers -->
La première. La seconde.

<!-- Passes -->
La première.
La seconde.
```

### `SEMBR004` - A code span is split across lines

Tags: `code`, `sembr`

Aliases: `sembr-split-inline-span`

A code span broken across two lines still renders correctly.
But a search for the identifier no longer finds it in the source.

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

Fixable: no. Moving a break is a reflow; use `sembr-format`.

A clause does not end on an article, a preposition, a conjunction or a pronoun.
A line that ends on one was broken by the column, in the middle of a clause.

The rule does not report:

- a function word followed by punctuation, which is a boundary;
- the last line of a paragraph;
- a line that ends with a hard break.

`SEMBR003` does not see these lines: it reads where a sentence starts, not where a line ends.

> [!WARNING]
> This rule measures. Do not use it as a gate.
> When a long sentence has no internal punctuation,
> `sembr-format` has to break it at the column, which item 6 of the specification permits.
> The rule would then report the output of the formatter.

For that reason its tag is `sembr-measure`, not `sembr`.
`"default": true` still turns it on, as an error. Set `"SEMBR005": "warning"`: it then reports and fails nothing.
`sembr-report` counts it either way.

```markdown
<!-- Triggers -->
Une ligne qui finit sur le
mot suivant, ailleurs.

<!-- Passes -->
Une ligne qui finit sur le mot,
ailleurs.
```

## Reflowing a document

`markdownlint --fix` edits only the line a rule reports.
It breaks after a sentence and leaves the old wrapping after it, as a staircase of short lines.
`sembr-format` rewrites the whole block.

```sh
npx sembr-format doc/*.md
```

| Exit code | Meaning |
| --- | --- |
| 0 | every file was processed |
| 1 | at least one file was skipped: unreadable, under a refused configuration, or its render would change |
| 2 | a bad option, or no file given; nothing was read |

A file your `.markdownlint-cli2.*` configuration leaves out is not touched, even when you pass it.
That covers its `ignores`, and the files git ignores when it sets `gitignore`.
The file is named on stderr and fails nothing, so a hook can pass every staged file.

For each block of prose, it splits the text into sentences and wraps each one.
A line breaks at the strongest boundary of meaning that fits:
a sentence end, then a colon, a semicolon or a dash, then a comma.
When a line holds no boundary, it is filled to the width.

A break you put after a boundary is yours, and the formatter keeps it.
A break that falls mid-clause, as a column leaves it, is joined and wrapped again.
A break counts as yours only on a line that fits the ceiling.
Headings, tables, code blocks and link definitions are copied as they are.

It never writes a file whose rendered HTML would change.
It renders the document before and after, compares the two, and skips the file if they differ.

A break never falls inside a code span, a link or an image.
It falls inside an emphasis span only when the span is wider than the line.
The break is then at a space inside the span, and never next to a delimiter.

With the default style, an emphasis span that holds a sentence end is not broken there.
The break would leave the delimiter unclosed on its line, and `SEMBR003` would report it.
With `semantic-breaks-only`, the span is broken like any other.

The formatter also inserts the non-breaking spaces that `SEMBR002` asks for.
It does not when the configuration says `"SEMBR002": false`.

An example. The warranty disclaimer of the MIT licence ships wrapped at about 78 columns.
No line ends where the text turns:

```text
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Reflowed at a ceiling of 100, every line ends with a clause:

```text
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

### Options

| Option | Default | What it sets |
| --- | --- | --- |
| `--ceiling` | 100 | the column limit, and what the report counts against |
| `--width` | the ceiling | the column a line aims at, for a document that wants shorter lines |
| `--min-line` | 30 | the shortest line a column-chosen break may leave, before or after it |
| `--style` | the `style` of `SEMBR003` | `one-sentence-per-line` or `semantic-breaks-only` |
| `--short-sentence` | the `short_sentence` of `SEMBR003` | the longest sentence that may share a line |

`--min-line` does not apply to a break at a boundary of meaning.
A clause that ends after six columns keeps its own line.

### Where the ceiling comes from

Without `--ceiling`, the ceiling is the `MD013.line_length` of your markdownlint configuration. State it there once.

- Only an explicit length counts.
  When `MD013` is absent, `true` or `false`, the ceiling is the default of 100,
  not the 80 that markdownlint has built in.
- Every format `markdownlint-cli2` accepts is read: JSONC, YAML, JSON, `.cjs` and `.mjs`.
  A top-level `extends` chain is followed.
- A plain `.markdownlint.*` file wins over a `.markdownlint-cli2.*` file, as it does in `markdownlint-cli2`.
- The search starts in the directory of each file and climbs.
  So `sembr-format docs/adr/*.md`, run from the root, honours `docs/adr/.markdownlint.json`.
- The search stops at the repository root, the first ancestor that holds a `.git`.
  Outside a repository it does not climb at all.
  A `.markdownlint.json` in your home directory never decides the width of a checkout.

### Where the style comes from

`sembr-format` reads three settings of `SEMBR003` from the same configuration:
`style`, `short_sentence` and `abbreviations`.
The formatter and the rule then always agree.
`--style` and `--short-sentence` override the first two for one run.
No flag overrides the abbreviations.

```jsonc
"MD013": { "line_length": 120 },
"SEMBR003": { "style": "semantic-breaks-only", "short_sentence": 40, "abbreviations": ["fig.", "tab."] }
```

With the default style, the formatter breaks after every sentence.

With `semantic-breaks-only`, it keeps your choice between two sentences.
Two sentences you put on separate lines stay apart.
Two you put on one line stay together, as long as the line fits.

Text wrapped at a column has no such choice: its sentences end mid-line.
There the formatter first breaks each sentence as the default style would.
Then it puts short sentences together on one line, as long as the line fits.
A sentence is short when it spans at most `short_sentence` columns.
Without `short_sentence`, any sentence that fits on one line is short.

A longer sentence keeps a line of its own. So does the last line of a sentence that had to break.
A sentence never starts on a line it cannot finish.

### No stranded tails

A sentence filled to the width can leave its last few words alone on the next line.
The formatter re-cuts the last two lines to avoid that. It tries, in order:

1. a clause boundary, even one the first pass went past;
2. the two lines joined, when the result stays within the ceiling;
3. a plain fill that leaves both lines at least `--min-line` columns long.

The third choice is a break chosen by the column.
The specification allows it: item 6 permits a break made to "satisfy line length constraints".
A sentence that needs it has no internal punctuation. Consider rewriting it.

## Measuring the gap

`sembr-report` counts what each rule would report, including the rules your configuration turns off.
Use it to decide when to turn a rule on.
`markdownlint-cli2` cannot give that count:
it merges the configuration of the directory into the one you pass with `--config`, so a `false` wins.

```sh
npx sembr-report doc/*.md
```

It needs `markdownlint`, which is an optional peer dependency of this package.
Like `sembr-format`, it leaves out what your `.markdownlint-cli2.*` configuration ignores.

From a checkout of this package, `npx sembr-report src/fixtures/*.md` prints:

```text
    5  src/fixtures/corpus.fr.md  (SEMBR002 4, SEMBR003 1)
    4  src/fixtures/corpus.md  (SEMBR003 3, SEMBR005 1)
   23  src/fixtures/ddfc.fr.md  (SEMBR002 18, SEMBR003 5)
    4  src/fixtures/licence.md  (SEMBR003 1, SEMBR005 3)

36 in 4 of 4 file(s) — SEMBR002 22, SEMBR003 10, SEMBR005 4
```

The report ignores every way of disabling a rule:
the configuration file, and a `markdownlint-disable` or `markdownlint-configure-file` comment in the document.
So it counts a rule even where a configuration turns it off.

The rows are printed in the order of the arguments.

It is a report, so it exits 0 whatever it finds.
It exits 1 when it gets no argument, cannot read a path, or cannot find `markdownlint`.

## Against the specification

[SemBr 1.0](https://sembr.org) states thirteen rules. What this package covers, and what it does not:

| Spec | | Here |
| --- | --- | --- |
| 4 | A break **MUST** occur after a sentence | `SEMBR003` with its default `style`, fixable with `--fix`. `sembr-format` does it by default. The `semantic-breaks-only` style deviates from it on purpose |
| 2 | A break **MUST NOT** alter the rendered output | `sembr-format` renders the document before and after, and skips the file when the two differ. The tests do the same for every fix |
| 9 | A break **MUST NOT** occur within a hyphenated word | The formatter and the fix break only at whitespace |
| 12, 13 | 80 characters **RECOMMENDED**, longer lines allowed for links and code | Use `MD013` with `strict: false` |
| 5 | A break **SHOULD** occur after an independent clause (`,` `;` `:` `—`) | No rule. `sembr-format` prefers those marks when it must break, and `SEMBR005` counts the lines that end on a function word |
| 1, 3, 6, 7, 8, 10, 11 | MAY and SHOULD, on grouping and emphasis | Editorial: no machine can check them |

`SEMBR001`, `SEMBR002` and `SEMBR004` are not in the specification. They check that a break does no damage.
`SEMBR005` is not in it either. It counts the breaks chosen by the column, which the specification permits (item 6).

## What the rules do not read

The rules read prose only.

- Skipped whole: fenced and indented code blocks, HTML blocks and tables.
- Hidden inside a line: code spans, link destinations, reference labels, link definitions,
  autolinks, inline HTML and images.
- Read: the text of a link, because it is prose and a sentence can end in it.

One exception: the text of a shortcut reference `[key]` or a collapsed one `[key][]` is hidden.
That text is also the key of the link, and a character inserted in it would break the link.

## Issues and patches

The repository and its [issue tracker](https://codeberg.org/larriereguichet/sembr/issues)
live on [Codeberg](https://codeberg.org/larriereguichet/sembr).
The GitHub repository is a mirror: it accepts neither issues nor pull requests.

## Licence

[MIT](LICENSE).
