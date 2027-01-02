// API sécurisée. Aucun token Meta n'est jamais renvoyé. BTC est exclue de chaque requête.
import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { enregistrerDefense, enregistrerSecurite } from './defense';
import { db } from '../lib/db';
import { passeDeCollecte } from '../worker/passe';
import { doitLancerRattrapage } from '../lib/rattrapage-visite';
import { lirePasseReussie } from '../lib/sante';
import { rattraperTout } from '../worker/index';
import { verifierJetonGitHub } from '../lib/passe-auth';
import {
  aLeRole, blocageConnexion, creerSession, effacerEchecsConnexion, enregistrerEchecConnexion, hachageFactice,
  nettoyerSessions, revoquerSession, SEUIL_ADRESSE_IP, SEUIL_COMPTE, verifierMotDePasse, type Role, type SessionCourante,
} from './auth';
import { enregistrerProtection, NOM_COOKIE_SESSION, poserCookieSession, retirerCookieSession } from './protection';
import { enregistrerComptes } from './comptes';
import { enregistrerReinitialisation } from './reinitialisation';
import { auditer } from '../lib/audit';
import { LONGUEUR_MAX_MOT_DE_PASSE, lireDateSaisie } from '../lib/securite';
import { COLONNES_PUBLICATIONS, COLONNES_RELEVES, FUSEAU, validerPeriodeExport, versCsv } from '../lib/exports';
import { STATUT_CAPTURE_FR, libelleManquant, manquantesReelles, texteIndisponibles } from '../lib/mesure';
import { validerReglages, type ReglagesSaisis } from '../lib/reglages';
import { chiffrer, dechiffrer } from '../lib/secrets';
import { progressionAbonnes, tauxEngagement } from '../lib/calculs';
import { calculerTableauGlobal } from '../lib/tableau-global';
import { aujourdhuiMadagascar, DATE_DEBUT_EXPORT } from '../lib/export-donnees';
import { ExportTropLourd, construireClasseurDansUnFil } from '../lib/export-en-fil';
import { creerCacheExport } from '../lib/export-cache';
import { enregistrerExpert } from './expert';
import { solutionAlerte, synchroniserAlertes } from '../lib/alertes';
import { mesurerImage } from '../lib/image-stats';
import { enregistrerVeille } from './veille';
import { enregistrerAtelier } from './atelier';
import { enregistrerObjectifs, rythmesDesPages, verdictsDesPages } from './objectifs';
import { enregistrerDebrief } from './debrief';
import { genererIdeesAutomatiques } from '../lib/idees-auto';
import { analyserPublication, construireReference, type ImageAnalysee, type LignePourReference } from '../lib/pourquoi-percee';
import {
  ageEnHeures,
  intervalleActualisationHeures,
  mesureAAge,
  prochaineMesureLe,
  toleranceAgeHeures,
} from '../lib/actualisation';
import { enregistrerMesure } from '../lib/mesures';
import { lireMetriquesPost, MetaApiError, type MetriquesPost } from '../worker/meta';
import {
  construireSauvegarde,
  ErreurRestauration,
  restaurerSauvegarde,
  verifierSauvegarde,
  type SauvegardeDonnees,
} from '../lib/sauvegarde';

// Un seul relais devant l'application (le proxy de Render) : l'adresse qu'il ajoute est la seule retenue comme IP du client.
// Le journal ne garde que le chemin : le jeton de réinitialisation voyage dans la requête (?jeton=…) et ne doit jamais être écrit.
export const app = Fastify({
  logger: {
    serializers: {
      req: (requete: { method: string; url?: string; ip: string }) => ({
        method: requete.method,
        url: (requete.url ?? '').split('?')[0],
        remoteAddress: requete.ip,
      }),
    },
  },
  trustProxy: (_adresse: string, saut: number) => saut < 1,
});
await app.register(cookie);
// En-têtes de sécurité, session lue en base, contrôle d'origine et erreurs sans détail : voir protection.ts.
enregistrerProtection(app);
enregistrerDefense(app);

/**
 * Vérifie la session (lue en base par enregistrerProtection), le changement de mot de passe obligatoire
 * et le rôle minimum. Renvoie la session, ou une réponse 401/403.
 */
function exiger(req: any, reply: any, minimum: Role): SessionCourante | null {
  const s: SessionCourante | null = req.session ?? null;
  if (!s) {
    reply.code(401).send({ erreur: 'Non authentifié' });
    return null;
  }
  if (s.doitChangerMotDePasse) {
    reply.code(403).send({ erreur: 'Changement de mot de passe requis', code: 'CHANGEMENT_REQUIS' });
    return null;
  }
  if (!aLeRole(s, minimum)) {
    reply.code(403).send({ erreur: 'Droits insuffisants' });
    return null;
  }
  return s;
}

const SQL_PAGES_AUTORISEES = `
  SELECT p.id, p.code, p.nom, p.domaine, p.url, p.statut, p.followers_initiaux, p.followers_cibles,
         p.token_chiffre IS NOT NULL AS acces_configure,
         p.facebook_page_id IS NOT NULL AS identifiant_resolu,
         EXISTS (SELECT 1 FROM medias m WHERE m.page_id = p.id AND m.kind = 'profil') AS a_photo_profil,
         EXISTS (SELECT 1 FROM medias m WHERE m.page_id = p.id AND m.kind = 'couverture') AS a_photo_couverture,
         (SELECT followers FROM page_follower_snapshots s WHERE s.page_id = p.id ORDER BY captured_at DESC LIMIT 1) AS followers_actuels
    FROM pages p
   WHERE lower(p.code) <> 'btc' AND lower(p.nom) NOT LIKE 'btc%'
   ORDER BY p.nom`;

