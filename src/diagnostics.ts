import { headerValue } from './http';
import type { HttpResult } from './http';
import { decodeEntities, stripTags } from './utils';

export function assertSameUser(configured: string, authenticated: string): void {
  if (configured.toLowerCase() !== authenticated.toLowerCase()) {
    throw new Error(
      `Le cookie est connecté à u/${authenticated}, mais le réglage indique u/${configured}. Corrige le pseudo ou utilise le cookie de ce compte.`,
    );
  }
}

export function validateJsonResponse(result: HttpResult, stage: string): void {
  if (result.redirectUrl) {
    throw new Error(
      `${stage} : Reddit redirige vers ${result.redirectUrl} (HTTP ${result.status}) au lieu de répondre sur old.reddit.com. La session n'a pas été acceptée pour l'URL demandée.`,
    );
  }

  const title = pageTitle(result.body);
  const contentType = headerValue(result.headers['content-type']) ?? 'inconnu';
  if (result.status === 403) {
    const blocked = /^blocked$/i.test(title) || /blocked by network security/i.test(result.body);
    throw new Error(
      blocked
        ? `${stage} : HTTP 403, page « Blocked ». Reddit filtre la requête depuis Obsidian (réseau ou empreinte client), indépendamment de la validité du cookie.`
        : `${stage} : HTTP 403. Reddit refuse cette requête avec le cookie fourni.`,
    );
  }
  if (result.status === 429) {
    throw new Error(`${stage} : HTTP 429. Reddit limite le taux de requêtes ; réessaie plus tard.`);
  }
  if (result.status >= 400) {
    throw new Error(`${stage} : HTTP ${result.status}${title ? `, page « ${title} »` : ''} sur ${result.url}.`);
  }
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`${stage} : réponse HTTP ${result.status} inattendue sur ${result.url}.`);
  }
  if (!contentType.toLowerCase().includes('json')) {
    throw new Error(
      `${stage} : HTTP ${result.status} mais Content-Type ${contentType}, page « ${title || 'sans titre'} » au lieu du JSON attendu. Reddit a probablement renvoyé une page d'accueil ou de login.`,
    );
  }
}

function pageTitle(body: string): string {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(body);
  return match ? decodeEntities(stripTags(match[1])).trim().slice(0, 160) : '';
}
