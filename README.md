# reddit-to-obsidian

Plugin Obsidian **Reddit Saves Importer**.

Importe tes **posts Reddit sauvegardés** en notes Obsidian, rangées ainsi :

```
<dossier parent paramétrable>/<subreddit>/<titre nettoyé> - <id reddit>.md
```

**Sans application OAuth Reddit** : le plugin utilise ta session web `old.reddit.com` avec le cookie `reddit_session`. Il valide d'abord le compte avec `/api/me.json`, puis lit les saves avec `/user/<toi>/saved.json`. Ces endpoints de session ne demandent pas de créer une application Reddit.

Les notes contiennent un frontmatter YAML et le Markdown du post. Les imports successifs **dédupliquent par `reddit_id`**.

## Fonctionnalités

- Commande « Importer les posts Reddit sauvegardés » + icône dans le ruban.
- Diagnostic en deux étapes : **compte authentifié**, puis **liste saved accessible**.
- Vérification que le compte du cookie correspond au pseudo configuré.
- Pagination automatique (`limit=100`, jusqu'à 50 pages par import).
- Un dossier par subreddit, sous un dossier parent paramétrable.
- Note par post : titre, subreddit, auteur, score, commentaires, dates, `reddit_id`, URL, tag `reddit`, texte Markdown et lien Reddit.
- Client HTTP desktop avec cookie explicite, URL finale et redirections contrôlées. Une redirection vers une autre origine n'est pas suivie et le cookie n'y est jamais envoyé.
- Erreurs localisées par étape : validation du compte ou accès à la liste saved.

## Installation (développement)

```bash
npm install
npm run build     # typecheck + bundle -> main.js
npm test          # parser, JSON Reddit et client HTTP sur serveur local
```

Puis copie `main.js`, `manifest.json` et `versions.json` dans :

```
<ton vault>/.obsidian/plugins/reddit-saves-importer/
```

Active le plugin dans **Réglages → Plugins communautaires**. Pour mettre à jour une installation existante, remplace ces trois fichiers puis recharge Obsidian.

## Configuration

1. **Nom d'utilisateur Reddit** : ton pseudo, sans `/u/`.
2. **Valeur du cookie `reddit_session`** : connecte-toi sur `old.reddit.com`, ouvre les outils de développement (F12) → **Stockage/Application → Cookies → old.reddit.com**, puis copie **uniquement la valeur** de `reddit_session`. Ne tape ni `reddit_session=` ni un header complet. Le bouton œil permet de vérifier la valeur. Les cookies `token` et `token_v2` ne sont pas nécessaires pour cette lecture.
3. **Dossier parent** : `Reddit` par défaut, modifiable.
4. Option : inclure ou non le texte des posts dans les notes.

L'ancien réglage contenant un header complet est migré automatiquement au chargement du plugin.

## Diagnostic et dépannage

Clique sur **Tester compte + saves**. Aucun post n'est créé pendant ce test. Un diagnostic réussi affiche :

```text
Diagnostic OK :
- Compte authentifié : u/<pseudo> (correspond au réglage)
- Liste saved : accessible, <N> post(s) sur cette page (HTTP 200)
- Pagination : disponible ou fin de liste
- URL : <URL finale>
```

Les erreurs identifient l'étape et la cause :

- **Validation du compte / JSON invalide ou Content-Type HTML** : Reddit a renvoyé une page d'accueil/login au lieu de la session. Cookie expiré, invalide, mal copié ou non transmis.
- **Redirection vers une autre origine** : l'URL de destination est affichée et la redirection n'est pas suivie. Le cookie n'est pas envoyé à cette destination.
- **Compte différent** : le cookie appartient à `u/<autre pseudo>` ; le pseudo configuré ou le cookie doit être corrigé.
- **HTTP 403 / page « Blocked »** : Reddit filtre la requête depuis Obsidian pour des raisons de réseau ou d'empreinte client. Cela ne prouve pas que le cookie est invalide et le plugin ne contourne pas ce filtrage.
- **HTTP 429** : limitation de débit, réessaie plus tard.
- **Accès à la liste saved** : le compte est valide, mais `saved.json` est refusé, indisponible ou retourne une structure inattendue.
- **Liste accessible avec zéro post** : la liste est bien accessible mais vide sur cette page ; ce n'est pas un échec d'authentification.

Ne colle jamais ton cookie dans une issue, une PR ou un chat. Les messages d'erreur masquent les valeurs configurées du cookie.

## Sécurité et limites (à lire)

- **Le cookie est stocké en clair** dans `.obsidian/plugins/reddit-saves-importer/data.json`. Toute personne ayant accès à ton vault peut voler ta session Reddit. Vault personnel uniquement ; révoque ta session Reddit si tu partages le vault.
- **Desktop uniquement** (`isDesktopOnly: true`) : le client utilise les modules HTTP Node d'Obsidian desktop.
- Reddit peut bloquer les clients automatisés ou modifier ses endpoints. Le diagnostic distingue ces blocages d'un cookie expiré autant que possible.
- Reddit ne liste que les **~1000 derniers saves**. Les plus anciens nécessitent l'export de données officiel sur `reddit.com/settings/data-request`.
- Les **commentaires sauvegardés** sont ignorés (seuls les objets `t3`, donc les posts, sont importés).
- Usage personnel uniquement ; l'automatisation peut contrevenir aux conditions d'utilisation de Reddit.

## Structure du projet

```
src/main.ts        # diagnostic compte + saves, import, dédup, création des notes
src/http.ts        # client HTTP desktop, cookie et redirections contrôlées
src/node-shims.d.ts # déclarations Node locales, build sans @types/node
src/diagnostics.ts # classification des erreurs HTTP, login, blocage et Content-Type
src/redditJson.ts  # validation /api/me.json et parsing saved.json
src/parser.ts      # types de posts et ancien parser HTML
src/settings.ts    # réglages et résultat de diagnostic
src/utils.ts       # cookies, entités HTML, sanitization, URLs
tests/             # fixtures et tests unitaires, dont un serveur HTTP loopback
```
