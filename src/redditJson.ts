import type { RedditMedia, RedditPost } from './parser';
import { absolutize, decodeEntities, htmlToMarkdown } from './utils';

export interface RedditIdentity {
  username: string;
  modhash: string;
}

export interface RedditListing {
  posts: RedditPost[];
  after: string | null;
}

type JsonMap = Record<string, any>;

const BASE_URL = 'https://old.reddit.com';

export function parseIdentity(body: string): RedditIdentity {
  const json = parseJson(body, 'Validation du compte');
  const data = asMap(json.data);
  const username = typeof data.name === 'string' ? data.name : '';
  const modhash = typeof data.modhash === 'string' ? data.modhash : '';
  if (!username || !modhash) {
    throw new Error('Validation du compte : session non authentifiée (nom ou modhash absent dans /api/me.json).');
  }
  return { username, modhash };
}

export function parseSavedListing(body: string): RedditListing {
  const json = parseJson(body, 'Accès à la liste saved');
  const data = asMap(json.data);
  if (!Array.isArray(data.children)) {
    throw new Error('Accès à la liste saved : structure JSON inattendue (children absent).');
  }

  const posts: RedditPost[] = [];
  for (const child of data.children as JsonMap[]) {
    if (child?.kind !== 't3') continue;
    const post = asMap(child.data);
    const fullname = typeof post.name === 'string' ? post.name : '';
    const id = fullname.replace(/^t3_/, '') || (typeof post.id === 'string' ? post.id : '');
    if (id) posts.push(mapPost(post, id));
  }

  return {
    posts,
    after: typeof data.after === 'string' && data.after ? data.after : null,
  };
}

function mapPost(post: JsonMap, id: string): RedditPost {
  const permalink = absolutize(
    decodeEntities(typeof post.permalink === 'string' ? post.permalink : `/comments/${id}`),
    BASE_URL,
  );
  const createdUtc = typeof post.created_utc === 'number' && Number.isFinite(post.created_utc)
    ? new Date(post.created_utc * 1000).toISOString()
    : null;
  const contentUrl = typeof post.url === 'string'
    ? absolutize(decodeEntities(post.url), BASE_URL)
    : permalink;

  return {
    id,
    title: typeof post.title === 'string' ? post.title : '(sans titre)',
    subreddit: typeof post.subreddit === 'string' ? post.subreddit : '',
    author: typeof post.author === 'string' ? post.author : '',
    score: typeof post.score === 'number' ? post.score : null,
    numComments: typeof post.num_comments === 'number' ? post.num_comments : null,
    createdIso: createdUtc,
    permalink,
    contentUrl,
    selftext: postText(post),
    over18: post.over_18 === true,
    isSelf: typeof post.is_self === 'boolean' ? post.is_self : undefined,
    media: extractMedia(post, id),
  };
}

function postText(post: JsonMap): string {
  if (typeof post.selftext === 'string' && post.selftext.trim()) return post.selftext;
  if (typeof post.selftext_html === 'string' && post.selftext_html.trim()) {
    return htmlToMarkdown(decodeEntities(post.selftext_html));
  }
  return '';
}

function extractMedia(post: JsonMap, id: string): RedditMedia[] {
  const gallery = asMap(post.gallery_data);
  if (Array.isArray(gallery.items)) {
    const metadata = asMap(post.media_metadata);
    const media: RedditMedia[] = [];
    const items = gallery.items as JsonMap[];

    for (let index = 0; index < items.length; index += 1) {
      const item = asMap(items[index]);
      const mediaId = typeof item.media_id === 'string' ? item.media_id : `${id}-${index}`;
      const data = asMap(metadata[mediaId]);
      if (typeof data.status === 'string' && data.status !== 'valid') continue;

      const source = asMap(data.s);
      const previews = Array.isArray(data.p) ? data.p as JsonMap[] : [];
      const rawUrl = firstString(source.u, source.gif, source.mp4, largestPreview(previews));
      if (!rawUrl) continue;

      const mimeType = typeof data.m === 'string' ? data.m : '';
      media.push({
        id: mediaId,
        url: decodeEntities(rawUrl),
        mimeType,
        kind: mediaKind(mimeType, source, data),
        caption: typeof item.caption === 'string' && item.caption ? item.caption : undefined,
      });
    }
    if (media.length) return media;
  }

  return extractDirectMedia(post, id);
}

function extractDirectMedia(post: JsonMap, id: string): RedditMedia[] {
  const media = asMap(post.media);
  const redditVideo = asMap(media.reddit_video);
  const videoUrl = firstString(redditVideo.fallback_url);
  if (videoUrl) {
    return [{
      id: `${id}-video`,
      url: decodeEntities(videoUrl),
      mimeType: 'video/mp4',
      kind: 'video',
    }];
  }

  const rawUrl = typeof post.url === 'string' ? decodeEntities(post.url) : '';
  const hint = typeof post.post_hint === 'string' ? post.post_hint : '';
  const domain = typeof post.domain === 'string' ? post.domain : hostname(rawUrl);
  if (hint !== 'image' && domain !== 'i.redd.it' && !isDirectImageUrl(rawUrl)) return [];

  const mimeType = mimeFromUrl(rawUrl);
  return [{
    id: `${id}-image`,
    url: absolutize(rawUrl, BASE_URL),
    mimeType,
    kind: mimeType === 'image/gif' ? 'gif' : 'image',
  }];
}

function mediaKind(mimeType: string, source: JsonMap, data: JsonMap): RedditMedia['kind'] {
  if (mimeType.includes('gif') || typeof source.gif === 'string') return 'gif';
  if (mimeType.startsWith('video/') || typeof source.mp4 === 'string' || data.e === 'RedditVideo') {
    return 'video';
  }
  return 'image';
}

function largestPreview(previews: JsonMap[]): string {
  let bestUrl = '';
  let bestArea = -1;
  for (const preview of previews) {
    const url = typeof preview.u === 'string' ? preview.u : '';
    const width = typeof preview.x === 'number' ? preview.x : 0;
    const height = typeof preview.y === 'number' ? preview.y : 0;
    const area = width * height;
    if (url && area >= bestArea) {
      bestUrl = url;
      bestArea = area;
    }
  }
  return bestUrl;
}

function firstString(...values: any[]): string {
  return values.find((value) => typeof value === 'string' && value.length > 0) ?? '';
}

function isDirectImageUrl(url: string): boolean {
  try {
    return /\.(avif|gif|jpe?g|png|webp)$/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

function hostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function mimeFromUrl(url: string): string {
  try {
    const extension = new URL(url).pathname.split('.').pop()?.toLowerCase();
    const mimeTypes: Record<string, string> = {
      avif: 'image/avif',
      gif: 'image/gif',
      jpeg: 'image/jpeg',
      jpg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
    };
    return (extension && mimeTypes[extension]) || 'image/jpeg';
  } catch {
    return 'image/jpeg';
  }
}

function parseJson(body: string, stage: string): JsonMap {
  let value: any;
  try {
    value = JSON.parse(body);
  } catch {
    throw new Error(`${stage} : Reddit n'a pas renvoyé du JSON valide (page HTML, login ou blocage probable).`);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${stage} : structure JSON racine inattendue.`);
  }
  return value as JsonMap;
}

function asMap(value: any): JsonMap {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonMap : {};
}
