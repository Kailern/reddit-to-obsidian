import { App, Notice, Plugin, TFile, TFolder, normalizePath } from 'obsidian';
import { requestBinary, requestText } from './http';
import type { HttpResult } from './http';
import { appendMissingContent, contentBlocks, hasLegacyPostIdSuffix, mediaExtension, noteFileName } from './content';
import { assertSameUser, validateJsonResponse } from './diagnostics';
import type { RedditMedia, RedditPost } from './parser';
import { parseIdentity, parseSavedListing, RedditListing } from './redditJson';
import {
  buildRedditCookieHeader,
  extractCookieValue,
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

interface ImportStats {
  updated: number;
  renamed: number;
  mediaDownloaded: number;
  mediaFailed: number;
  mediaErrors: string[];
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
      const posts = saved.listing.posts;
      const count = posts.length;
      const textCount = posts.filter((post) => post.selftext.trim().length > 0).length;
      const mediaPosts = posts.filter((post) => (post.media?.length ?? 0) > 0).length;
      const mediaCount = posts.reduce((total, post) => total + (post.media?.length ?? 0), 0);
      const listState = count === 0
        ? 'accessible, mais aucun post sur cette page'
        : `accessible, ${count} post(s) sur cette page`;
      return this.notify(
        [
          'Diagnostic OK :',
          `- Compte authentifié : u/${identity.username} (correspond au réglage)`,
          `- Liste saved : ${listState} (HTTP ${saved.status})`,
          `- Textes détectés : ${textCount} post(s) avec contenu`,
          `- Médias détectés : ${mediaCount} fichier(s) sur ${mediaPosts} post(s)`,
          `- Pagination : ${saved.listing.after ? 'disponible' : 'fin de liste'}`,
          `- URL : ${saved.url}`,
        ].join('\n'),
        12000,
      );
    } catch (error) {
      return this.notify(`Diagnostic échoué : ${this.safeError(error)}`, 12000);
    }
  }

  private async existingNotes(root: string): Promise<Map<string, TFile>> {
    const notes = new Map<string, TFile>();
    const folder = this.app.vault.getAbstractFileByPath(normalizePath(root));
    if (!(folder instanceof TFolder)) return notes;
    const visit = (current: TFolder): void => {
      for (const child of current.children) {
        if (child instanceof TFolder) {
          visit(child);
        } else if (child instanceof TFile && child.extension === 'md') {
          const id = this.app.metadataCache.getCache(child.path)?.frontmatter?.reddit_id;
          if (typeof id === 'string' && id) notes.set(id, child);
        }
      }
    };
    visit(folder);
    return notes;
  }

  async importSaves(): Promise<string> {
    try {
      const { username, cookie } = this.requestConfig();
      const identity = await this.fetchIdentity(cookie);
      assertSameUser(username, identity.username);
      const root = normalizePath(this.settings.parentFolder.trim() || 'Reddit');
      const existingNotes = await this.existingNotes(root);
      const knownIds = new Set(existingNotes.keys());
      const stats: ImportStats = { updated: 0, renamed: 0, mediaDownloaded: 0, mediaFailed: 0, mediaErrors: [] };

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
            const existing = existingNotes.get(post.id);
            if (existing) {
              const prepared = await this.preparePost(post, root, stats);
              const cleaned = await this.cleanExistingNoteName(existing, post);
              if (cleaned.renamed) stats.renamed += 1;
              if (await this.completeExistingNote(cleaned.file, prepared)) stats.updated += 1;
            }
            continue;
          }

          const prepared = await this.preparePost(post, root, stats);
          const wasCreated = await this.savePost(prepared, root);
          if (wasCreated) created += 1;
          else skipped += 1;
          knownIds.add(post.id);
        }
        url = saved.listing.after ? nextSavedUrl(url, saved.listing.after) : null;
      }

      const empty = created === 0 && skipped === 0 && stats.updated === 0 ? ' La liste saved est vide.' : '';
      const updates = stats.updated ? ` ${stats.updated} note(s) existante(s) complétée(s).` : '';
      const renames = stats.renamed ? ` ${stats.renamed} note(s) renommée(s) sans ID.` : '';
      const media = stats.mediaDownloaded || stats.mediaFailed
        ? ` Médias : ${stats.mediaDownloaded} téléchargé(s), ${stats.mediaFailed} échec(s).`
        : '';
      const mediaError = stats.mediaErrors.length ? ` Premier échec média : ${stats.mediaErrors[0]}` : '';
      return this.notify(
        `Import Reddit terminé pour u/${identity.username} : ${created} note(s) créée(s), ${skipped} ignorée(s).${renames}${updates}${media}${empty}${mediaError}`,
        12000,
      );
    } catch (error) {
      return this.notify(`Échec de l'import Reddit : ${this.safeError(error)}`, 12000);
    }
  }

  private async preparePost(post: RedditPost, root: string, stats: ImportStats): Promise<RedditPost> {
    if (!this.settings.includeSelftext || !post.media?.length) return post;
    const media: RedditMedia[] = [];
    for (const item of post.media) {
      media.push(await this.downloadMedia(post, item, root, stats));
    }
    return { ...post, media };
  }

  private async downloadMedia(
    post: RedditPost,
    media: RedditMedia,
    root: string,
    stats: ImportStats,
  ): Promise<RedditMedia> {
    const postId = post.id.replace(/[^A-Za-z0-9_-]/g, '-');
    const mediaId = (media.id || 'media').replace(/[^A-Za-z0-9_-]/g, '-');
    const relativePath = `assets/${postId}/${mediaId}.${mediaExtension(media)}`;
    const subreddit = sanitizeFolderName(post.subreddit);
    const absolutePath = normalizePath(`${root}/${subreddit}/${relativePath}`);
    if (this.app.vault.getAbstractFileByPath(absolutePath)) {
      return { ...media, localPath: relativePath };
    }

    try {
      const result = await requestBinary(media.url, {
        timeoutMs: 30000,
        maxRedirects: 5,
        maxBodyBytes: 50_000_000,
        accept: 'image/avif,image/webp,image/*,video/*,*/*;q=0.8',
        allowCrossOriginRedirects: true,
        allowedHosts: ['redd.it'],
      });
      if (result.redirectUrl) throw new Error(`Redirection média non suivie : ${result.redirectUrl}`);
      if (result.status < 200 || result.status >= 300) {
        throw new Error(`HTTP ${result.status} pour ${media.url}`);
      }
      if (!result.body.length) throw new Error(`Fichier vide pour ${media.url}`);

      await ensureFolder(this.app, normalizePath(`${root}/${subreddit}/assets/${postId}`));
      const data = new ArrayBuffer(result.body.length);
      new Uint8Array(data).set(result.body);
      await this.app.vault.createBinary(absolutePath, data);
      stats.mediaDownloaded += 1;
      return { ...media, localPath: relativePath };
    } catch (error) {
      stats.mediaFailed += 1;
      if (stats.mediaErrors.length < 5) {
        stats.mediaErrors.push(`${post.id}/${media.id} : ${this.safeError(error)}`);
      }
      return media;
    }
  }

  private async cleanExistingNoteName(
    file: TFile,
    post: RedditPost,
  ): Promise<{ file: TFile; renamed: boolean }> {
    if (!hasLegacyPostIdSuffix(file.name, post.id)) return { file, renamed: false };
    const content = await this.app.vault.read(file);
    if (!content.includes('imported_at:') || !content.includes(`[Voir sur Reddit](${post.permalink})`)) {
      return { file, renamed: false };
    }

    const prefix = file.path.slice(0, -file.name.length);
    for (let collision = 0; ; collision += 1) {
      const candidate = normalizePath(`${prefix}${noteFileName(post.title, collision)}`);
      if (candidate === file.path) return { file, renamed: false };
      const existing = this.app.vault.getAbstractFileByPath(candidate);
      if (!existing) {
        await this.app.fileManager.renameFile(file, candidate);
        const renamed = this.app.vault.getAbstractFileByPath(candidate);
        return { file: renamed instanceof TFile ? renamed : file, renamed: true };
      }
      if (existing instanceof TFile) {
        const id = this.app.metadataCache.getCache(existing.path)?.frontmatter?.reddit_id;
        if (id === post.id) return { file, renamed: false };
      }
    }
  }

  private async completeExistingNote(file: TFile, post: RedditPost): Promise<boolean> {
    const content = await this.app.vault.read(file);
    const updated = appendMissingContent(content, post, this.settings.includeSelftext);
    if (!updated || updated === content) return false;
    await this.app.vault.modify(file, updated);
    return true;
  }

  private async savePost(post: RedditPost, root: string): Promise<boolean> {
    const folderPath = normalizePath(`${root}/${sanitizeFolderName(post.subreddit)}`);
    await ensureFolder(this.app, folderPath);

    for (let collision = 0; ; collision += 1) {
      const path = normalizePath(`${folderPath}/${noteFileName(post.title, collision)}`);
      const existing = this.app.vault.getAbstractFileByPath(path);
      if (!existing) {
        await this.app.vault.create(path, this.buildNote(post));
        return true;
      }
      if (existing instanceof TFile) {
        const id = this.app.metadataCache.getCache(existing.path)?.frontmatter?.reddit_id;
        if (id === post.id) return false;
      }
    }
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
    for (const block of contentBlocks(post, this.settings.includeSelftext)) {
      lines.push(block, '');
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
