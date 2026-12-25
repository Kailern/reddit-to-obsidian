import { App, Notice, Plugin, TFile, TFolder, normalizePath, requestUrl } from 'obsidian';
import { parseSavedPage, RedditPost } from './parser';
import { absolutize, sanitizeFileName, sanitizeFolderName } from './utils';
import { RedditSavesSettingTab } from './settings';

export interface RedditSavesSettings {
  username: string;
  cookie: string;
  parentFolder: string;
  useOldReddit: boolean;
  includeSelftext: boolean;
}

export const DEFAULT_SETTINGS: RedditSavesSettings = {
  username: '',
  cookie: '',
  parentFolder: 'Reddit',
  useOldReddit: true,
  includeSelftext: true,
};

const MAX_PAGES = 50;

export default class RedditSavesPlugin extends Plugin {
  settings: RedditSavesSettings = DEFAULT_SETTINGS;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.addRibbonIcon('download', 'Importer les saves Reddit', () => {
      void this.importSaves();
    });
    this.addCommand({
      id: 'import-reddit-saves',
      name: 'Importer les posts Reddit sauvegardés',
      callback: () => {
        void this.importSaves();
      },
    });
    this.addSettingTab(new RedditSavesSettingTab(this.app, this));
  }

  async loadSettings(): Promise<void> {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private baseUrl(): string {
    return this.settings.useOldReddit ? 'https://old.reddit.com' : 'https://www.reddit.com';
  }

  private async existingIds(root: string): Promise<Set<string>> {
    const ids = new Set<string>();
    const folder = this.app.vault.getAbstractFileByPath(normalizePath(root));
    if (!(folder instanceof TFolder)) return ids;
    const visit = (current: TFolder): void => {
      for (const child of current.children) {
        if (child instanceof TFolder) {
          visit(child);
        } else if (child instanceof TFile && child.extension === 'md') {
          const id = this.app.metadataCache.getCache(child.path)?.frontmatter?.reddit_id;
          if (typeof id === 'string' && id) ids.add(id);
        }
      }
    };
    visit(folder);
    return ids;
  }

  async importSaves(): Promise<void> {
    const s = this.settings;
    const username = s.username.trim().replace(/^\/?u\//, '');
    if (!username) {
      new Notice("Renseigne ton nom d'utilisateur Reddit dans les réglages du plugin.");
      return;
    }
    if (!s.cookie.trim()) {
      new Notice('Renseigne ton cookie de session Reddit dans les réglages du plugin.');
      return;
    }
    const root = normalizePath(s.parentFolder.trim() || 'Reddit');
    const base = this.baseUrl();
    const knownIds = await this.existingIds(root);

    new Notice('Import Reddit en cours…');
    let url: string | null = `${base}/user/${encodeURIComponent(username)}/saved`;
    let created = 0;
    let skipped = 0;
    let page = 0;

    try {
      while (url && page < MAX_PAGES) {
        page += 1;
        const response = await requestUrl({
          url,
          headers: {
            Cookie: s.cookie.trim(),
            'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:124.0) Gecko/20100101 Firefox/124.0',
          },
        });
        if (response.status >= 400) {
          throw new Error(`Reddit a répondu HTTP ${response.status} (page ${page}).`);
        }
        const html = response.text;
        if (html.includes('id="login_form"') || html.includes('class="login"')) {
          throw new Error('Reddit renvoie la page de connexion : cookie invalide ou expiré.');
        }
        const parsed = parseSavedPage(html, base);
        for (const post of parsed.posts) {
          if (knownIds.has(post.id)) {
            skipped += 1;
            continue;
          }
          const wasCreated = await this.savePost(post, root);
          if (wasCreated) {
            created += 1;
            knownIds.add(post.id);
          } else {
            skipped += 1;
          }
        }
        url = parsed.nextPath ? absolutize(parsed.nextPath, base) : null;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      new Notice(`Échec de l'import Reddit : ${message}`, 10000);
      return;
    }
    new Notice(
      `Import Reddit terminé : ${created} note(s) créée(s), ${skipped} ignorée(s) (déjà importées).`,
      8000,
    );
  }

  private async savePost(post: RedditPost, root: string): Promise<boolean> {
    const folderPath = normalizePath(`${root}/${sanitizeFolderName(post.subreddit)}`);
    await ensureFolder(this.app, folderPath);
    const fileName = `${sanitizeFileName(post.title)} - ${post.id}.md`;
    const path = normalizePath(`${folderPath}/${fileName}`);
    if (this.app.vault.getAbstractFileByPath(path)) return false;
    await this.app.vault.create(path, this.buildNote(post));
    return true;
  }

  private buildNote(post: RedditPost): string {
    const lines: string[] = [
      '---',
      `title: ${JSON.stringify(post.title)}`,
      `subreddit: ${JSON.stringify(post.subreddit)}`,
      `author: ${JSON.stringify(post.author)}`,
      `score: ${post.score ?? 0}`,
      `comments: ${post.numComments ?? 0}`,
      `created: ${JSON.stringify(post.createdIso ?? '')}`,
      `imported_at: ${JSON.stringify(new Date().toISOString())}`,
      `reddit_id: ${JSON.stringify(post.id)}`,
      `url: ${JSON.stringify(post.permalink)}`,
      `over18: ${post.over18}`,
      'tags:',
      '  - reddit',
      '---',
      '',
    ];
    if (this.settings.includeSelftext && post.selftext) {
      lines.push(post.selftext, '');
    } else if (post.contentUrl && post.contentUrl !== post.permalink) {
      lines.push(`[Contenu du post](${post.contentUrl})`, '');
    }
    lines.push('---', `[Voir sur Reddit](${post.permalink})`, '');
    return lines.join('\n');
  }
}

async function ensureFolder(app: App, path: string): Promise<void> {
  const parts = path.split('/').filter(Boolean);
  let current = '';
  for (const part of parts) {
    current = current ? `${current}/${part}` : part;
    const existing = app.vault.getAbstractFileByPath(current);
    if (!existing) {
      await app.vault.createFolder(current);
    } else if (!(existing instanceof TFolder)) {
      throw new Error(`Le chemin « ${current} » est un fichier, pas un dossier.`);
    }
  }
}
