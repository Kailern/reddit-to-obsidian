# reddit-to-obsidian

Plugin Obsidian **Reddit Saves Importer**.

Importe tes **posts Reddit sauvegardés** en notes Obsidian, rangées ainsi :

```
<dossier parent paramétrable>/<subreddit>/<titre nettoyé> - <id reddit>.md
```

**Sans API Reddit** : le plugin scrape `old.reddit.com/user/<toi>/saved` en utilisant ton **cookie de session**, puis convertit chaque post en note Markdown avec frontmatter YAML. Les imports successifs **dédupliquent par `reddit_id`** (rien n'est recréé si la note existe déjà).

## Fonctionnalités

- Commande « Importer les posts Reddit sauvegardés » + icône dans le ruban.
- Commande et bouton « Tester la connexion » pour diagnostiquer le problème sans créer de note.
- Pagination automatique de ta liste de saves (jusqu'à 50 pages par import).
- Un dossier par subreddit, sous un dossier parent paramétrable.
- Note par post : titre, subreddit, auteur, score, nombre de commentaires, date de création, date d'import, `reddit_id`, URL, tag `reddit`, texte du post converti en Markdown, lien vers le post.
- Diagnostic séparé pour cookie invalide/expiré, page de connexion, blocage Reddit, limitation de débit et absence de posts détectés.

## Installation (développement)

```bash
npm install
npm run build     # typecheck + bundle -> main.js
npm test          # tests du parser et des utilitaires
```

Puis copie `main.js`, `manifest.json` et `versions.json` dans :

```
<ton vault>/.obsidian/plugins/reddit-saves-importer/
```

Active le plugin dans **Réglages → Plugins communautaires**. Pour mettre à jour une installation existante, remplace ces trois fichiers puis recharge Obsidian.

## Configuration

1. **Nom d'utilisateur Reddit** : ton pseudo, sans `/u/`.
2. **Valeur du cookie `reddit_session`** : connecte-toi sur `old.reddit.com`, ouvre les outils de développement (F12) → **Stockage/Application → Cookies → old.reddit.com**, puis copie **uniquement la valeur** de `reddit_session`. Ne tape ni `reddit_session=` ni un header complet : le plugin construit lui-même le header. Le bouton œil permet d'afficher ou masquer la valeur. Les cookies `token` et `token_v2` ne sont pas nécessaires pour cette lecture.
3. **Dossier parent** : `Reddit` par défaut, modifiable.
4. Option : inclure ou non le texte des posts dans les notes.

L'ancien réglage contenant un header complet est migré automatiquement au chargement du plugin.

## Diagnostic

Commence par **Tester la connexion** dans les réglages. Le résultat indique le code HTTP, le titre de la page, le nombre de posts détectés et la pagination, sans créer de note.

- **Page de connexion** : le cookie `reddit_session` est invalide, expiré ou mal copié.
- **HTTP 403 / page « Blocked »** : Reddit refuse ou filtre la requête depuis Obsidian. Cela ne prouve pas que le cookie est invalide ; le plugin ne contourne pas ce filtrage.
- **HTTP 429** : Reddit limite le taux de requêtes, réessaie plus tard.
- **HTTP 200 mais zéro post** : ta liste saved est vide, ou le HTML retourné ne correspond plus au parser.

Ne colle jamais ton cookie dans une issue, une PR ou un chat. Le diagnostic masque les valeurs du cookie dans les messages d'erreur.

## Sécurité et limites (à lire)

- **Le cookie est stocké en clair** dans `.obsidian/plugins/reddit-saves-importer/data.json`. Toute personne ayant accès à ton vault peut voler ta session Reddit. Vault personnel uniquement ; révoque ta session Reddit si tu partages le vault.
- **Desktop uniquement** (`isDesktopOnly: true`) : l'envoi de l'en-tête `Cookie` n'est pas garanti sur mobile.
- **Scraping fragile** : si Reddit change le HTML de old.reddit.com, le parser devra être mis à jour. Reddit peut aussi bloquer les requêtes automatisées (HTTP 403/429).
- Reddit ne liste que les **~1000 derniers saves** : les plus anciens ne sont pas accessibles par cette méthode (l'export de données officiel sur `reddit.com/settings/data-request` reste le seul moyen de les retrouver).
- Les **commentaires sauvegardés** sont ignorés (seuls les posts sont importés).
- Usage personnel uniquement ; le scraping peut contrevenir aux conditions d'utilisation de Reddit.

## Structure du projet

```
src/main.ts      # cycle de vie du plugin, diagnostic, import, dédup, création des notes
src/parser.ts    # parsing du HTML old.reddit (liste des saves)
src/settings.ts  # onglet de réglages et test de connexion
src/utils.ts     # entités HTML, HTML -> Markdown, cookies, sanitization, URLs
tests/           # fixture HTML + tests unitaires (node)
```