/** Connexion. Même réponse pour une adresse inconnue, un mot de passe faux ou un compte désactivé. */
app.post('/api/auth/login', async (req, reply) => {
  const { email, motDePasse } = (req.body ?? {}) as { email?: unknown; motDePasse?: unknown };
  if (typeof email !== 'string' || typeof motDePasse !== 'string' || email.length > 200) {
    return reply.code(400).send({ erreur: 'Données invalides' });
  }
  const adresse = email.trim().toLowerCase();
  const cleCompte = `courriel:${adresse}`;
  const cleIp = `ip:${req.ip}`;
  const minutes = await blocageConnexion([cleCompte, cleIp]);
  if (minutes !== null) {
    return reply.code(429).send({ erreur: `Trop de tentatives. Réessaie dans ${minutes} minute(s).` });
  }

  const { rows } = await db().query(
    `SELECT id, password_hash, role, actif, nom, doit_changer_mot_de_passe, proprietaire FROM users WHERE email = $1`,
    [adresse],
  );
  const u = rows[0];
  // Mot de passe trop long : refusé sans calcul coûteux. Adresse inconnue : même calcul que pour une adresse connue.
  const motOk = motDePasse.length <= LONGUEUR_MAX_MOT_DE_PASSE
    && (await verifierMotDePasse(motDePasse, u ? u.password_hash : await hachageFactice()));
  if (!u || !u.actif || !motOk) {
    await enregistrerEchecConnexion([
      { cle: cleCompte, seuil: SEUIL_COMPTE },
      { cle: cleIp, seuil: SEUIL_ADRESSE_IP },
    ]);
    await auditer(u?.id ?? null, 'connexion_echec', adresse);
    return reply.code(401).send({ erreur: 'Identifiants incorrects' });
  }

  await effacerEchecsConnexion(cleCompte);
  await db().query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [u.id]);
  await auditer(u.id, 'connexion', null);
  await nettoyerSessions();
  poserCookieSession(reply, await creerSession(u.id));
  return {
    role: u.role, nom: u.nom, email: adresse, doitChangerMotDePasse: u.doit_changer_mot_de_passe, proprietaire: u.proprietaire,
  };
});

app.post('/api/auth/logout', async (req, reply) => {
  await revoquerSession(req.cookies?.[NOM_COOKIE_SESSION]);
  if (req.session) await auditer(req.session.userId, 'deconnexion', null);
  retirerCookieSession(reply);
  return { ok: true };
});

app.get('/api/sante', async () => ({ ok: true }));

/** Profil de la personne connectée. Accessible même quand le changement de mot de passe est obligatoire. */
app.get('/api/me', async (req, reply) => {
  const s = req.session;
  if (!s) return reply.code(401).send({ erreur: 'Non authentifié' });
  void rattraperALaVisite();
  return {
    role: s.role, nom: s.nom, email: s.email, doitChangerMotDePasse: s.doitChangerMotDePasse, proprietaire: s.proprietaire,
  };
});

app.get('/api/pages', async (req, reply) => {
  if (!exiger(req, reply, 'lecteur')) return;
  const { rows } = await db().query(SQL_PAGES_AUTORISEES);
  // Statut de l'objectif : le verdict unique du rythme (rythme.ts), le même que Cap 2027 et le tableau de bord.
  const verdicts = await verdictsDesPages();
  return rows.map((p) => {
    const progression = progressionAbonnes(p.followers_actuels, p.followers_cibles);
    return { ...p, progression, statut_objectif: verdicts.get(String(p.code)) ?? 'a_completer' };
  });
});

