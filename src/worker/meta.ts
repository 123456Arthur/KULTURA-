// Connecteur Meta Graph API. Les métriques absentes restent null (« Donnée indisponible »).
// La version de l'API et les noms de métriques sont configurables : Meta les modifie régulièrement.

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

/** Abonnés de la page à l'instant de la capture. */
export async function lireAbonnes(pageId: string, token: string): Promise<number | null> {
  const body = await graphGet(`/${pageId}`, token, { fields: 'followers_count' });
  return typeof body?.followers_count === 'number' ? body.followers_count : null;
}

/**
 * Métriques d'une publication à l'échéance. Chaque champ absent devient null
 * et est listé dans donneesIndisponibles.
 */
export async function lireMetriquesPost(postId: string, token: string, pageId: string): Promise<MetriquesPost> {
  const donneesIndisponibles: string[] = [];

  const base = await graphGet(`/${postId}`, token, {
    fields: 'reactions.summary(true),comments.summary(true),shares',
  });

  const likes = typeof base?.reactions?.summary?.total_count === 'number' ? base.reactions.summary.total_count : null;
  const comments = typeof base?.comments?.summary?.total_count === 'number' ? base.comments.summary.total_count : null;
  const shares = typeof base?.shares?.count === 'number' ? base.shares.count : null;
  if (likes === null) donneesIndisponibles.push('likes');
  if (comments === null) donneesIndisponibles.push('comments');
  if (shares === null) donneesIndisponibles.push('shares');

  // Insights : métriques lues telles que renvoyées. Une métrique absente = indisponible.
  let views: number | null = null;
  let reach: number | null = null;
  try {
    const insights = await graphGet(`/${postId}/insights`, token, {
      metric: 'post_impressions_unique,post_video_views',
    });
    for (const item of insights?.data ?? []) {
      const valeur = item?.values?.[0]?.value;
      if (item.name === 'post_impressions_unique' && typeof valeur === 'number') reach = valeur;
      if (item.name === 'post_video_views' && typeof valeur === 'number') views = valeur;
    }
  } catch (err) {
    // Une erreur d'insights ne doit pas bloquer les autres métriques, mais elle est signalée.
    if (err instanceof MetaApiError && err.permanent) throw err;
  }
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
    raw: { base, reach, views },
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
