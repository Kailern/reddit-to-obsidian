import type { RedditMedia, RedditPost } from './parser';
import { sanitizeFileName } from './utils';

export function noteFileName(title: string, collision = 0): string {
  const suffix = collision > 0 ? ` - ${collision + 1}` : '';
  return `${sanitizeFileName(title)}${suffix}.md`;
}

export function hasLegacyPostIdSuffix(fileName: string, postId: string): boolean {
  return fileName.endsWith(` - ${postId}.md`);
}

export function contentBlocks(post: RedditPost, includeContent: boolean): string[] {
  const blocks: string[] = [];
  if (includeContent && post.selftext) blocks.push(post.selftext);

  if (includeContent && post.media?.length) {
    for (const media of post.media) {
      blocks.push(mediaEmbed(media));
      if (media.caption) blocks.push(`*${media.caption}*`);
    }
  } else if (post.contentUrl && post.contentUrl !== post.permalink) {
    blocks.push(`[Contenu du post](${post.contentUrl})`);
  }
  return blocks;
}

export function appendMissingContent(
  content: string,
  post: RedditPost,
  includeContent: boolean,
): string | null {
  if (!includeContent) return null;
  const additions: string[] = [];

  if (post.selftext && !content.includes(post.selftext)) additions.push(post.selftext);
  for (const media of post.media ?? []) {
    const identifier = media.localPath ?? media.url;
    if (content.includes(identifier)) continue;
    additions.push(mediaEmbed(media));
    if (media.caption) additions.push(`*${media.caption}*`);
  }
  if (!additions.length) return null;

  const marker = `\n---\n[Voir sur Reddit](${post.permalink})`;
  const index = content.lastIndexOf(marker);
  if (index === -1) return null;
  return `${content.slice(0, index)}\n${additions.join('\n\n')}\n${content.slice(index)}`;
}

export function mediaEmbed(media: RedditMedia): string {
  const target = media.localPath ?? media.url;
  if (media.kind === 'video' && !media.localPath) return `[Vidéo](${target})`;
  return `![](${target})`;
}

export function mediaExtension(media: RedditMedia): string {
  const mimeType = media.mimeType.split(';')[0].trim().toLowerCase();
  const mimeExtensions: Record<string, string> = {
    'image/avif': 'avif',
    'image/gif': 'gif',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
  };
  if (mimeExtensions[mimeType]) return mimeExtensions[mimeType];

  try {
    const extension = new URL(media.url).pathname.split('.').pop()?.toLowerCase() ?? '';
    if (/^(avif|gif|jpe?g|png|webp|mp4|webm)$/.test(extension)) {
      return extension === 'jpeg' ? 'jpg' : extension;
    }
  } catch {
    return media.kind === 'video' ? 'mp4' : 'jpg';
  }
  return media.kind === 'video' ? 'mp4' : 'jpg';
}