/** Réglages d'une page (administrateur). Le token est chiffré avant stockage et n'est jamais renvoyé. */
app.put('/api/pages/:code/reglages', async (req, reply) => {
  const s = exiger(req, reply, 'administrateur');
  if (!s) return;
  const { code } = req.params as { code: string };
  if (code.trim().toLowerCase() === 'btc') return reply.code(404).send({ erreur: 'Page introuvable' });

  const page = (await db().query(
    `SELECT id, statut, followers_cibles, token_chiffre IS NOT NULL AS a_token FROM pages WHERE code = $1`,
    [code])).rows[0];
  if (!page) return reply.code(404).send({ erreur: 'Page introuvable' });

  const corps = (req.body ?? {}) as ReglagesSaisis;
  const erreurs = validerReglages(corps);
  if (erreurs.length > 0) return reply.code(400).send({ erreur: erreurs.join(' ; ') });

  const tokenSaisi = typeof corps.token === 'string' && corps.token.trim() !== '' ? corps.token.trim() : null;
  const statut = typeof corps.statut === 'string' ? corps.statut : page.statut;
  if (statut === 'actif' && tokenSaisi === null && !page.a_token) {
    return reply.code(400).send({ erreur: 'Un token est nécessaire pour activer la collecte.' });
  }
  const cibles = corps.followers_cibles !== undefined ? Number(corps.followers_cibles) : page.followers_cibles;

  await db().query(
    `UPDATE pages SET token_chiffre = COALESCE($2, token_chiffre), statut = $3, followers_cibles = $4 WHERE id = $1`,
    [page.id, tokenSaisi === null ? null : chiffrer(tokenSaisi), statut, cibles],
  );
  await db().query(`INSERT INTO audit_logs (user_id, action, cible) VALUES ($1, 'reglages_page', $2)`, [s.userId, code]);
  return { ok: true };
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const introuvable = (reply: any) => reply.code(404).send({ erreur: 'Introuvable' });

/** Photo de profil ou de couverture d'une page, servie depuis le cache de la base. */
app.get('/api/medias/pages/:code/:kind', async (req, reply) => {
  if (!exiger(req, reply, 'lecteur')) return;
  const { code, kind } = req.params as { code: string; kind: string };
  if (code.trim().toLowerCase() === 'btc' || !['profil', 'couverture'].includes(kind)) return introuvable(reply);
  const media = (await db().query(
    `SELECT m.mime, m.contenu FROM medias m JOIN pages p ON p.id = m.page_id WHERE p.code = $1 AND m.kind = $2`,
    [code, kind])).rows[0];
  if (!media) return introuvable(reply);
  reply.header('Content-Type', media.mime);
  reply.header('Cache-Control', 'private, max-age=3600');
  return reply.send(media.contenu);
});

/** Image d'une publication, servie depuis le cache de la base. */
app.get('/api/medias/posts/:id', async (req, reply) => {
  if (!exiger(req, reply, 'lecteur')) return;
  const { id } = req.params as { id: string };
  if (!UUID.test(id)) return introuvable(reply);
  const media = (await db().query(
    `SELECT m.mime, m.contenu FROM medias m
       JOIN posts po ON po.id = m.post_id
       JOIN pages pg ON pg.id = po.page_id
      WHERE m.post_id = $1 AND lower(pg.code) <> 'btc'`,
    [id])).rows[0];
  if (!media) return introuvable(reply);
  reply.header('Content-Type', media.mime);
  reply.header('Cache-Control', 'private, max-age=3600');
  return reply.send(media.contenu);
});

/** Tableau de bord global : totaux et comparaisons sur 7 pages. Valeurs absentes = null. */
app.get('/api/dashboard/global', async (req, reply) => {
  if (!exiger(req, reply, 'lecteur')) return;
  const { from, to } = (req.query ?? {}) as { from?: unknown; to?: unknown };
  const debutSaisi = lireDateSaisie(from);
  const finSaisie = lireDateSaisie(to);
  if (debutSaisi === 'invalide' || finSaisie === 'invalide') {
    return reply.code(400).send({ erreur: 'Date invalide (format AAAA-MM-JJ).' });
  }
  const debut = debutSaisi ?? new Date(Date.now() - 30 * 86400_000);
  const fin = finSaisie ?? new Date();

  // Calcul partagé avec l'export Excel (tableau-global.ts) : mêmes chiffres à l'écran et dans le fichier.
  const tableau = await calculerTableauGlobal(debut, fin, await rythmesDesPages().catch(() => new Map()));
  return { periode: { debut, fin }, ...tableau };
});

app.get('/api/pages/:code/dashboard', async (req, reply) => {
  if (!exiger(req, reply, 'lecteur')) return;
  const { code } = req.params as { code: string };
  if (code.trim().toLowerCase() === 'btc') return reply.code(404).send({ erreur: 'Page introuvable' });

  const page = (await db().query(
    `SELECT id, code, nom, domaine, followers_initiaux, followers_cibles, statut,
            token_chiffre IS NOT NULL AS acces_configure,
            EXISTS (SELECT 1 FROM medias m WHERE m.page_id = pages.id AND m.kind = 'profil') AS a_photo_profil,
            EXISTS (SELECT 1 FROM medias m WHERE m.page_id = pages.id AND m.kind = 'couverture') AS a_photo_couverture
       FROM pages WHERE code = $1 AND lower(code) <> 'btc'`,
    [code])).rows[0];
  if (!page) return reply.code(404).send({ erreur: 'Page introuvable' });

  const objectifs = (await db().query(
    `SELECT periode_debut, periode_fin, cible_followers, cible_likes, cible_partages, cible_reach
       FROM objectives WHERE page_id = $1 ORDER BY periode_debut NULLS LAST`, [page.id])).rows;

  const evolution = (await db().query(
    `SELECT captured_at::date AS jour, followers FROM page_follower_snapshots
      WHERE page_id = $1 ORDER BY captured_at DESC LIMIT 90`, [page.id])).rows;

  const actuels = evolution[0]?.followers ?? null;
  const progression = progressionAbonnes(actuels, page.followers_cibles);
  const statut = (await verdictsDesPages()).get(code) ?? 'a_completer';

  // statut_objectif (en avance, en retard…) : le statut de collecte de la page reste dans `statut`.
  return { page: { ...page, followers_actuels: actuels, progression, statut_objectif: statut }, objectifs, evolution: evolution.reverse() };
});

/** Publications d'une semaine ou d'un mois, avec filtres. */
app.get('/api/posts', async (req, reply) => {
  if (!exiger(req, reply, 'lecteur')) return;
  const q = (req.query ?? {}) as { page?: string; from?: unknown; to?: unknown; format?: string; tri?: string; limite?: string };
  const debut = lireDateSaisie(q.from);
  const fin = lireDateSaisie(q.to);
  if (debut === 'invalide' || fin === 'invalide') {
    return reply.code(400).send({ erreur: 'Date invalide (format AAAA-MM-JJ).' });
  }
  const tris: Record<string, string> = {
    date: 'p.published_at DESC',
    engagement: 'm.engagement_rate DESC NULLS LAST',
    portee: 'm.reach DESC NULLS LAST',
    likes: 'm.likes DESC NULLS LAST',
  };
  const ordre = tris[q.tri ?? 'date'] ?? tris.date;
  const limite = Math.min(2000, Math.max(1, Math.floor(Number(q.limite)) || 2000));
  const { rows } = await db().query(
    `SELECT p.id, p.published_at, p.permalink, p.caption, p.format, p.capture_status, p.capture_due_at,
            CASE WHEN p.media_url LIKE 'https://%' THEN p.media_url END AS media_url,
            EXISTS (SELECT 1 FROM medias md WHERE md.post_id = p.id) AS a_photo,
            pg.code AS page_code, pg.nom AS page_nom,
            m.mesure_le AS derniere_mesure_le,
            m.likes, m.comments, m.shares, m.views, m.reach, m.engagement_rate, m.denominateur_type, m.donnees_indisponibles,
            count(*) OVER ()::int AS total_filtre
       FROM posts p
       JOIN pages pg ON pg.id = p.page_id AND lower(pg.code) <> 'btc'
       LEFT JOIN LATERAL (
         SELECT mp.* FROM mesures_publication mp
          WHERE mp.post_id = p.id
          ORDER BY mp.mesure_le DESC
          LIMIT 1
       ) m ON true
      WHERE ($1::text IS NULL OR pg.code = $1)
        AND ($2::timestamptz IS NULL OR p.published_at >= $2)
        AND ($3::timestamptz IS NULL OR p.published_at < $3)
        AND ($4::text IS NULL OR p.format = $4)
      ORDER BY ${ordre}
      LIMIT $5`,
    [q.page ?? null, debut ? debut.toISOString() : null, fin ? fin.toISOString() : null, q.format ?? null, limite],
  );
  return rows;
});

/** Pourcentage signé et arrondi : -0,4 s’affiche « 0 », jamais « -0 ». */
const pourcentageSigne = (v: number): string => {
  const r = Math.round(v) || 0;
  return r > 0 ? `+${r}` : `${r}`;
};

/** Classement des publications ayant le plus marché, avec explication factuelle. */
app.get('/api/posts/top', async (req, reply) => {
  if (!exiger(req, reply, 'lecteur')) return;
  const { rows } = await db().query(
    `SELECT p.id, p.published_at, p.permalink, p.format, pg.nom AS page_nom, pg.code AS page_code,
            CASE WHEN p.media_url LIKE 'https://%' THEN p.media_url END AS media_url,
            EXISTS (SELECT 1 FROM medias md WHERE md.post_id = p.id) AS a_photo,
            p.caption, m.likes, m.comments, m.shares, m.views, m.impressions, m.reach, m.engagement_rate,
            m.followers_at_capture, m.captured_at, m.type_capture,
            CASE WHEN m.likes IS NULL OR m.comments IS NULL THEN NULL ELSE m.likes + m.comments + COALESCE(m.shares, 0) END AS interactions,
            AVG(m.engagement_rate) OVER (PARTITION BY p.page_id) AS engagement_moyen_page,
            AVG(CASE WHEN m.likes IS NULL OR m.comments IS NULL THEN NULL ELSE m.likes + m.comments + COALESCE(m.shares, 0) END) OVER (PARTITION BY p.page_id) AS interactions_moyennes_page,
            COUNT(*) OVER (PARTITION BY p.page_id, p.format) AS nb_meme_format
       FROM posts p
       JOIN pages pg ON pg.id = p.page_id AND lower(pg.code) <> 'btc'
       JOIN LATERAL (
         SELECT ms.likes, ms.comments, ms.shares, ms.views, ms.impressions, ms.reach, ms.engagement_rate,
                ms.followers_at_capture, ms.captured_at, ms.type_capture
           FROM metric_snapshots ms
          WHERE ms.post_id = p.id AND ms.type_capture IN ('J+36h', 'import')
          ORDER BY (ms.type_capture = 'J+36h') DESC, ms.captured_at DESC
          LIMIT 1
       ) m ON true
      WHERE m.likes IS NOT NULL OR m.engagement_rate IS NOT NULL
      ORDER BY m.engagement_rate DESC NULLS LAST, interactions DESC NULLS LAST, m.reach DESC NULLS LAST
      LIMIT 20`,
  );
  return rows.map((r) => {
    // Une valeur absente n’est jamais comptée comme 0 : sans taux mesuré, aucun écart chiffré.
    const taux = r.engagement_rate === null ? null : Number(r.engagement_rate);
    const moyenne = r.engagement_moyen_page === null ? null : Number(r.engagement_moyen_page);
    const ecart = taux !== null && moyenne !== null && moyenne > 0 ? ((taux / moyenne) - 1) * 100 : null;
    // Le format n’est cité que s’il est connu : sans lui, l’explication ne mentionne aucun format.
    const formatTexte = r.format ? `, format ${r.format}` : '';
    let explication: string;
    if (ecart !== null) {
      explication = `${pourcentageSigne(ecart)} % d’engagement par rapport à la moyenne de la page${formatTexte}.`;
    } else if (r.likes !== null && r.comments !== null && r.interactions !== null && r.interactions_moyennes_page && Number(r.interactions_moyennes_page) > 0) {
      const ecartInter = ((Number(r.interactions) / Number(r.interactions_moyennes_page)) - 1) * 100;
      explication = `${pourcentageSigne(ecartInter)} % d’interactions (réactions, commentaires, partages) par rapport à la moyenne de la page${formatTexte}. Taux d’engagement non calculé : nombre d’abonnés inconnu à la mesure.`;
    } else {
      explication = 'À compléter : pas encore assez de publications mesurées sur cette page pour comparer.';
    }
    return { ...r, explication };
  });
});

/**
 * Pourquoi une publication a performé : verdict et constats, comparés aux autres publications de la même page
 * et mesurées sur la même base (portée ou abonnés). Sans assez de références, le verdict reste « À compléter ».
 */
app.get('/api/posts/:id/analyse', async (req, reply) => {
  if (!exiger(req, reply, 'lecteur')) return;
  const { id } = req.params as { id: string };
  if (!UUID.test(id)) return introuvable(reply);

  // Mesure la plus récente de la publication analysée.
  const cible = (await db().query(
    `SELECT p.id, p.published_at, p.format, p.caption, pg.code AS page_code,
            mp.likes, mp.comments, mp.shares, mp.views, mp.reach, mp.donnees_indisponibles,
            mp.mesure_le, mp.age_heures::float8 AS age_heures, mp.denominateur_type AS base,
            mp.engagement_rate::float8 AS taux
       FROM posts p
       JOIN pages pg ON pg.id = p.page_id AND lower(pg.code) <> 'btc'
       LEFT JOIN LATERAL (
         SELECT m.* FROM mesures_publication m
          WHERE m.post_id = p.id
          ORDER BY m.mesure_le DESC
          LIMIT 1
       ) mp ON true
      WHERE p.id = $1`,
    [id])).rows[0];
  if (!cible) return introuvable(reply);

  // Comparaison « au même âge » : pour chaque autre publication de la page, sa mesure la plus proche de l’âge de la
  // publication analysée, sur la même base (portée ou abonnés). Jamais de mélange de bases.
  const mesuresAutres = (await db().query(
    `SELECT p.id AS publication_id, p.published_at, p.format,
            m.age_heures::float8 AS age_heures, m.engagement_rate::float8 AS taux
       FROM posts p
       JOIN mesures_publication m ON m.post_id = p.id
      WHERE p.page_id = (SELECT page_id FROM posts WHERE id = $1)
        AND p.id <> $1
        AND m.engagement_rate IS NOT NULL
        AND m.denominateur_type = $2`,
    [id, cible.base])).rows;

  const ageCible = cible.age_heures === null ? null : Number(cible.age_heures);
  type PublicationComparable = { publieLe: Date; format: string | null; mesures: { ageHeures: number; taux: number }[] };
  const parPublication = new Map<string, PublicationComparable>();
  for (const r of mesuresAutres) {
    const entree: PublicationComparable =
      parPublication.get(r.publication_id) ?? { publieLe: new Date(r.published_at), format: r.format, mesures: [] };
    entree.mesures.push({ ageHeures: Number(r.age_heures), taux: Number(r.taux) });
    parPublication.set(r.publication_id, entree);
  }
  const references: LignePourReference[] = [];
  if (ageCible !== null) {
    for (const entree of parPublication.values()) {
      const proche = mesureAAge(entree.mesures, ageCible);
      if (proche) references.push({ publieLe: entree.publieLe, format: entree.format, taux: proche.taux });
    }
  }

  // Image enregistrée, mesurée objectivement (cadrage, lumière, netteté). Une image illisible ne bloque jamais l’analyse.
  let image: ImageAnalysee | null = null;
  const media = (await db().query(`SELECT mime, contenu, origine FROM medias WHERE post_id = $1 LIMIT 1`, [id])).rows[0];
  if (media) {
    try {
      image = { stats: await mesurerImage(Buffer.from(media.contenu)), origine: media.origine };
    } catch (err) {
      req.log.warn({ err }, 'Image illisible pour l’analyse');
    }
  }

  const analyse = analyserPublication(
    {
      format: cible.format,
      legende: cible.caption,
      publieLe: cible.published_at,
      likes: cible.likes,
      comments: cible.comments,
      shares: cible.shares,
      taux: cible.taux,
    },
    construireReference(references),
    image,
  );

  return {
    publication: {
      id: cible.id,
      page_code: cible.page_code,
      published_at: cible.published_at,
      format: cible.format,
      mesure_le: cible.mesure_le,
      base: cible.base,
      taux: cible.taux,
      likes: cible.likes,
      comments: cible.comments,
      shares: cible.shares,
      views: cible.views,
      reach: cible.reach,
      donnees_indisponibles: cible.donnees_indisponibles,
    },
    analyse,
    comparaison: {
      age_heures: ageCible,
      tolerance_heures: ageCible === null ? null : toleranceAgeHeures(ageCible),
    },
    image: image ? { largeur: image.stats.largeur, hauteur: image.stats.hauteur, origine: image.origine } : null,
  };
});

/**
 * Historique des mesures d’une publication : chaque actualisation ajoute une ligne, rien n’est écrasé.
 * Indique aussi la prochaine mesure automatique, et si la page permet l’actualisation (reliée à Meta).
 */
app.get('/api/posts/:id/mesures', async (req, reply) => {
  if (!exiger(req, reply, 'lecteur')) return;
  const { id } = req.params as { id: string };
  if (!UUID.test(id)) return introuvable(reply);

  const pub = (await db().query(
    `SELECT p.id, p.published_at,
            (pg.statut = 'actif' AND pg.facebook_page_id IS NOT NULL AND pg.token_chiffre IS NOT NULL) AS actualisable
       FROM posts p
       JOIN pages pg ON pg.id = p.page_id AND lower(pg.code) <> 'btc'
      WHERE p.id = $1`,
    [id])).rows[0];
  if (!pub) return introuvable(reply);

  const { rows } = await db().query(
    `SELECT mesure_le, age_heures::float8 AS age_heures, origine, likes, comments, shares, views, reach,
            followers_at_capture, engagement_rate::float8 AS engagement_rate, denominateur_type, donnees_indisponibles
       FROM mesures_publication
      WHERE post_id = $1
      ORDER BY mesure_le DESC
      LIMIT 500`,
    [id]);
  const publieLe = new Date(pub.published_at);
  const derniere = rows[0]?.mesure_le ? new Date(rows[0].mesure_le) : null;
  return {
    publication: { id: pub.id, published_at: pub.published_at, actualisable: pub.actualisable === true },
    mesures: rows.reverse(),
    prochaine_mesure_le: derniere ? prochaineMesureLe(publieLe, derniere).toISOString() : null,
    intervalle_heures: derniere ? intervalleActualisationHeures(ageEnHeures(publieLe, derniere)) : null,
  };
});

/**
 * Actualisation manuelle d’une publication, pour les éditeurs et les administrateurs.
 * Une même publication ne peut être actualisée qu’une fois toutes les 15 minutes.
 */
app.post('/api/posts/:id/actualiser', async (req, reply) => {
  const session = exiger(req, reply, 'editeur');
  if (!session) return;
  const { id } = req.params as { id: string };
  if (!UUID.test(id)) return introuvable(reply);

  const pub = (await db().query(
    `SELECT p.id, p.post_id, p.published_at, pg.facebook_page_id, pg.token_chiffre, pg.statut
       FROM posts p
       JOIN pages pg ON pg.id = p.page_id AND lower(pg.code) <> 'btc'
      WHERE p.id = $1`,
    [id])).rows[0];
  if (!pub) return introuvable(reply);
  if (pub.statut !== 'actif' || !pub.facebook_page_id || !pub.token_chiffre) {
    return reply.code(409).send({ erreur: 'Cette page n’est pas encore reliée à Meta : la publication ne peut pas être actualisée.' });
  }

  const recente = await db().query(
    `SELECT 1 FROM mesures_publication WHERE post_id = $1 AND mesure_le > now() - interval '15 minutes' LIMIT 1`,
    [id],
  );
  if ((recente.rowCount ?? 0) > 0) {
    return reply.code(429).send({ erreur: 'Cette publication vient d’être actualisée. Réessaie dans quelques minutes.' });
  }

  const instant = new Date();
  let m: MetriquesPost;
  try {
    m = await lireMetriquesPost(pub.post_id, dechiffrer(pub.token_chiffre), pub.facebook_page_id);
  } catch (err) {
    const permanente = err instanceof MetaApiError && err.permanent;
    // 424 et non 502/503 : ces derniers signalent à l’interface un serveur en veille.
    return reply.code(424).send({
      erreur: permanente
        ? 'Meta refuse la lecture de cette publication : le jeton a peut-être expiré ou les droits manquent.'
        : 'Meta ne répond pas pour le moment. Réessaie dans quelques minutes.',
    });
  }

  const eng = tauxEngagement(m, m.reach, m.followersAtCapture);
  await enregistrerMesure(
    { id: pub.id, publieLe: new Date(pub.published_at) },
    {
      likes: m.likes,
      comments: m.comments,
      shares: m.shares,
      views: m.views,
      reach: m.reach,
      followersAtCapture: m.followersAtCapture,
      engagementRate: eng.engagementRate,
      denominateurType: eng.denominateurType,
      donneesIndisponibles: m.donneesIndisponibles,
    },
    'manuelle',
    instant,
  );
  await auditer(session.userId, 'actualiser_publication', id);

  return {
    mesure: {
      mesure_le: instant.toISOString(),
      age_heures: Math.round(ageEnHeures(new Date(pub.published_at), instant) * 100) / 100,
      origine: 'manuelle',
      likes: m.likes,
      comments: m.comments,
      shares: m.shares,
      views: m.views,
      reach: m.reach,
      followers_at_capture: m.followersAtCapture,
      engagement_rate: eng.engagementRate,
      denominateur_type: eng.denominateurType,
      donnees_indisponibles: m.donneesIndisponibles,
    },
  };
});

app.get('/api/alerts', async (req, reply) => {
  if (!exiger(req, reply, 'lecteur')) return;
  try {
    await synchroniserAlertes(new Date());
  } catch (err) {
    req.log.error({ err }, 'Synchronisation des alertes impossible');
  }
  const { rows } = await db().query(
    `SELECT a.id, a.type, a.message, a.statut, a.created_at, pg.code AS page_code, pg.nom AS page_nom
       FROM alerts a LEFT JOIN pages pg ON pg.id = a.page_id
      WHERE (pg.code IS NULL OR lower(pg.code) <> 'btc') AND a.statut <> 'resolue'
      ORDER BY a.created_at DESC LIMIT 200`);
  return rows.map((r) => ({ ...r, solution: solutionAlerte(r.type) }));
});

app.patch('/api/alerts/:id', async (req, reply) => {
  const s = exiger(req, reply, 'editeur');
  if (!s) return;
  const { id } = req.params as { id: string };
  const numero = Number(id);
  if (!Number.isInteger(numero) || numero < 1) return reply.code(400).send({ erreur: 'Identifiant invalide' });
  const { statut } = (req.body ?? {}) as { statut?: string };
  if (!['vue', 'resolue'].includes(String(statut))) return reply.code(400).send({ erreur: 'Statut invalide' });
  await db().query(`UPDATE alerts SET statut = $2, resolved_at = CASE WHEN $2 = 'resolue' THEN now() END WHERE id = $1`,
    [numero, statut]);
  await db().query(`INSERT INTO audit_logs (user_id, action, cible) VALUES ($1, 'alerte_mise_a_jour', $2)`,
    [s.userId, id]);
  return { ok: true };
});

app.get('/api/ideas', async (req, reply) => {
  if (!exiger(req, reply, 'lecteur')) return;
  const { rows } = await db().query(
    `SELECT i.id, i.titre, i.description, i.format, i.objectif, i.statut, i.origine, i.source_post_id,
            pg.code AS page_code, po.permalink AS source_lien, po.published_at AS source_publiee_le
       FROM ideas i
       LEFT JOIN pages pg ON pg.id = i.page_id
       LEFT JOIN posts po ON po.id = i.source_post_id
      WHERE pg.code IS NULL OR lower(pg.code) <> 'btc'
      ORDER BY i.created_at DESC`);
  return rows;
});

const STATUTS_IDEE = ['idee', 'en_preparation', 'publiee', 'abandonnee'];

app.post('/api/ideas', async (req, reply) => {
  const s = exiger(req, reply, 'editeur');
  if (!s) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  if (typeof b.titre !== 'string' || b.titre.trim().length < 2 || b.titre.length > 200) {
    return reply.code(400).send({ erreur: 'Titre invalide' });
  }
  if (typeof b.description === 'string' && b.description.length > 5000) {
    return reply.code(400).send({ erreur: 'Description trop longue (5 000 caractères maximum).' });
  }
  const statut = typeof b.statut === 'string' && STATUTS_IDEE.includes(b.statut) ? b.statut : 'idee';
  const { rows } = await db().query(
    `INSERT INTO ideas (titre, description, page_id, format, objectif, statut, auteur_id)
     VALUES ($1, $2, (SELECT id FROM pages WHERE code = $3 AND lower(code) <> 'btc'), $4, $5, $6, $7)
     RETURNING id`,
    [b.titre.trim(), typeof b.description === 'string' ? b.description : null,
     typeof b.page === 'string' ? b.page : null,
     typeof b.format === 'string' ? b.format : null,
     typeof b.objectif === 'string' ? b.objectif : null, statut, s.userId]);
  return reply.code(201).send(rows[0]);
});

// Agent d’idées : lance la génération maintenant (elle tourne aussi à chaque passe de collecte).
app.post('/api/ideas/agent', async (req, reply) => {
  const s = exiger(req, reply, 'editeur');
  if (!s) return;
  const bilan = await genererIdeesAutomatiques(new Date());
  await db().query(`INSERT INTO audit_logs (user_id, action, cible) VALUES ($1, 'agent_idees', $2)`, [s.userId, String(bilan.creees)]);
  return bilan;
});

// Veille concurrentielle : concurrents par domaine, publications saisies à la main et leur analyse.
enregistrerVeille(app, exiger);

/** Sauvegarde complète (administrateur) : toutes les données, sauf comptes et sessions. */
app.get('/api/sauvegarde', async (req, reply) => {
  if (!exiger(req, reply, 'administrateur')) return;
  const sauvegarde = await construireSauvegarde();
  reply.header('Content-Disposition', `attachment; filename="sauvegarde-pilotage-${sauvegarde.cree_le.slice(0, 10)}.json"`);
  reply.header('Cache-Control', 'no-store');
  return sauvegarde;
});

/** Restauration (administrateur) : n'ajoute que les lignes absentes, dans une seule transaction. */
app.post('/api/sauvegarde/restauration', { bodyLimit: 120 * 1024 * 1024 }, async (req, reply) => {
  const s = exiger(req, reply, 'administrateur');
  if (!s) return;
  const erreurs = verifierSauvegarde(req.body);
  if (erreurs.length > 0) return reply.code(400).send({ erreur: 'Fichier de sauvegarde invalide', details: erreurs });
  let tables;
  try {
    tables = await restaurerSauvegarde(req.body as SauvegardeDonnees);
  } catch (err) {
    if (err instanceof ErreurRestauration) return reply.code(409).send({ erreur: err.message });
    throw err;
  }
  await db().query(`INSERT INTO audit_logs (user_id, action, cible) VALUES ($1, 'sauvegarde_restauree', 'base')`, [s.userId]);
  return { ok: true, tables };
});

app.get('/api/exports/publications.csv', async (req, reply) => {
  if (!exiger(req, reply, 'lecteur')) return;
  const periode = validerPeriodeExport(req.query as Record<string, unknown>);
  if (!periode.ok) return reply.code(400).send({ erreur: periode.erreur });
  const { du, au, page } = periode.valeur;
  const { rows } = await db().query(
    `SELECT pg.nom AS "Page", pg.code AS "Code page",
            to_char(p.published_at AT TIME ZONE $4, 'YYYY-MM-DD') AS "Date",
            to_char(p.published_at AT TIME ZONE $4, 'HH24:MI') AS "Heure",
            p.published_at,
            p.permalink AS "Lien", COALESCE(p.format, 'À compléter') AS "Format", COALESCE(p.caption, 'À compléter') AS "Texte",
            m.likes AS "J’aime", m.comments AS "Commentaires", m.shares AS "Partages",
            m.views AS "Vues", m.reach AS "Portée",
            replace(to_char(round(m.engagement_rate * 100, 2), 'FM990.00'), '.', ',') AS "Taux d’engagement (%)",
            CASE m.denominateur_type WHEN 'portee' THEN 'portée' WHEN 'abonnes' THEN 'abonnés' END AS "Base du taux",
            m.followers_at_capture AS "Abonnés à la capture",
            p.capture_status AS statut_brut, p.capture_due_at AS echeance_brute, m.donnees_indisponibles AS cles_indisponibles,
            p.capture_status AS "Statut de capture"
       FROM posts p
       JOIN pages pg ON pg.id = p.page_id AND lower(pg.code) <> 'btc'
       LEFT JOIN metric_snapshots m ON m.post_id = p.id AND m.type_capture IN ('J+36h', 'import')
      WHERE ($1::date IS NULL OR p.published_at >= ($1::date)::timestamp AT TIME ZONE $4)
        AND ($2::date IS NULL OR p.published_at < (($2::date) + 1)::timestamp AT TIME ZONE $4)
        AND ($3::text IS NULL OR pg.code = $3)
      ORDER BY p.published_at ASC`,
    [du, au, page, FUSEAU],
  );
  const nomFichier = `publications_${du ?? 'tout'}_${au ?? 'tout'}${page ? `_${page}` : ''}.csv`;
  reply.header('Content-Type', 'text/csv; charset=utf-8');
  reply.header('Content-Disposition', `attachment; filename="${nomFichier}"`);
  const maintenant = new Date();
  return versCsv(
    COLONNES_PUBLICATIONS,
    rows.map((r) => {
      const etat = { statut: r.statut_brut, echeance: r.echeance_brute ? new Date(r.echeance_brute) : null, maintenant };
      const manquant = libelleManquant(etat);
      return {
        ...r,
        'Publiée (UTC)': new Date(r.published_at).toISOString(),
        'J’aime': r['J’aime'] ?? manquant,
        'Commentaires': r['Commentaires'] ?? manquant,
        'Partages': r['Partages'] ?? manquant,
        'Vues': r['Vues'] ?? manquant,
        'Portée': r['Portée'] ?? manquant,
        'Taux d’engagement (%)': r['Taux d’engagement (%)'] ?? manquant,
        'Base du taux': r['Base du taux'] ?? manquant,
        'Abonnés à la capture': r['Abonnés à la capture'] ?? manquant,
        'Statut de capture': STATUT_CAPTURE_FR[r.statut_brut] ?? r.statut_brut,
        'Métriques indisponibles': texteIndisponibles(
          manquantesReelles(r.cles_indisponibles ?? [], {
            likes: r['J’aime'], comments: r['Commentaires'], shares: r['Partages'], views: r['Vues'],
            reach: r['Portée'], engagement_rate: r['Taux d’engagement (%)'],
          }),
          etat,
        ),
      };
    }),
  );
});

// Tous les relevés (capture à 36 h, import, actualisations) : la feuille « Évolution » du classeur n'en garde
// que les plus récents ; ce fichier les contient tous. Une valeur absente reste « Donnée indisponible ».
app.get('/api/exports/releves.csv', async (req, reply) => {
  if (!exiger(req, reply, 'lecteur')) return;
  const periode = validerPeriodeExport(req.query as Record<string, unknown>);
  if (!periode.ok) return reply.code(400).send({ erreur: periode.erreur });
  const { du, au, page } = periode.valeur;
  const { rows } = await db().query(
    `SELECT pg.nom AS "Page", p.permalink AS "Lien",
            to_char(p.published_at AT TIME ZONE $4, 'YYYY-MM-DD HH24:MI') AS "Publiée le",
            to_char(mp.mesure_le AT TIME ZONE $4, 'YYYY-MM-DD HH24:MI') AS "Relevé le",
            replace(to_char(round(mp.age_heures::numeric / 24, 1), 'FM9990.0'), '.', ',') AS "Âge (jours)",
            CASE mp.origine WHEN 'capture_36h' THEN 'Capture à 36 h' WHEN 'import' THEN 'Import historique'
              WHEN 'actualisation' THEN 'Actualisation automatique' WHEN 'manuelle' THEN 'Actualisation manuelle' ELSE mp.origine END AS "Origine du relevé",
            mp.likes AS "J’aime", mp.comments AS "Commentaires", mp.shares AS "Partages", mp.views AS "Vues", mp.reach AS "Portée",
            mp.followers_at_capture AS "Abonnés au relevé",
            replace(to_char(round(mp.engagement_rate * 100, 2), 'FM990.00'), '.', ',') AS "Taux d’engagement (%)"
       FROM mesures_publication mp
       JOIN posts p ON p.id = mp.post_id
       JOIN pages pg ON pg.id = p.page_id AND lower(pg.code) <> 'btc'
      WHERE ($1::date IS NULL OR p.published_at >= ($1::date)::timestamp AT TIME ZONE $4)
        AND ($2::date IS NULL OR p.published_at < (($2::date) + 1)::timestamp AT TIME ZONE $4)
        AND ($3::text IS NULL OR pg.code = $3)
      ORDER BY p.published_at ASC, mp.mesure_le ASC`,
    [du, au, page, FUSEAU],
  );
  const nomFichier = `releves_${du ?? 'tout'}_${au ?? 'tout'}${page ? `_${page}` : ''}.csv`;
  reply.header('Content-Type', 'text/csv; charset=utf-8');
  reply.header('Content-Disposition', `attachment; filename="${nomFichier}"`);
  const manquant = 'Donnée indisponible';
  return versCsv(COLONNES_RELEVES, rows.map((r) => {
    const l: Record<string, unknown> = { ...r };
    for (const c of ['J’aime', 'Commentaires', 'Partages', 'Vues', 'Portée', 'Abonnés au relevé', 'Taux d’engagement (%)', 'Âge (jours)']) l[c] = r[c] ?? manquant;
    return l;
  }));
});

/** Publications au plus dans un classeur : au-delà, le calcul dépasserait la mémoire prévue (mesure du 2 janvier 2027 :
 *  4 654 publications tiennent dans 128 Mo). */
const MAX_PUBLICATIONS_EXCEL = 5_000;

/** Classeurs gardés quelques minutes : un seul calcul à la fois (mémoire limitée), demandes identiques partagées. */
const cacheExcel = creerCacheExport<Buffer>(5 * 60_000);

/**
 * Classeur Excel complet : tableau de bord, publications, classement, semaines, mois, jours et heures,
 * abonnés, alertes et notes. Mêmes chiffres que l'écran : tout vient de export-donnees.ts.
 * Par défaut : les 60 derniers jours (au plus tôt le 1er novembre 2026), heure de Madagascar.
 */
app.get('/api/exports/pilotage.xlsx', async (req, reply) => {
  if (!exiger(req, reply, 'lecteur')) return;
  const demande = validerPeriodeExport(req.query as Record<string, unknown>);
  if (!demande.ok) return reply.code(400).send({ erreur: demande.erreur });
  // Sans date de début : les 60 derniers jours (au plus tôt le 1er novembre 2026). Le fichier garde ainsi une taille
  // stable alors que les 7 pages publient environ 70 fois par jour ; une autre période se choisit dans Publications.
  const aujourdHuiMg = aujourdhuiMadagascar();
  const il60Jours = new Date(Date.parse(`${aujourdHuiMg}T00:00:00Z`) - 59 * 86_400_000).toISOString().slice(0, 10);
  const periode = {
    du: demande.valeur.du ?? (il60Jours > DATE_DEBUT_EXPORT ? il60Jours : DATE_DEBUT_EXPORT),
    au: demande.valeur.au ?? aujourdHuiMg,
    page: demande.valeur.page,
  };
  const nombre = Number((await db().query(
    `SELECT count(*)::int AS n FROM posts p JOIN pages pg ON pg.id = p.page_id AND lower(pg.code) <> 'btc'
      WHERE p.published_at >= ($1::date)::timestamp AT TIME ZONE $4 AND p.published_at < (($2::date) + 1)::timestamp AT TIME ZONE $4
        AND ($3::text IS NULL OR pg.code = $3)`,
    [periode.du, periode.au, periode.page ?? null, FUSEAU],
  )).rows[0]?.n ?? 0);
  if (nombre > MAX_PUBLICATIONS_EXCEL) {
    return reply.code(413).send({
      erreur: `${nombre.toLocaleString('fr-FR')} publications sur cette période : c’est trop pour un seul classeur sur le serveur gratuit (${MAX_PUBLICATIONS_EXCEL.toLocaleString('fr-FR')} au plus). Choisissez une page ou une période plus courte, ou téléchargez le CSV des publications.`,
    });
  }
  const cle = `${periode.du}|${periode.au}|${periode.page ?? ''}`;
  let classeur: Buffer;
  try {
    // Calculé dans un fil à part, avec sa propre limite de mémoire : un export trop gros ne fait plus redémarrer le serveur.
    classeur = await cacheExcel.obtenir(cle, () => construireClasseurDansUnFil({ du: periode.du, au: periode.au, page: periode.page ?? null }));
  } catch (e) {
    req.log.warn({ err: e instanceof Error ? e.message : String(e) }, 'export Excel impossible');
    return reply.code(503).send({
      erreur: e instanceof ExportTropLourd
        ? 'Le classeur est trop lourd pour le serveur gratuit. Exportez une seule page ou une période plus courte.'
        : 'Le classeur n’a pas pu être préparé. Réessayez dans une minute.',
    });
  }
  const nomFichier = `pilotage-reseaux_${periode.page ?? 'toutes-les-pages'}_${periode.du}_au_${periode.au}.xlsx`;
  reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  reply.header('Content-Disposition', `attachment; filename="${nomFichier}"`);
  reply.header('Cache-Control', 'private, no-store');
  return reply.send(classeur);
});

/**
 * Passe de collecte, déclenchée par le planificateur (GitHub Actions) avec CRON_SECRET.
 * Jamais accessible par une session utilisateur.
 */
let passeEnCours = false;
const FUSEAU_RATTRAPAGE = '+03:00';

/** Date de début du rattrapage (AAAA-MM-JJ, fuseau d'Antananarivo). Par défaut : 1er novembre 2026. */
function dateDeRattrapage(valeur: unknown): Date | null {
  const texte = typeof valeur === 'string' && valeur.trim() !== '' ? valeur.trim() : '2026-11-01';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texte)) return null;
  const date = new Date(`${texte}T00:00:00${FUSEAU_RATTRAPAGE}`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Appels planifiés : jeton OIDC GitHub (sans secret), CRON_SECRET seulement en secours. */
async function autoriserAppelPlanifie(req: any): Promise<boolean> {
  const entete = req.headers.authorization ?? '';
  const jeton = entete.startsWith('Bearer ') ? entete.slice('Bearer '.length) : '';
  if (jeton === '') return false;
  if (jeton.split('.').length === 3 && (await verifierJetonGitHub(jeton))) return true;
  const secret = process.env.CRON_SECRET ?? '';
  if (secret.length < 32) return false;
  const empreinte = (valeur: string) => createHash('sha256').update(valeur).digest();
  return timingSafeEqual(empreinte(jeton), empreinte(secret));
}

let rattrapageEnCours = false;

/**
 * La passe tourne en arrière-plan : le planificateur reçoit 202 tout de suite, sans attendre la fin
 * (une passe peut durer plusieurs minutes, et les planificateurs coupent les appels trop longs).
 * Une seule passe à la fois : 409 si une passe est déjà en cours.
 */
app.post('/api/internal/passe', async (req, reply) => {
  if (!(await autoriserAppelPlanifie(req))) return reply.code(401).send({ erreur: 'Non autorisé' });
  if (passeEnCours) return reply.code(409).send({ erreur: 'Une passe est déjà en cours' });
  const debut = lancerPasse();
  return reply.code(202).send({ accepte: true, debut: debut.toISOString() });
});

/** Lance la passe en arrière-plan. Une seule passe à la fois : le drapeau passeEnCours protège l'entrée. */
function lancerPasse(): Date {
  passeEnCours = true;
  const debut = new Date();
  void passeDeCollecte()
    .catch((err: unknown) => app.log.error({ err }, 'Passe de collecte interrompue'))
    .finally(() => {
      passeEnCours = false;
      cacheExcel.vider(); // les données ont changé : le prochain export est recalculé
      app.log.info({ duree_s: Math.round((Date.now() - debut.getTime()) / 1000) }, 'Passe de collecte terminée');
    });
  return debut;
}

/** Instant (ms) du dernier déclenchement de passe depuis une visite. Anti-rafale, en mémoire. */
let derniereTentativeVisite = 0;

/**
 * Ouvrir le tableau de bord réveille le service gratuit : si la dernière passe réussie date de plus d'une heure,
 * une passe démarre tout de suite. Filet de sécurité, le planificateur reste la source principale.
 */
async function rattraperALaVisite(): Promise<void> {
  try {
    const maintenant = Date.now();
    const derniereReussie = await lirePasseReussie(db());
    const doit = doitLancerRattrapage({
      derniereReussie, derniereTentative: derniereTentativeVisite, maintenant, enCours: passeEnCours,
    });
    if (!doit) return;
    derniereTentativeVisite = maintenant;
    lancerPasse();
    app.log.info('Collecte rattrapée à la visite : passe lancée');
  } catch (err) {
    app.log.warn({ err }, 'Rattrapage à la visite non lancé');
  }
}

/** Rattrapage de l'historique : publications depuis une date, sans doublon. Lancé depuis GitHub Actions (mode rattrapage). */
app.post('/api/internal/rattrapage', async (req, reply) => {
  if (!(await autoriserAppelPlanifie(req))) return reply.code(401).send({ erreur: 'Non autorisé' });
  const depuis = dateDeRattrapage((req.body as { depuis?: unknown } | undefined)?.depuis);
  if (!depuis) return reply.code(400).send({ erreur: 'Date invalide (AAAA-MM-JJ).' });
  if (rattrapageEnCours) return reply.code(409).send({ erreur: 'Un rattrapage est déjà en cours' });
  rattrapageEnCours = true;
  try {
    return await rattraperTout(depuis);
  } finally {
    rattrapageEnCours = false;
  }
});

enregistrerExpert(app, exiger);
enregistrerAtelier(app, exiger);
enregistrerObjectifs(app, exiger);
enregistrerDebrief(app, exiger);
enregistrerComptes(app, exiger);
enregistrerReinitialisation(app);
enregistrerSecurite(app, exiger);

// Le site React (web/dist) est servi par la même application.
const DOSSIER_SITE = fileURLToPath(new URL('../../web/dist/', import.meta.url));
const siteDisponible = existsSync(`${DOSSIER_SITE}index.html`);
if (siteDisponible) {
  await app.register(fastifyStatic, { root: DOSSIER_SITE, prefix: '/', wildcard: false });
}

// Une adresse inconnue du site renvoie index.html (routage côté client).
// Une route /api inconnue ou un fichier manquant renvoie une erreur 404 en JSON.
app.setNotFoundHandler(async (req, reply) => {
  const chemin = req.url.split('?')[0] ?? '/';
  const adresseDuSite = !chemin.startsWith('/api/') && !/\.[a-z0-9]+$/i.test(chemin) && !/(^|\/)\./.test(chemin);
  if (siteDisponible && req.method === 'GET' && adresseDuSite) return reply.sendFile('index.html');
  return reply.code(404).send({ erreur: 'Introuvable' });
});
