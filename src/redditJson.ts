import type { RedditPost } from './parser';
import { absolutize } from './utils';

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
    if (!id) continue;

    const permalink = absolutize(
      typeof post.permalink === 'string' ? post.permalink : `/comments/${id}`,
      BASE_URL,
    );
    const createdUtc = typeof post.created_utc === 'number' && Number.isFinite(post.created_utc)
      ? new Date(post.created_utc * 1000).toISOString()
      : null;

    posts.push({
      id,
      title: typeof post.title === 'string' ? post.title : '(sans titre)',
      subreddit: typeof post.subreddit === 'string' ? post.subreddit : '',
      author: typeof post.author === 'string' ? post.author : '',
      score: typeof post.score === 'number' ? post.score : null,
      numComments: typeof post.num_comments === 'number' ? post.num_comments : null,
      createdIso: createdUtc,
      permalink,
      contentUrl: typeof post.url === 'string' ? absolutize(post.url, BASE_URL) : permalink,
      selftext: typeof post.selftext === 'string' ? post.selftext : '',
      over18: post.over_18 === true,
    });
  }

  return {
    posts,
    after: typeof data.after === 'string' && data.after ? data.after : null,
  };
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
