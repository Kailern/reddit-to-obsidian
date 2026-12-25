import { App, Notice, Plugin, TFile, TFolder, normalizePath, requestUrl } from 'obsidian';
import { parseSavedPage, RedditPost, SavedPage } from './parser';
import {
  absolutize,
  buildRedditCookieHeader,
  decodeEntities,
  extractCookieValue,
  sanitizeFileName,
  sanitizeFolderName,
  stripTags,
} from './utils';
import { RedditSavesSettingTab } from './settings';

export interface RedditSavesSettings {
  username: string;
  redditSession: string;
  parentFolder: string;
  includeSelftext: boolean;
}

export const DEFAULT_SETTINGS: RedditSavesSettings = {
  username: '',
  redditSession: '',
  parentFolder: 'Reddit',
  includeSelftext: true,
};

interface RequestConfig {
  username: string;
  cookie: string;
}

interface RedditPageResult {
  page: SavedPage;
  title: string;
  status: number;
}

const MAX_PAGES = 50;
const BASE_URL = 'https://old.reddit.com';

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
    this.addCommand({
      id: 'test-reddit-connection',
      name: 'Tester la connexion Reddit',
      callback: () => {
        void this.testConnection();
      },
    });
    this.addSettingTab(new RedditSavesSettingTab(this.app, this));
  }

  async loadSettings(): Promise<void> {
    const data = await this.loadData();
    const legacyCookie = typeof data?.cookie === 'string' ? data.cookie : '';
    if (data) {
      delete data.cookie;
      delete data.useOldReddit;
    }
    this.settings = Object.assign({}, DEFAULT_SETTINGS, data);
    if (legacyCookie) {
      if (!this.settings.redditSession) {
        this.settings.redditSession = extractCookieValue(legacyCookie, 'reddit_session');
      }
      await this.saveSettings();
    }
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private requestConfig(): RequestConfig {
    const username = this.settings.username.trim().replace(/^\/?u\//, '');
    if (!username) {
      throw new Error("Renseigne ton nom d'utilisateur Reddit dans les réglages du plugin.");
    }
    return {
      username,
      cookie: buildRedditCookieHeader(this.settings.redditSession),
    };
  }

  private safeError(error: unknown): string {
    let message = error instanceof Error ? error.message : String(error);
    const secrets = [
      this.settings.redditSession,
      extractCookieValue(this.settings.redditSession, 'reddit_session'),
    ];
    for (const secret of secrets) {
      if (secret) message = message.split(secret).join('***');
    }
    if (/403|forbidden/i.test(message)) {
      return "Reddit a refusé la requête (403). Le cookie peut être rejeté, mais Reddit peut aussi bloquer la requête depuis Obsidian pour des raisons de réseau ou d'empreinte client.";
    }
    if (/429|too many requests/i.test(message)) {
      return 'Reddit limite le taux de requêtes (429). Réessaie plus tard.';
    }
    return message;
  }

  private notify(message: string, timeout = 8000): string {
    new Notice(message, timeout);
    return message;
  }

  private async fetchPage(url: string, cookie: string): Promise<RedditPageResult> {
    const response = await requestUrl({
      url,
      headers: {
        Cookie: cookie,
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    const html = response.text;
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    const title = titleMatch ? decodeEntities(stripTags(titleMatch[1])).trim() : '';

    if (/^blocked$/i.test(title) || /blocked by network security/i.test(html)) {
      throw new Error(
        'Reddit renvoie une page « Blocked » : la requête depuis Obsidian est filtrée par Reddit. Cela ne prouve pas que ton cookie est invalide.',
      );
    }
    if (response.status >= 400) {
      throw new Error(`Reddit a répondu HTTP ${response.status}${title ? ` (${title})` : ''}.`);
    }
    if (html.includes('id="login_form"') || html.includes('class="login"') || /^login$/i.test(title)) {
      throw new Error(
        'Reddit renvoie la page de connexion : le cookie reddit_session est invalide, expiré ou mal copié.',
      );
    }

    return {
      page: parseSavedPage(html, BASE_URL),
      title,
      status: response.status,
    };
  }

  async testConnection(): Promise<string> {
    try {
      const { username, cookie } = this.requestConfig();
      const url = `${BASE_URL}/user/${encodeURIComponent(username)}/saved`;
      const result = await this.fetchPage(url, cookie);
      const count = result.page.posts.length;
      const pagination = result.page.nextPath ? 'page suivante détectée' : 'aucune page suivante';
      const title = result.title || 'titre illisible';
      if (count === 0) {
        return this.notify(
          `Test terminé : HTTP ${result.status}, page « ${title} », 0 post détecté, ${pagination}. Si ta liste saved n'est pas vide, le HTML retourné ne correspond pas à la liste attendue.`,
          10000,
        );
      }
      return this.notify(
        `Connexion OK : HTTP ${result.status}, page « ${title} », ${count} post(s) détecté(s), ${pagination}.`,
        10000,
      );
    } catch (error) {
      return this.notify(`Test de connexion échoué : ${this.safeError(error)}`, 10000);
    }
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

  async importSaves(): Promise<string> {
    try {
      const { username, cookie } = this.requestConfig();
      const root = normalizePath(this.settings.parentFolder.trim() || 'Reddit');
      const knownIds = await this.existingIds(root);

      new Notice('Import Reddit en cours…');
      let url: string | null = `${BASE_URL}/user/${encodeURIComponent(username)}/saved`;
      let created = 0;
      let skipped = 0;
      let pageNumber = 0;

      while (url && pageNumber < MAX_PAGES) {
        pageNumber += 1;
        const result = await this.fetchPage(url, cookie);
        const parsed = result.page;
        if (pageNumber === 1 && parsed.posts.length === 0 && !parsed.nextPath) {
          return this.notify(
            `Import arrêté : HTTP ${result.status}, page « ${result.title || 'titre illisible'} », aucun post détecté. Si ta liste saved n'est pas vide, utilise « Tester la connexion » dans les réglages pour identifier le problème.`,
            10000,
          );
        }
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
        url = parsed.nextPath ? absolutize(parsed.nextPath, BASE_URL) : null;
      }

      return this.notify(
        `Import Reddit terminé : ${created} note(s) créée(s), ${skipped} ignorée(s) (déjà importées).`,
      );
    } catch (error) {
      return this.notify(`Échec de l'import Reddit : ${this.safeError(error)}`, 10000);
    }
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
