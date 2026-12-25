# reddit-to-obsidian

Plugin Obsidian **Reddit Saves Importer**.

Importe tes **posts Reddit sauvegardés** en notes Obsidian, rangées ainsi :

```
<dossier parent paramétrable>/<subreddit>/<titre nettoyé>.md
<dossier parent paramétrable>/<subreddit>/assets/<id reddit>/<médias>
```

**Sans application OAuth Reddit** : le plugin utilise ta session web `old.reddit.com` avec le cookie `reddit_session`. Il valide d'abord le compte avec `/api/me.json`, puis lit les saves avec `/user/<toi>/saved.json`. Ces endpoints de session ne demandent pas de créer une application Reddit.

Les notes contiennent le **texte Markdown des posts**, les **images et GIF des galeries**, les vidéos MP4 directes et un frontmatter YAML. Les médias Reddit sont **téléchargés dans le vault** et incorporés avec des embeds locaux. Les imports successifs dédupliquent par `reddit_id` et **complètent les notes existantes** sans écraser leur contenu.

## Fonctionnalités

- Commande « Importer les posts Reddit sauvegardés » + icône dans le ruban.
- Diagnostic en deux étapes : **compte authentifié**, puis **liste saved accessible**.
- Vérification que le compte du cookie correspond au pseudo configuré.
- Diagnostic des contenus : nombre de posts avec texte, nombre de médias et de posts média.
- Résolution des galeries via `gallery_data.items` et `media_metadata`, dans l'ordre de la galerie et avec les légendes.
- Téléchargement local des images, GIF et vidéos MP4 directes depuis les domaines `redd.it`.
- Embeds Markdown locaux du type `![](assets/<post-id>/<media>.jpg)`.
- Complétion des anciennes notes avec le texte ou les médias manquants, sans doublon et sans modifier les notes qui ne portent pas le marqueur du plugin.
- Noms de notes sans ID Reddit : `<titre>.md`, avec suffixe `- 2`, `- 3`, etc. uniquement en cas de collision de titre. L'ID reste dans le frontmatter `reddit_id` et sert à la dédup.
- Nettoyage des anciens noms ` - <reddit_id>.md` via `fileManager.renameFile`, qui met à jour les liens Obsidian, uniquement pour les notes générées par le plugin.
- Pagination automatique (`limit=100`, jusqu'à 50 pages par import).
- Client HTTP desktop avec cookie explicite, URL finale et redirections contrôlées. Le cookie n'est jamais envoyé vers une autre origine.
- Compteur de médias téléchargés et en échec à la fin de l'import.

## Installation (développement)

```bash
npm install
npm run build     # typecheck + bundle -> main.js
npm test          # parser, JSON, galeries, contenu, diagnostic et HTTP local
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
4. **Inclure le texte et les médias des posts** : active l'insertion du `selftext`, des images, GIF, légendes et vidéos directes. Les médias `redd.it` sont téléchargés dans `assets/<post-id>/`.

L'ancien réglage contenant un header complet est migré automatiquement au chargement du plugin.

## Diagnostic et dépannage

Clique sur **Tester compte + saves**. Aucun post n'est créé et aucun média n'est téléchargé pendant ce test. Un diagnostic réussi affiche notamment :

```text
Diagnostic OK :
- Compte authentifié : u/<pseudo> (correspond au réglage)
- Liste saved : accessible, <N> post(s) sur cette page (HTTP 200)
- Textes détectés : <N> post(s) avec contenu
- Médias détectés : <N> fichier(s) sur <N> post(s)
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
- **Post galerie avec zéro média détecté** : ses métadonnées `gallery_data` ou `media_metadata` sont absentes ou dans un format non reconnu.

Ne colle jamais ton cookie dans une issue, une PR ou un chat. Les messages d'erreur masquent les valeurs configurées du cookie.

## Médias et notes existantes

- Les médias sont enregistrés dans `<dossier parent>/<subreddit>/assets/<post-id>/`.
- Les embeds utilisent un chemin relatif à la note, donc le dossier du subreddit peut être déplacé avec ses assets.
- Au ré-import, un média déjà présent dans le vault n'est pas retéléchargé et un embed déjà présent dans la note n'est pas dupliqué.
- Seuls les hôtes `redd.it` et leurs sous-domaines sont téléchargés automatiquement. Un média externe reste incorporé par son URL distante et son échec de téléchargement local est compté.
- Les downloads sont limités à 50 Mo par fichier. Les vidéos DASH/HLS sans MP4 direct ne sont pas fusionnées.
- Une note existante n'est modifiée que si elle contient le marqueur `[Voir sur Reddit](<permalink>)` correspondant au post. Son renommage exige en plus l'ancien suffixe ` - <reddit_id>.md` et la présence d'`imported_at` dans le frontmatter.

## Sécurité et limites (à lire)

- **Le cookie est stocké en clair** dans `.obsidian/plugins/reddit-saves-importer/data.json`. Toute personne ayant accès à ton vault peut voler ta session Reddit. Vault personnel uniquement ; révoque ta session Reddit si tu partages le vault.
- **Desktop uniquement** (`isDesktopOnly: true`) : le client utilise les modules HTTP Node d'Obsidian desktop.
- Reddit peut bloquer les clients automatisés ou modifier ses endpoints. Le diagnostic distingue ces blocages d'un cookie expiré autant que possible.
- Reddit ne liste que les **~1000 derniers saves**. Les plus anciens nécessitent l'export de données officiel sur `reddit.com/settings/data-request`.
- Les **commentaires sauvegardés** sont ignorés (seuls les objets `t3`, donc les posts, sont importés).
- Usage personnel uniquement ; l'automatisation et le téléchargement de médias peuvent contrevenir aux conditions d'utilisation de Reddit ou aux droits des auteurs.

## Structure du projet

```
src/main.ts        # diagnostic, import, téléchargement média, dédup et complétion des notes
src/http.ts        # client HTTP texte/binaire, cookie et redirections contrôlées
src/diagnostics.ts # classification des erreurs HTTP, login, blocage et Content-Type
src/redditJson.ts  # validation /api/me.json, parsing saved.json et résolution des galeries
src/content.ts     # blocs de contenu, embeds et complétion sans doublon
src/parser.ts      # types de posts/médias et ancien parser HTML
src/settings.ts    # réglages et résultat de diagnostic
src/node-shims.d.ts # déclarations Node locales, build sans @types/node
src/utils.ts       # cookies, entités HTML, sanitization, URLs
tests/             # fixtures texte/galerie et tests unitaires, dont HTTP loopback
```
