// Connecteur Meta Graph API. Les J’aime et commentaires absents restent null (« Donnée indisponible »).
// Un partage absent d'une lecture réussie vaut 0 : voir compteursDepuisLecture.
// La version de l'API et les noms de métriques sont configurables : Meta les modifie régulièrement.

import { compteursDepuisLecture } from '../lib/compteurs';

export interface MetriquesPost {
  likes: number | null;
  comments: number | null;
  shares: number | null;
  views: number | null;
  reach: number | null;
  followersAtCapture: number | null;
  donneesIndisponibles: string[];
  raw: unknown;
}

export interface PostMeta {
  id: string;
  createdTime: string; // ISO 8601 de Facebook, converti en UTC par le code appelant
  permalink: string | null;
  message: string | null;
  mediaUrl: string | null;
  format: string | null;
}

export class MetaApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly permanent: boolean,
  ) {
    super(message);
  }
}

// v21.0 est retirée le 21/01/2027 : v26.0 (sortie 29/07/2026) est la version la plus récente.
const GRAPH_VERSION = process.env.META_GRAPH_VERSION ?? 'v26.0';
const BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

async function graphGet(path: string, token: string, params: Record<string, string> = {}): Promise<any> {
  const url = new URL(`${BASE}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set('access_token', token);

  let res: Awaited<ReturnType<typeof fetch>>;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  } catch {
    // Message volontairement sans URL : le token figure dans l'URL.
    throw new MetaApiError('Appel Graph API impossible (réseau ou délai dépassé)', 0, false);
  }
  const body = await res.json().catch(() => ({}));

  if (!res.ok) {
    // 401/403 : token ou droits invalides, pas de réessai utile. 429/5xx : réessai.
    const permanent = res.status === 401 || res.status === 403;
    const message = body?.error?.message ?? `Graph API ${res.status}`;
    throw new MetaApiError(message, res.status, permanent);
  }
  return body;
}

/** Liste des publications publiées (et non programmées) d'une page. */
export async function listerPublications(pageId: string, token: string, limite = 25): Promise<PostMeta[]> {
  const body = await graphGet(`/${pageId}/posts`, token, {
    fields: 'id,created_time,permalink_url,message,full_picture,status_type,attachments{media_type,type}',
    limit: String(limite),
  });
  const data: any[] = body?.data ?? [];
  return data.map((p) => ({
    id: p.id,
    createdTime: p.created_time,
    permalink: p.permalink_url ?? null,
    message: p.message ?? null,
    mediaUrl: p.full_picture ?? null,
    format: deduireFormat(p),
  }));
}

function deduireFormat(p: any): string | null {
  const type = p?.attachments?.data?.[0]?.type ?? p?.attachments?.data?.[0]?.media_type ?? null;
  if (!type) return null; // À compléter
  const t = String(type).toLowerCase();
  if (t.includes('video')) return 'vidéo';
  if (t.includes('album') || t.includes('carousel')) return 'carrousel';
  if (t.includes('photo') || t.includes('image')) return 'photo';
  if (t.includes('share') || t.includes('link')) return 'lien';
  return null;
}

/**
 * Métriques d'insights d'une publication. Meta a retiré post_impressions_unique (portée) : la portée se lit
 * désormais avec post_total_media_view_unique, et les vues avec post_media_view (photos, vidéos, carrousels).
 * Les noms sont regroupés ici pour être changés en un seul endroit si Meta les modifie encore.
 */
export const METRIQUES_INSIGHTS_POST = {
  portee: 'post_total_media_view_unique',
  vues: 'post_media_view',
} as const;

export interface ErreurInsight {
  metrique: string;
  /** Motif renvoyé par Meta, nettoyé : jamais de jeton, jamais d'adresse. */
  motif: string;
}

export interface InsightsLus {
  reach: number | null;
  views: number | null;
  erreurs: ErreurInsight[];
  /** Vrai si Meta est en panne ou si sa limite d'appels est atteinte : la lecture doit être reprise plus tard. */
  transitoire: boolean;
}

/** Motif d'une erreur, nettoyé : un jeton ne doit jamais se retrouver dans les données enregistrées. */
function motifErreur(err: MetaApiError): string {
  return err.message.replace(/EAA[\w-]+/g, '[jeton masqué]').slice(0, 300);
}

function valeurInsight(body: any, metrique: string): number | null {
  const item = (body?.data ?? []).find((i: any) => i?.name === metrique);
  const valeur = item?.values?.[0]?.value;
  return typeof valeur === 'number' ? valeur : null;
}

/**
 * Lit la portée et les vues d'une publication, en un seul appel. Si Meta refuse une métrique (400 ou 403),
 * chaque métrique est relue seule : celle qui fonctionne est gardée, et le motif de l'autre est noté.
 * Un jeton invalide (401) est relancé. Une panne ou une limite (0, 429, 5xx) est signalée comme transitoire.
 */
export async function lireInsightsPost(postId: string, token: string): Promise<InsightsLus> {
  const metriques: string[] = Object.values(METRIQUES_INSIGHTS_POST);
  const valeurs = new Map<string, number>();
  const erreurs: ErreurInsight[] = [];
  const enregistrer = (metrique: string, body: any) => {
    const valeur = valeurInsight(body, metrique);
    if (valeur !== null) valeurs.set(metrique, valeur);
    else erreurs.push({ metrique, motif: 'Meta n’a renvoyé aucune valeur' });
  };
  const bilan = (transitoire: boolean): InsightsLus => ({
    reach: valeurs.get(METRIQUES_INSIGHTS_POST.portee) ?? null,
    views: valeurs.get(METRIQUES_INSIGHTS_POST.vues) ?? null,
    erreurs,
    transitoire,
  });

  try {
    const body = await graphGet(`/${postId}/insights`, token, { metric: metriques.join(',') });
    for (const m of metriques) enregistrer(m, body);
    return bilan(false);
  } catch (err) {
    if (!(err instanceof MetaApiError) || err.status === 401) throw err;
    if (err.status === 0 || err.status === 429 || err.status >= 500) {
      for (const m of metriques) erreurs.push({ metrique: m, motif: motifErreur(err) });
      return bilan(true);
    }
  }

  // 400 ou 403 : Meta refuse une métrique (retirée, ou permission absente). Chaque métrique est relue seule.
  for (const m of metriques) {
    try {
      enregistrer(m, await graphGet(`/${postId}/insights`, token, { metric: m }));
    } catch (err) {
      if (!(err instanceof MetaApiError) || err.status === 401) throw err;
      erreurs.push({ metrique: m, motif: motifErreur(err) });
    }
  }
  return bilan(false);
}

/** Abonnés de la page à l'instant de la capture. */
export async function lireAbonnes(pageId: string, token: string): Promise<number | null> {
  const body = await graphGet(`/${pageId}`, token, { fields: 'followers_count' });
  return typeof body?.followers_count === 'number' ? body.followers_count : null;
}

/**
 * Abonnés jour par jour (métrique page_follows : nombre d'abonnés de la page à la fin de chaque jour).
 * Une valeur ou une date illisible est ignorée, jamais remplacée par 0.
 */
export async function lireAbonnesParJour(
  pageId: string,
  token: string,
  depuis: Date,
  jusqu: Date,
): Promise<{ date: Date; valeur: number }[]> {
  const body = await graphGet(`/${pageId}/insights`, token, {
    metric: 'page_follows',
    period: 'day',
    since: depuis.toISOString().slice(0, 10),
    until: jusqu.toISOString().slice(0, 10),
  });
  const valeurs: { value?: unknown; end_time?: unknown }[] = body?.data?.[0]?.values ?? [];
  const releves: { date: Date; valeur: number }[] = [];
  for (const v of valeurs) {
    if (typeof v.value !== 'number' || typeof v.end_time !== 'string') continue;
    // Meta écrit le fuseau sans deux-points (+0000) : on le normalise pour une lecture fiable partout.
    const date = new Date(v.end_time.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
    if (Number.isNaN(date.getTime())) continue;
    releves.push({ date, valeur: v.value });
  }
  return releves;
}

/**
 * Métriques d'une publication à l'échéance. J’aime et commentaires absents : null, listés dans
 * donneesIndisponibles. Partages absents d'une lecture réussie : 0 (voir compteursDepuisLecture).
 */
export async function lireMetriquesPost(postId: string, token: string, pageId: string): Promise<MetriquesPost> {
  const base = await graphGet(`/${postId}`, token, {
    fields: 'reactions.summary(true),comments.summary(true),shares',
  });

  const { likes, comments, shares, indisponibles: donneesIndisponibles } = compteursDepuisLecture(base);

  // Insights : portée et vues. Une métrique absente ou refusée reste « Donnée indisponible », avec son motif (raw).
  const insights = await lireInsightsPost(postId, token);
  const reach = insights.reach;
  const views = insights.views;
  if (reach === null) donneesIndisponibles.push('reach');
  if (views === null) donneesIndisponibles.push('views');

  const followersAtCapture = await lireAbonnes(pageId, token).catch(() => null);
  if (followersAtCapture === null) donneesIndisponibles.push('followers_at_capture');

  return {
    likes,
    comments,
    shares,
    views,
    reach,
    followersAtCapture,
    donneesIndisponibles,
    raw: { base, insights: { reach, views }, erreurs_insights: insights.erreurs },
  };
}

/**
 * Résout l'identifiant numérique d'une page à partir de son nom d'utilisateur
 * (ex. « gazetytsidika »). Utilisé une seule fois par page, puis stocké.
 */
export async function resoudrePageId(nomUtilisateur: string, token: string): Promise<string | null> {
  const body = await graphGet(`/${encodeURIComponent(nomUtilisateur)}`, token, { fields: 'id' });
  return typeof body?.id === 'string' ? body.id : null;
}

/**
 * Identifiant et nom de la page à laquelle appartient un jeton de page : Meta répond avec la page elle-même.
 * Permet de vérifier un identifiant sans dépendre d'une URL (certaines pages n'ont qu'une URL profile.php).
 */
export async function lireIdentifiantDuJeton(token: string): Promise<{ id: string; name: string } | null> {
  const body = await graphGet('/me', token, { fields: 'id,name' });
  return typeof body?.id === 'string' && typeof body?.name === 'string' ? { id: body.id, name: body.name } : null;
}

/** Extrait le nom d'utilisateur d'une URL Facebook (vide si c'est une URL profile.php?id=...). */
export function nomUtilisateurDepuisUrl(url: string): string | null {
  const m = url.match(/facebook\.com\/([^/?#]+)/i);
  if (!m || m[1] === 'profile.php') return null;
  return m[1] ?? null;
}

/** Photo de profil et photo de couverture d'une page. Ces URL sont temporaires : à télécharger aussitôt. */
export async function lirePhotosPage(pageId: string, token: string): Promise<{ profil: string | null; couverture: string | null }> {
  const body = await graphGet(`/${pageId}`, token, { fields: 'picture.type(large){url},cover{source}' });
  return {
    profil: typeof body?.picture?.data?.url === 'string' ? body.picture.data.url : null,
    couverture: typeof body?.cover?.source === 'string' ? body.cover.source : null,
  };
}

/** Adresse neuve de l'image d'une publication : les adresses Facebook expirent, Meta en fournit une autre. */
export async function lireImagePublication(postId: string, token: string): Promise<string | null> {
  const body = await graphGet(`/${postId}`, token, { fields: 'full_picture' });
  return typeof body?.full_picture === 'string' ? body.full_picture : null;
}

const HOTES_IMAGES = /(\.|^)(fbcdn\.net|facebook\.com)$/i;
const TYPES_IMAGES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const TAILLE_MAX_IMAGE = 3 * 1024 * 1024;

/** Télécharge une image. Seuls les hôtes Facebook, en HTTPS et les types image sont acceptés. */
export async function telechargerImage(url: string): Promise<{ mime: string; contenu: Buffer }> {
  const adresse = new URL(url);
  if (adresse.protocol !== 'https:' || !HOTES_IMAGES.test(adresse.hostname)) {
    throw new Error('Hôte d’image refusé');
  }
  const res = await fetch(adresse, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
  if (!res.ok) throw new Error(`Image indisponible (${res.status})`);
  const mime = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!TYPES_IMAGES.includes(mime)) throw new Error('Type d’image non accepté');
  const contenu = Buffer.from(await res.arrayBuffer());
  if (contenu.length === 0 || contenu.length > TAILLE_MAX_IMAGE) throw new Error('Taille d’image non acceptée');
  return { mime, contenu };
}

/** Publications publiées depuis une date (rattrapage), de la plus récente à la plus ancienne. Suit la pagination Facebook. */
export async function listerPublicationsDepuis(pageId: string, token: string, depuis: Date, pagesMax = 30): Promise<PostMeta[]> {
  const resultat: PostMeta[] = [];
  let curseur: string | undefined;
  for (let i = 0; i < pagesMax; i++) {
    const params: Record<string, string> = {
      fields: 'id,created_time,permalink_url,message,full_picture,status_type,attachments{media_type,type}',
      limit: '100',
    };
    if (curseur) params.after = curseur;
    const body = await graphGet(`/${pageId}/posts`, token, params);
    const data: any[] = body?.data ?? [];
    let termine = false;
    for (const p of data) {
      const creeA = normaliserDateMeta(p.created_time);
      if (Number.isNaN(creeA.getTime())) continue;
      if (creeA.getTime() < depuis.getTime()) {
        termine = true;
        break;
      }
      resultat.push({
        id: p.id,
        createdTime: creeA.toISOString(),
        permalink: p.permalink_url ?? null,
        message: p.message ?? null,
        mediaUrl: p.full_picture ?? null,
        format: deduireFormat(p),
      });
    }
    curseur = body?.paging?.cursors?.after;
    if (termine || data.length === 0 || !body?.paging?.next || !curseur) break;
  }
  return resultat;
}

/** Facebook renvoie des dates au format +0000 : on les normalise en +00:00. */
function normaliserDateMeta(valeur: string): Date {
  return new Date(String(valeur).replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
}
