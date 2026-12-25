# reddit-to-obsidian

Plugin Obsidian **Reddit Saves Importer**.

Importe tes **posts Reddit sauvegardés** en notes Obsidian, rangées ainsi :

```
<dossier parent paramétrable>/<subreddit>/<titre nettoyé> - <id reddit>.md
```

**Sans API Reddit** : le plugin scrape `old.reddit.com/user/<toi>/saved` en utilisant ton **cookie de session**, puis convertit chaque post en note Markdown avec frontmatter YAML. Les imports successifs **dédupliquent par `reddit_id`** (rien n'est recréé si la note existe déjà).

## Fonctionnalités

- Commande « Importer les posts Reddit sauvegardés » + icône dans le ruban.
- Pagination automatique de ta liste de saves (jusqu'à 50 pages par import).
- Un dossier par subreddit, sous un dossier parent paramétrable.
- Note par post : titre, subreddit, auteur, score, nombre de commentaires, date de création, date d'import, `reddit_id`, URL, tag `reddit`, texte du post converti en Markdown, lien vers le post.
- Détection d'un cookie invalide/expiré (page de connexion Reddit) et des erreurs HTTP.

## Installation (développement)

```bash
npm install
npm run build     # typecheck + bundle -> main.js
npm test          # tests du parser sur une fixture HTML old.reddit
```

Puis copie `main.js`, `manifest.json` et `versions.json` dans :

```
<ton vault>/.obsidian/plugins/reddit-saves-importer/
```

Active le plugin dans **Réglages → Plugins communautaires**.

## Configuration

1. **Nom d'utilisateur Reddit** : ton pseudo, sans `/u/`.
2. **Cookie de session Reddit** : connecte-toi sur `old.reddit.com`, ouvre les outils de développement (F12) → **Stockage/Application → Cookies → old.reddit.com**, copie la valeur de `reddit_session` (et `token` si présent), colle sous la forme `reddit_session=VALEUR; token=VALEUR`.
3. **Dossier parent** : `Reddit` par défaut, modifiable.
4. Options : utiliser `old.reddit.com` (recommandé), inclure le texte des posts.

## Sécurité et limites (à lire)

- **Le cookie est stocké en clair** dans `.obsidian/plugins/reddit-saves-importer/data.json`. Toute personne ayant accès à ton vault peut voler ta session Reddit. Vault personnel uniquement ; révoque ta session Reddit si tu partages le vault.
- **Desktop uniquement** (`isDesktopOnly: true`) : l'envoi de l'en-tête `Cookie` n'est pas garanti sur mobile.
- **Scraping fragile** : si Reddit change le HTML de old.reddit.com, le parser devra être mis à jour. Reddit peut aussi bloquer les requêtes automatisées (HTTP 403/429).
- Reddit ne liste que les **~1000 derniers saves** : les plus anciens ne sont pas accessibles par cette méthode (l'export de données officiel sur `reddit.com/settings/data-request` reste le seul moyen de les retrouver).
- Les **commentaires sauvegardés** sont ignorés (seuls les posts sont importés).
- Usage personnel uniquement ; le scraping peut contrevenir aux conditions d'utilisation de Reddit.

## Structure du projet

```
src/main.ts      # cycle de vie du plugin, import, dédup, création des notes
src/parser.ts    # parsing du HTML old.reddit (liste des saves)
src/settings.ts  # onglet de réglages
src/utils.ts     # entités HTML, HTML -> Markdown, sanitization, URLs
tests/           # fixture HTML + tests unitaires du parser (node)
```
