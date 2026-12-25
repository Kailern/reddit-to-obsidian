import { App, Notice, Plugin, TFile, TFolder, normalizePath } from 'obsidian';
import { requestText } from './http';
import type { HttpResult } from './http';
import { assertSameUser, validateJsonResponse } from './diagnostics';
import type { RedditPost } from './parser';
import { parseIdentity, parseSavedListing, RedditListing } from './redditJson';
import {
  buildRedditCookieHeader,
  extractCookieValue,
  sanitizeFileName,
  sanitizeFolderName,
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

interface SavedPageResult {
  listing: RedditListing;
  status: number;
  url: string;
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
      name: 'Tester le compte Reddit et la liste saved',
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
    return message;
  }

  private notify(message: string, timeout = 8000): string {
    new Notice(message, timeout);
    return message;
  }

  private async fetchJson(url: string, cookie: string, stage: string): Promise<HttpResult> {
    const result = await requestText(url, { cookie, timeoutMs: 30000, maxRedirects: 5 });
    validateJsonResponse(result, stage);
    return result;
  }

  private async fetchIdentity(cookie: string) {
    const result = await this.fetchJson(`${BASE_URL}/api/me.json`, cookie, 'Validation du compte');
    return parseIdentity(result.body);
  }

  private async fetchSavedPage(url: string, cookie: string): Promise<SavedPageResult> {
    const result = await this.fetchJson(url, cookie, 'Accès à la liste saved');
    return {
      listing: parseSavedListing(result.body),
      status: result.status,
      url: result.url,
    };
  }

  async testConnection(): Promise<string> {
    try {
      const { username, cookie } = this.requestConfig();
      const identity = await this.fetchIdentity(cookie);
      assertSameUser(username, identity.username);
      const saved = await this.fetchSavedPage(savedUrl(identity.username), cookie);
      const count = saved.listing.posts.length;
      const listState = count === 0
        ? 'accessible, mais aucun post sur cette page'
        : `accessible, ${count} post(s) sur cette page`;
      return this.notify(
        [
          'Diagnostic OK :',
          `- Compte authentifié : u/${identity.username} (correspond au réglage)`,
          `- Liste saved : ${listState} (HTTP ${saved.status})`,
          `- Pagination : ${saved.listing.after ? 'disponible' : 'fin de liste'}`,
          `- URL : ${saved.url}`,
        ].join('\n'),
        12000,
      );
    } catch (error) {
      return this.notify(`Diagnostic échoué : ${this.safeError(error)}`, 12000);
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
      const identity = await this.fetchIdentity(cookie);
      assertSameUser(username, identity.username);
      const root = normalizePath(this.settings.parentFolder.trim() || 'Reddit');
      const knownIds = await this.existingIds(root);

      new Notice('Import Reddit en cours…');
      let url: string | null = savedUrl(identity.username);
      let created = 0;
      let skipped = 0;
      let pageNumber = 0;

      while (url && pageNumber < MAX_PAGES) {
        pageNumber += 1;
        const saved = await this.fetchSavedPage(url, cookie);
        for (const post of saved.listing.posts) {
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
        url = saved.listing.after ? nextSavedUrl(url, saved.listing.after) : null;
      }

      const empty = created === 0 && skipped === 0 ? ' La liste saved est vide.' : '';
      return this.notify(
        `Import Reddit terminé pour u/${identity.username} : ${created} note(s) créée(s), ${skipped} ignorée(s) (déjà importées).${empty}`,
      );
    } catch (error) {
      return this.notify(`Échec de l'import Reddit : ${this.safeError(error)}`, 12000);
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

function savedUrl(username: string): string {
  const url = new URL(`${BASE_URL}/user/${encodeURIComponent(username)}/saved.json`);
  url.searchParams.set('limit', '100');
  return url.href;
}

function nextSavedUrl(current: string, after: string): string {
  const url = new URL(current);
  url.searchParams.set('after', after);
  url.searchParams.set('limit', '100');
  return url.href;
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
