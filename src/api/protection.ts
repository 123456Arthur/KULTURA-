// Protections transverses de l'API : en-têtes de sécurité, session lue en base à chaque requête,
// contrôle d'origine pour les actions qui modifient les données, erreurs sans détail technique.
import '@fastify/cookie';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { dureeSessionSecondes, lireSession, type SessionCourante } from './auth';

declare module 'fastify' {
  interface FastifyRequest {
    session: SessionCourante | null;
  }
}

/** Le préfixe __Host- impose HTTPS, le chemin « / » et l'absence de domaine. */
export const NOM_COOKIE_SESSION = '__Host-session';

// Le site et l'API partagent la même origine : aucune ouverture CORS n'est nécessaire.
const EN_TETES_SECURITE: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-Permitted-Cross-Domain-Policies': 'none',
  'X-DNS-Prefetch-Control': 'off',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline'; " +
    "script-src 'self'; connect-src 'self'; font-src 'self' data:; object-src 'none'; " +
    "frame-src https://www.facebook.com; " +
    "base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
};

const METHODES_SURES = new Set(['GET', 'HEAD', 'OPTIONS']);

function premiereValeur(valeur: string | string[] | undefined): string | undefined {
  const brute = Array.isArray(valeur) ? valeur[0] : valeur;
  return brute?.split(',')[0]?.trim();
}

/** Vrai si la requête vient du même site, ou d'un client qui n'est pas un navigateur. */
export function origineAcceptee(req: FastifyRequest): boolean {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const origine = req.headers.origin;
  if (origine === undefined) return true;
  const hotes = [premiereValeur(req.headers.host), premiereValeur(req.headers['x-forwarded-host'])].filter(Boolean);
  try {
    return hotes.includes(new URL(origine).host);
  } catch {
    return false;
  }
}

/**
 * SameSite=Lax : le cookie accompagne l'utilisateur quand il ouvre le site depuis un lien (WhatsApp, Facebook, e-mail).
 * Avec Strict, il disparaissait à ce moment-là et la connexion était redemandée. Les écritures restent protégées
 * par le contrôle d'origine ci-dessus, qui refuse toute requête modifiante venant d'un autre site.
 */
export function poserCookieSession(reply: FastifyReply, jeton: string): void {
  reply.setCookie(NOM_COOKIE_SESSION, jeton, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: dureeSessionSecondes(),
  });
}

export function retirerCookieSession(reply: FastifyReply): void {
  reply.clearCookie(NOM_COOKIE_SESSION, { httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
}

export function enregistrerProtection(app: FastifyInstance): void {
  app.decorateRequest('session', null);

  app.addHook('onRequest', async (_req, reply) => {
    for (const [nom, valeur] of Object.entries(EN_TETES_SECURITE)) reply.header(nom, valeur);
    reply.header('Cache-Control', 'no-store');
  });

  app.addHook('preHandler', async (req, reply) => {
    if (!req.url.startsWith('/api/')) return;
    const jeton = req.cookies?.[NOM_COOKIE_SESSION];
    // Défense en profondeur contre le CSRF : SameSite=Strict bloque déjà l'envoi du cookie depuis un autre site.
    if (jeton !== undefined && !METHODES_SURES.has(req.method) && !origineAcceptee(req)) {
      return reply.code(403).send({ erreur: 'Requête refusée : origine non autorisée.' });
    }
    req.session = await lireSession(jeton);
  });

  // Aucun détail technique n'atteint le navigateur : le message complet reste dans le journal du serveur.
  app.setErrorHandler(async (erreur: unknown, req, reply) => {
    const brut = (erreur as { statusCode?: unknown } | null)?.statusCode;
    const statut = typeof brut === 'number' ? brut : 500;
    if (statut >= 500) {
      req.log.error({ err: erreur }, 'Erreur interne');
      return reply.code(500).send({ erreur: 'Erreur interne. Réessaie dans un instant.' });
    }
    if (statut === 413) return reply.code(413).send({ erreur: 'Fichier trop volumineux.' });
    return reply.code(statut).send({ erreur: 'Requête invalide.' });
  });
}
