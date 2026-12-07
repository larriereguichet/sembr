<!--
  Real prose, not invented examples: excerpts from the author's own practices
  library, the corpus these rules were first run against. An invented sentence
  agrees with the rule that produced it; this does not.

  French only. The English half is `corpus.md`. This file carries the ordinary
  spaces before `;` and `:` that French typography forbids, and what no rule may
  read: a code block, a table, a code span, a link destination, an image.

  The header is an HTML comment because the rules skip an `htmlFlow` block
  whole, so no rule counts this prose. It is English, like every text a
  maintainer reads in this repository, the French documents included.
-->

# Corpus

## Français sans insécables

Ce document **complète** [`STYLE-GUIDE.md`](STYLE-GUIDE.md) pour les contenus
rédigés en français. Il ne décrit que les **écarts** : tout ce qui n'est pas
mentionné ici suit le guide de base sans changement.

Chaque règle est étiquetée :

- **[AJOUTE]** — nouvelle règle, absente du guide de base ;
- **[REMPLACE]** — annule et remplace une règle du guide de base ;
- **[PRÉCISE]** — conserve la règle de base en l'adaptant au français.

## Ce qu'aucune règle ne doit lire

```ts
// ✗ Restates the code.
scanIntervalHours: CountSchema.catch(DEFAULTS.scanIntervalHours), // a : b ; c
```

| Terme | Emploi | À éviter |
| --- | --- | --- |
| exemple : ici | exemple ; là | exemple ! |

Une valeur comme `{ a : 1 }` et un lien vers [la page](https://x.example/a.b?c=d)
ne sont pas de la prose, ![une capture](ecran.png) non plus.
