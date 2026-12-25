const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, code: string) => {
    if (code.startsWith('#')) {
      const isHex = code[1] === 'x' || code[1] === 'X';
      const num = isHex ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isNaN(num) ? match : String.fromCodePoint(num);
    }
    return NAMED_ENTITIES[code] ?? match;
  });
}

export function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

export function htmlToMarkdown(html: string): string {
  let s = html;
  s = s.replace(/<a\s+[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, text: string) => {
    const label = decodeEntities(stripTags(text)).trim();
    const url = decodeEntities(href);
    if (!label) return url;
    return label === url ? url : `[${label}](${url})`;
  });
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<li[^>]*>/gi, '\n- ');
  s = s.replace(/<\/li>/gi, '\n');
  s = s.replace(/<\/(p|ul|ol|blockquote|pre|h[1-6]|table|tr)>/gi, '\n\n');
  s = stripTags(s);
  s = decodeEntities(s);
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

export function absolutize(href: string, base: string): string {
  try {
    return new URL(href, base).href;
  } catch {
    return href;
  }
}

export function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned.slice(0, 100).trim() || 'sans-titre';
}

export function sanitizeFolderName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|#^[\]]/g, '-').replace(/\s+/g, ' ').trim();
  return cleaned || 'inconnu';
}

export function extractCookieValue(input: string, name: string): string {
  const match = input.match(new RegExp(`(?:^|;)\\s*${name}=([^;]*)`, 'i'));
  return (match ? match[1] : input).trim();
}

export function buildRedditCookieHeader(input: string): string {
  const session = extractCookieValue(input, 'reddit_session');
  if (!session) {
    throw new Error('Colle la valeur du cookie reddit_session dans les réglages du plugin.');
  }
  if (/[;\r\n]/.test(session)) {
    throw new Error('Le champ reddit_session doit contenir une seule valeur, sans autre cookie ni saut de ligne.');
  }
  if (/^(?:token|token_v2|loid|session_tracker|edgebucket)=/i.test(session)) {
    throw new Error('Ce champ attend la valeur de reddit_session, pas un autre cookie.');
  }
  return `reddit_session=${session}`;
}
