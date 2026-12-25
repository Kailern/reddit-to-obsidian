import { Buffer } from 'node:buffer';
import { get as httpGet } from 'node:http';
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';
import { get as httpsGet } from 'node:https';

export interface HttpResult {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
  url: string;
  redirectUrl: string | null;
  redirects: number;
}

export interface HttpRequestOptions {
  cookie?: string;
  timeoutMs?: number;
  maxRedirects?: number;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_BODY_BYTES = 15_000_000;

export function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export async function requestText(url: string, options: HttpRequestOptions = {}): Promise<HttpResult> {
  const maxRedirects = options.maxRedirects ?? 5;
  let currentUrl = url;

  for (let redirects = 0; ; redirects += 1) {
    const result = await requestOnce(currentUrl, options);
    const location = headerValue(result.headers.location);
    if (!REDIRECT_STATUSES.has(result.status) || !location) {
      return { ...result, redirectUrl: null, redirects };
    }

    const nextUrl = new URL(location, currentUrl).href;
    if (new URL(nextUrl).origin !== new URL(currentUrl).origin) {
      return { ...result, redirectUrl: nextUrl, redirects };
    }
    if (redirects >= maxRedirects) {
      throw new Error(`Trop de redirections Reddit (limite : ${maxRedirects}).`);
    }
    currentUrl = nextUrl;
  }
}

function requestOnce(url: string, options: HttpRequestOptions): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    if (target.protocol !== 'https:' && target.protocol !== 'http:') {
      reject(new Error(`Protocole HTTP non pris en charge : ${target.protocol}`));
      return;
    }

    const headers: Record<string, string> = {
      Accept: 'application/json,text/html;q=0.9,*/*;q=0.8',
      'User-Agent': 'reddit-to-obsidian (Obsidian desktop personal saved-post importer)',
    };
    if (options.cookie) headers.Cookie = options.cookie;

    const onResponse = (response: IncomingMessage): void => {
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          response.destroy();
          reject(new Error('La réponse Reddit dépasse la limite de 15 Mo.'));
          return;
        }
        chunks.push(Buffer.from(chunk));
      });
      response.on('error', reject);
      response.on('end', () => {
        resolve({
          status: response.statusCode ?? 0,
          headers: response.headers,
          body: Buffer.concat(chunks).toString('utf8'),
          url,
          redirectUrl: null,
          redirects: 0,
        });
      });
    };

    const request = target.protocol === 'https:'
      ? httpsGet(target, { headers }, onResponse)
      : httpGet(target, { headers }, onResponse);
    request.on('error', reject);
    request.setTimeout(options.timeoutMs ?? 30000, () => {
      request.destroy(new Error(`Délai dépassé après ${options.timeoutMs ?? 30000} ms pour ${url}.`));
    });
  });
}
