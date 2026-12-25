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

export interface BinaryHttpResult {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
  url: string;
  redirectUrl: string | null;
  redirects: number;
}

interface RawHttpResult {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
  url: string;
  redirectUrl: string | null;
  redirects: number;
}

export interface HttpRequestOptions {
  cookie?: string;
  timeoutMs?: number;
  maxRedirects?: number;
  maxBodyBytes?: number;
  accept?: string;
  allowCrossOriginRedirects?: boolean;
  allowedHosts?: string[];
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const DEFAULT_MAX_BODY_BYTES = 15_000_000;

export function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export async function requestText(url: string, options: HttpRequestOptions = {}): Promise<HttpResult> {
  const result = await requestRaw(url, options);
  return { ...result, body: result.body.toString('utf8') };
}

export async function requestBinary(url: string, options: HttpRequestOptions = {}): Promise<BinaryHttpResult> {
  return requestRaw(url, options);
}

async function requestRaw(url: string, options: HttpRequestOptions): Promise<RawHttpResult> {
  const maxRedirects = options.maxRedirects ?? 5;
  let currentUrl = url;

  for (let redirects = 0; ; redirects += 1) {
    assertAllowedHost(currentUrl, options.allowedHosts);
    const result = await requestOnce(currentUrl, options);
    const location = headerValue(result.headers.location);
    if (!REDIRECT_STATUSES.has(result.status) || !location) {
      return { ...result, redirectUrl: null, redirects };
    }

    const nextUrl = new URL(location, currentUrl).href;
    const crossOrigin = new URL(nextUrl).origin !== new URL(currentUrl).origin;
    const mayFollowCrossOrigin = options.allowCrossOriginRedirects === true && !options.cookie;
    if ((crossOrigin && !mayFollowCrossOrigin) || !isAllowedHost(nextUrl, options.allowedHosts)) {
      return { ...result, redirectUrl: nextUrl, redirects };
    }
    if (redirects >= maxRedirects) {
      throw new Error(`Trop de redirections (limite : ${maxRedirects}).`);
    }
    currentUrl = nextUrl;
  }
}

function requestOnce(url: string, options: HttpRequestOptions): Promise<RawHttpResult> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    if (target.protocol !== 'https:' && target.protocol !== 'http:') {
      reject(new Error(`Protocole HTTP non pris en charge : ${target.protocol}`));
      return;
    }

    const headers: Record<string, string> = {
      Accept: options.accept ?? 'application/json,text/html;q=0.9,*/*;q=0.8',
      'User-Agent': 'reddit-to-obsidian (Obsidian desktop personal saved-post importer)',
    };
    if (options.cookie) headers.Cookie = options.cookie;

    const onResponse = (response: IncomingMessage): void => {
      const chunks: Buffer[] = [];
      let size = 0;
      const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBodyBytes) {
          response.destroy();
          reject(new Error(`La réponse dépasse la limite de ${maxBodyBytes} octets.`));
          return;
        }
        chunks.push(Buffer.from(chunk));
      });
      response.on('error', reject);
      response.on('end', () => {
        resolve({
          status: response.statusCode ?? 0,
          headers: response.headers,
          body: Buffer.concat(chunks),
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

function assertAllowedHost(url: string, allowedHosts: string[] | undefined): void {
  if (!isAllowedHost(url, allowedHosts)) {
    throw new Error(`Hôte non autorisé pour le téléchargement : ${new URL(url).hostname}.`);
  }
}

function isAllowedHost(url: string, allowedHosts: string[] | undefined): boolean {
  if (!allowedHosts?.length) return true;
  const hostname = new URL(url).hostname.toLowerCase();
  return allowedHosts.some((allowed) => {
    const domain = allowed.toLowerCase();
    return hostname === domain || hostname.endsWith(`.${domain}`);
  });
}
