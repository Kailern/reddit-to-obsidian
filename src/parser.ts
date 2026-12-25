import { absolutize, decodeEntities, htmlToMarkdown, stripTags } from './utils';

export interface RedditMedia {
  id: string;
  url: string;
  mimeType: string;
  kind: 'image' | 'gif' | 'video';
  caption?: string;
  localPath?: string;
}

export interface RedditPost {
  id: string;
  title: string;
  subreddit: string;
  author: string;
  score: number | null;
  numComments: number | null;
  createdIso: string | null;
  permalink: string;
  contentUrl: string;
  selftext: string;
  over18: boolean;
  isSelf?: boolean;
  media?: RedditMedia[];
}

export interface SavedPage {
  posts: RedditPost[];
  nextPath: string | null;
}

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`${name}="([^"]*)"`));
  return m ? decodeEntities(m[1]) : null;
}

function innerText(body: string, tagIndex: number, tagLength: number): string {
  const inner = body.slice(tagIndex + tagLength);
  const closeIdx = inner.indexOf('</a>');
  return decodeEntities(stripTags(inner.slice(0, closeIdx === -1 ? undefined : closeIdx))).trim();
}

export function parseSavedPage(html: string, baseUrl = 'https://old.reddit.com'): SavedPage {
  const posts: RedditPost[] = [];
  const openRegex = /<div\s+class="thing([^"]*)"([^>]*)>/g;
  const matches = [...html.matchAll(openRegex)];

  for (let i = 0; i < matches.length; i++) {
    const classes = matches[i][1].split(/\s+/).filter(Boolean);
    if (!classes.includes('link')) continue;
    if (classes.includes('promoted')) continue;

    const attrs = matches[i][2];
    const start = (matches[i].index ?? 0) + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index ?? html.length : html.length;
    const body = html.slice(start, end);

    const titleTag = /<a\b[^>]*class="title[^"]*"[^>]*>/.exec(body);
    let title = '';
    let contentUrl = '';
    if (titleTag) {
      contentUrl = attr(titleTag[0], 'href') ?? '';
      title = innerText(body, titleTag.index, titleTag[0].length);
    }

    const commentsTag = /<a\b[^>]*class="comments[^"]*"[^>]*>/.exec(body);
    let permalink = '';
    let numComments: number | null = null;
    if (commentsTag) {
      permalink = attr(commentsTag[0], 'href') ?? '';
      const label = innerText(body, commentsTag.index, commentsTag[0].length);
      const num = label.match(/([\d.,]+)\s*comment/);
      if (num) numComments = parseInt(num[1].replace(/[.,]/g, ''), 10);
    }

    const fullname = attr(attrs, 'data-fullname') ?? '';
    let id = fullname.replace(/^t3_/, '');
    if (!id) {
      const m = permalink.match(/\/comments\/([a-z0-9]+)\//i);
      id = m ? m[1] : '';
    }
    if (!id) continue;

    let subreddit = attr(attrs, 'data-subreddit') ?? '';
    if (!subreddit) {
      const m = permalink.match(/\/r\/([^/]+)\//);
      subreddit = m ? m[1] : '';
    }

    let author = attr(attrs, 'data-author') ?? '';
    if (!author) {
      const authorTag = /<a\b[^>]*class="author[^"]*"[^>]*>/.exec(body);
      if (authorTag) author = innerText(body, authorTag.index, authorTag[0].length);
    }

    const scoreMatch =
      /<div\b[^>]*class="score[^"]*"[^>]*title="(-?[\d,]+)"/.exec(body) ??
      /<div\b[^>]*class="score[^"]*"[^>]*>\s*(-?[\d,]+)\s*</.exec(body);
    const score = scoreMatch ? parseInt(scoreMatch[1].replace(/,/g, ''), 10) : null;

    const timeMatch = /<time\b[^>]*datetime="([^"]+)"/.exec(body);
    const createdIso = timeMatch ? decodeEntities(timeMatch[1]) : null;

    let selftext = '';
    const mdMatch = /<div\s+class="md[^"]*">/.exec(body);
    if (mdMatch) {
      const mdStart = mdMatch.index + mdMatch[0].length;
      const mdEnd = body.indexOf('</div>', mdStart);
      if (mdEnd !== -1) selftext = htmlToMarkdown(body.slice(mdStart, mdEnd));
    }

    posts.push({
      id,
      title,
      subreddit,
      author,
      score,
      numComments,
      createdIso,
      permalink: absolutize(permalink, baseUrl),
      contentUrl: absolutize(contentUrl, baseUrl),
      selftext,
      over18: classes.includes('over18'),
    });
  }

  const nextMatch = /<span class="next-button">\s*<a href="([^"]+)"/.exec(html);
  const nextPath = nextMatch ? decodeEntities(nextMatch[1]) : null;

  return { posts, nextPath };
}
