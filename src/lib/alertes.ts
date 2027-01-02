// Alertes automatiques : collecte arrêtée, base à migrer, page silencieuse, objectif en retard,
// publication qui a fortement marché. Les règles sont des fonctions pures (testées) ; seule la
// synchronisation écrit dans la table alerts. Elle tourne à la fin de chaque passe de collecte et
// à chaque ouverture des alertes : une seule synchronisation à la fois, sans doublon.
import { db, type Requete } from './db';
import { etatCollecte, joursAvantExpiration, lirePasseReussie } from './sante';
import { calculerObjectif, dateFr, decimalFr, nombreFr, phraseRythme, type Objectif, type PointAbonnes } from './analyse';

/** Une page qui n’a rien publié depuis plus de ce nombre de jours déclenche une alerte. */
export const JOURS_SILENCE = 7;
/** Fenêtre de comparaison des publications. */
export const FENETRE_JOURS = 30;
/** Une publication est forte si son taux atteint ce multiple de la moyenne des autres (3 fois, et non 2 : moins de bruit). */
export const SEUIL_FORTE = 3;
/** Nombre minimal d’autres publications pour une moyenne fiable. */
export const MIN_AUTRES = 10;
/** Une publication forte n’alerte que pendant ce nombre de jours : au-delà, l’alerte se ferme seule. */
export const JOURS_ALERTE_FORTE = 7;
/** Nombre minimal de jours de relevés d’abonnés avant d’alerter sur un objectif en retard. */
export const HISTORIQUE_MIN_JOURS = 14;
/** Alerte de base de données à partir de ce nombre de jours restants. */
export const JOURS_AVANT_ALERTE_BASE = 30;

const JOUR_MS = 86_400_000;
const FUSEAU = 'Indian/Antananarivo';
/** Verrou consultatif PostgreSQL : une seule synchronisation d’alertes à la fois. */
const VERROU_ALERTES = 730_001;

// ---------- Règles pures (sans base de données) ----------

/** Vrai si la dernière publication date de plus de JOURS_SILENCE jours. Null si la page n’a aucune publication : rien à surveiller. */
export function pageSilencieuse(derniere: Date | null, maintenant: Date): boolean | null {
  if (!derniere || Number.isNaN(derniere.getTime())) return null;
  return maintenant.getTime() - derniere.getTime() > JOURS_SILENCE * JOUR_MS;
}

/** Vrai si le taux atteint SEUIL_FORTE fois la moyenne des autres publications. Exige MIN_AUTRES autres publications et une moyenne positive. */
export function publicationForte(taux: number | null, autres: number[]): boolean {
  if (taux === null || autres.length < MIN_AUTRES) return false;
  const moyenne = moyenneDe(autres);
  return moyenne > 0 && taux >= SEUIL_FORTE * moyenne;
}

/** Objectif en retard : le verdict « En retard sur le rythme » de Cap 2027 (moins de la moitié du rythme requis, ou échéance
 *  passée), seulement si l’historique couvre HISTORIQUE_MIN_JOURS jours. « À accélérer » reste affiché sur les écrans, sans alerte. */
export function objectifEnRetardActif(objectif: Objectif, joursDeReleves: number): boolean {
  return objectif.verdict === 'en_retard' && joursDeReleves >= HISTORIQUE_MIN_JOURS;
}

/** Accroche courte d’une publication ; « À compléter » si la légende manque. */
export function extraitAccroche(texte: string | null): string {
  const propre = (texte ?? '').replace(/\s+/g, ' ').trim();
  if (propre === '') return 'À compléter';
  const lettres = Array.from(propre);
  return lettres.length > 80 ? `${lettres.slice(0, 79).join('').trimEnd()}…` : propre;
}

function moyenneDe(valeurs: number[]): number {
  return valeurs.reduce((somme, v) => somme + v, 0) / valeurs.length;
}

// ---------- Messages ----------

/** Heures entières écoulées depuis une date passée (jamais négatif). */
export function heuresDepuis(date: Date, maintenant: Date): number {
  return Math.max(0, Math.floor((maintenant.getTime() - date.getTime()) / 3_600_000));
}

/** Date et heure en français, fuseau de Madagascar (ex. 23/12/2026 14:32). */
export function dateHeureFr(date: Date): string {
  return date.toLocaleString('fr-FR', { timeZone: FUSEAU, dateStyle: 'short', timeStyle: 'short' });
}

function messageBase(jours: number | null, expiration: string | undefined): string {
  if (jours === null || !expiration) return '';
  if (jours < 0) {
    return `La base de données gratuite a expiré le ${expiration}. Exportez une sauvegarde (Réglages), puis restaurez-la sur une nouvelle base.`;
  }
  return `La base de données gratuite expire dans ${jours} jour(s), le ${expiration}. Exportez une sauvegarde (Réglages), puis migrez-la.`;
}

/** Part de la limite de la base à partir de laquelle l'alerte s'ouvre (limite : BASE_LIMITE_MO, 1 024 Mo par défaut). */
export const SEUIL_BASE_PLEINE = 0.8;

/** Remplissage de la base : au-delà de la limite, les nouvelles mesures ne pourraient plus être enregistrées. */
export function etatStockage(octets: number | null, limiteMo: number): { active: boolean; message: string } {
  if (octets === null || !Number.isFinite(octets) || !(limiteMo > 0)) return { active: false, message: '' };
  const utilisesMo = octets / (1024 * 1024);
  const part = utilisesMo / limiteMo;
  return {
    active: part >= SEUIL_BASE_PLEINE,
    message: `La base utilise ${Math.round(utilisesMo)} Mo sur ${limiteMo} Mo (${Math.round(part * 100)} %). `
      + 'Au-delà de la limite, les nouvelles mesures ne pourront plus être enregistrées.',
  };
}

export function limiteBaseMo(env: NodeJS.ProcessEnv = process.env): number {
  const valeur = Number(env.BASE_LIMITE_MO);
  return Number.isFinite(valeur) && valeur > 0 ? valeur : 1024;
}

export function messageSilence(nom: string, derniere: Date): string {
  return `${nom} : aucune publication depuis le ${dateHeureFr(derniere)}, soit plus de ${JOURS_SILENCE} jours. Vérifiez la page sur Facebook et la collecte.`;
}

export function messageObjectif(nom: string, objectif: Objectif): string {
  const manque = objectif.restant !== null ? `${nombreFr(objectif.restant)} abonnés` : 'À compléter';
  const echeance = objectif.dateCible ? dateFr(objectif.dateCible) : 'À compléter';
  if (objectif.joursRestants !== null && objectif.joursRestants <= 0) {
    return `${nom} : la date cible (${echeance}) est dépassée. Il manque ${manque}.`;
  }
  const cible = objectif.cible !== null ? nombreFr(objectif.cible) : 'À compléter';
  const hebdo = objectif.objectifSemaine;
  const semaine = hebdo !== null ? ` Objectif de la semaine : +${nombreFr(hebdo)} abonnés.` : '';
  return `${nom} : au rythme des 30 derniers jours, l’objectif de ${cible} abonnés ne sera pas atteint le ${echeance}. Il manque ${manque}. ${phraseRythme(objectif)}${semaine}`;
}

export function messagePublicationForte(accroche: string, taux: number, moyenne: number, nbAutres: number, publiee: Date): string {
  return `« ${accroche} » (${dateHeureFr(publiee)}) : ${decimalFr(taux * 100)} % d’engagement, contre ${decimalFr(moyenne * 100)} % en moyenne sur les ${nombreFr(nbAutres)} autres publications des ${FENETRE_JOURS} derniers jours. À analyser pour reproduire ce qui a marché.`;
}

/** Ce qu’il faut faire pour chaque type d’alerte, en français. Une alerte qui se ferme seule le dit. */
export function solutionAlerte(type: string): string {
  switch (type) {
    case 'collecte_arretee':
      return 'Vérifiez le planificateur de collecte (GitHub Actions et cron-job.org) et le jeton Meta des pages (Réglages). La collecte reprend seule dès qu’une passe réussit, et l’alerte se ferme alors toute seule.';
    case 'base_expiration':
      return 'Exportez une sauvegarde complète (Réglages → Sauvegarde), puis migrez vers la nouvelle base avant la date indiquée. L’alerte se fermera une fois la nouvelle base active.';
    case 'base_pleine':
      return 'Les photos sont déjà compressées automatiquement. Exportez une sauvegarde (Réglages → Sauvegarde), puis passez à une offre plus grande (Neon Launch ou Render payant). Aucune donnée n’est perdue : seules les nouvelles écritures échoueraient à la limite.';
    case 'page_silencieuse':
      return 'Vérifiez sur Facebook que la page publie encore. Si elle publie et que rien n’apparaît ici, contrôlez son jeton Meta (Réglages). L’alerte se ferme à la prochaine publication détectée.';
    case 'objectif_en_retard':
      return 'Repérez les jours et les formats qui font monter la courbe (Expert → Abonnés et percées), reproduisez-les, ou ajustez la date cible dans Réglages si l’objectif a changé.';
    case 'publication_forte':
      return `Ouvrez la publication et lisez « Pourquoi ça a percé ». L’agent d’idées en tire une idée à la prochaine collecte, si elle n’en a pas déjà une. Cette alerte se ferme seule après ${JOURS_ALERTE_FORTE} jours.`;
    case 'capture_tardive':
      return 'Aucune action : la mesure de la publication a été prise. L’alerte se ferme automatiquement.';
    case 'donnee_indisponible':
      return 'Aucune action : Meta ne fournit pas cette donnée pour cette publication. Elle reste affichée « Donnée indisponible ».';
    default:
      return 'Ouvrez le détail de la page concernée et vérifiez la situation.';
  }
}

// ---------- Synchronisation (base de données) ----------

type AlerteEtat = { type: string; pageId: string | null; active: boolean; message: string };

/** Alerte d’état : ouverte tant que la situation dure, fermée seule quand elle disparaît. « Vue » la garde ouverte, sans doublon. */
async function mettreAJourAlerte(q: Requete, alerte: AlerteEtat): Promise<void> {
  const { rows } = await q.query<{ id: string }>(
    `SELECT id FROM alerts
      WHERE type = $1 AND statut <> 'resolue' AND post_id IS NULL AND page_id IS NOT DISTINCT FROM $2::uuid
      ORDER BY id LIMIT 1`,
    [alerte.type, alerte.pageId],
  );
  const ouverte = rows[0];
  if (alerte.active) {
    if (ouverte) {
      await q.query(`UPDATE alerts SET message = $2 WHERE id = $1`, [ouverte.id, alerte.message]);
    } else {
      await q.query(`INSERT INTO alerts (type, page_id, message) VALUES ($1, $2::uuid, $3)`, [alerte.type, alerte.pageId, alerte.message]);
    }
  } else if (ouverte) {
    await q.query(
      `UPDATE alerts SET statut = 'resolue', resolved_at = now()
        WHERE type = $1 AND statut <> 'resolue' AND post_id IS NULL AND page_id IS NOT DISTINCT FROM $2::uuid`,
      [alerte.type, alerte.pageId],
    );
  }
}

/**
 * Meta ne fournit pas toujours la portée ni les vues d’une publication : c’est une limite de Meta, pas une panne.
 * L’application l’affiche déjà sur la publication (« Donnée indisponible »). Ces alertes ne sont donc plus créées,
 * et les anciennes sont fermées automatiquement à la prochaine synchronisation.
 */
export async function fermerAlertesDonneesIndisponibles(q: Requete): Promise<void> {
  await q.query(
    `UPDATE alerts SET statut = 'resolue', resolved_at = now()
      WHERE type = 'donnee_indisponible' AND statut <> 'resolue'`,
  );
}

/** Santé de la collecte et de la base : deux alertes globales. */
export async function synchroniserAlertesSante(
  q: Requete,
  maintenant: Date,
  expirationBase: string | undefined = process.env.BASE_EXPIRE_LE,
): Promise<void> {
  const collecte = etatCollecte(await lirePasseReussie(q), maintenant);
  await mettreAJourAlerte(q, {
    type: 'collecte_arretee',
    pageId: null,
    active: collecte.enRetard,
    message: collecte.depuis
      ? `Aucune collecte réussie depuis le ${dateHeureFr(collecte.depuis)}, soit il y a ${heuresDepuis(collecte.depuis, maintenant)} h. Vérifiez le planificateur de collecte et le jeton Meta.`
      : 'Aucune collecte réussie n’est encore enregistrée. Vérifiez le planificateur de collecte et le jeton Meta.',
  });

  // Une fois la nouvelle base active (NOUVELLE_BASE_URL), l'expiration de l'ancienne ne concerne plus l'application.
  const expiration = process.env.NOUVELLE_BASE_URL?.trim() ? undefined : expirationBase;
  const jours = expiration ? joursAvantExpiration(expiration, maintenant) : null;
  await mettreAJourAlerte(q, {
    type: 'base_expiration',
    pageId: null,
    active: jours !== null && jours <= JOURS_AVANT_ALERTE_BASE,
    message: messageBase(jours, expiration),
  });

  const { rows: taille } = await q.query<{ octets: string }>(`SELECT pg_database_size(current_database())::text AS octets`);
  const stockage = etatStockage(taille[0] ? Number(taille[0].octets) : null, limiteBaseMo());
  await mettreAJourAlerte(q, { type: 'base_pleine', pageId: null, active: stockage.active, message: stockage.message });
}

type PageSurveillee = { id: string; nom: string; followers_cibles: number; date_cible: string | null };

/** Pages silencieuses et objectifs en retard, pour chaque page hors BTC. */
export async function synchroniserAlertesPages(q: Requete, maintenant: Date): Promise<void> {
  const { rows: pages } = await q.query<PageSurveillee>(
    `SELECT pg.id, pg.nom, pg.followers_cibles, to_char(pg.date_cible, 'YYYY-MM-DD') AS date_cible
       FROM pages pg
      WHERE lower(pg.code) <> 'btc' AND lower(pg.nom) NOT LIKE 'btc%'
      ORDER BY pg.nom`,
  );
  const { rows: dernieres } = await q.query<{ page_id: string; derniere: Date }>(
    `SELECT page_id, max(published_at) AS derniere FROM posts GROUP BY page_id`,
  );
  const derniereParPage = new Map(dernieres.map((r) => [r.page_id, new Date(r.derniere)] as const));
  const aujourdHui = jourLocal(maintenant);

  for (const page of pages) {
    const derniere = derniereParPage.get(page.id) ?? null;
    await mettreAJourAlerte(q, {
      type: 'page_silencieuse',
      pageId: page.id,
      active: pageSilencieuse(derniere, maintenant) === true,
      message: derniere ? messageSilence(page.nom, derniere) : '',
    });

    // Même série que le panneau Expert : un relevé par jour, le dernier de la journée (heure de Madagascar).
    const { rows: releves } = await q.query<{ jour: string; followers: number }>(
      `SELECT to_char(captured_at AT TIME ZONE $2, 'YYYY-MM-DD') AS jour, followers
         FROM page_follower_snapshots WHERE page_id = $1 AND followers IS NOT NULL ORDER BY captured_at`,
      [page.id, FUSEAU],
    );
    const parJour = new Map<string, number>();
    for (const r of releves) parJour.set(r.jour, r.followers);
    const serie: PointAbonnes[] = [...parJour.entries()].map(([jour, abonnes]) => ({ jour, abonnes }));
    const objectif = calculerObjectif({ serie, cible: page.followers_cibles, dateCible: page.date_cible, aujourdHui });
    await mettreAJourAlerte(q, {
      type: 'objectif_en_retard',
      pageId: page.id,
      active: objectifEnRetardActif(objectif, serie.length),
      message: messageObjectif(page.nom, objectif),
    });
  }

  await synchroniserPublicationsFortes(q, maintenant);
}

type NotePublication = { id: string; page_id: string; published_at: Date; caption: string | null; taux: number };

/** Une alerte par publication : son taux final est comparé aux autres publications de la même page sur 30 jours. */
async function synchroniserPublicationsFortes(q: Requete, maintenant: Date): Promise<void> {
  const { rows } = await q.query<NotePublication>(
    `SELECT DISTINCT ON (p.id) p.id, p.page_id, p.published_at, p.caption, s.engagement_rate::float8 AS taux
       FROM posts p
       JOIN metric_snapshots s ON s.post_id = p.id AND s.is_final AND s.type_capture IN ('J+36h', 'import')
      WHERE p.published_at >= $1 AND s.engagement_rate IS NOT NULL
      ORDER BY p.id, s.captured_at DESC`,
    [new Date(maintenant.getTime() - FENETRE_JOURS * JOUR_MS)],
  );

  const parPage = new Map<string, NotePublication[]>();
  for (const r of rows) {
    const groupe = parPage.get(r.page_id) ?? [];
    groupe.push(r);
    parPage.set(r.page_id, groupe);
  }

  const fortes: string[] = [];
  for (const publications of parPage.values()) {
    for (const p of publications) {
      const autres = publications.filter((x) => x.id !== p.id).map((x) => x.taux);
      const recente = maintenant.getTime() - new Date(p.published_at).getTime() <= JOURS_ALERTE_FORTE * JOUR_MS;
      if (!recente || !publicationForte(p.taux, autres)) continue;
      fortes.push(p.id);
      // Une seule alerte par publication : une alerte déjà traitée ou résolue n’est jamais recréée.
      await q.query(
        `INSERT INTO alerts (type, page_id, post_id, message)
         SELECT 'publication_forte', $1::uuid, $2::uuid, $3::text
          WHERE NOT EXISTS (SELECT 1 FROM alerts WHERE type = 'publication_forte' AND post_id = $2::uuid)`,
        [
          p.page_id,
          p.id,
          messagePublicationForte(extraitAccroche(p.caption), p.taux, moyenneDe(autres), autres.length, new Date(p.published_at)),
        ],
      );
    }
  }
  // Une alerte ouverte dont la publication ne répond plus à la règle (trop ancienne, ou taux revu) se ferme seule.
  await q.query(
    `UPDATE alerts SET statut = 'resolue', resolved_at = now()
      WHERE type = 'publication_forte' AND statut <> 'resolue' AND post_id <> ALL($1::uuid[])`,
    [fortes],
  );
}

/** Une publication détectée tard est capturée puis mesurée : son alerte se ferme dès que la mesure finale existe. */
export async function fermerAlertesCaptureTardive(q: Requete): Promise<void> {
  await q.query(
    `UPDATE alerts a SET statut = 'resolue', resolved_at = now()
      WHERE a.type = 'capture_tardive' AND a.statut <> 'resolue'
        AND EXISTS (SELECT 1 FROM metric_snapshots s WHERE s.post_id = a.post_id AND s.is_final)`,
  );
}

/** Date du jour au format AAAA-MM-JJ, à Madagascar. */
function jourLocal(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FUSEAU, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/**
 * Synchronise toutes les alertes dans une seule transaction protégée par un verrou :
 * deux synchronisations simultanées (passe de collecte et consultation) ne créent jamais de doublon.
 */
export async function synchroniserAlertes(maintenant: Date = new Date()): Promise<void> {
  const client = await db().connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [VERROU_ALERTES]);
    await fermerAlertesDonneesIndisponibles(client);
    await fermerAlertesCaptureTardive(client);
    await synchroniserAlertesSante(client, maintenant);
    await synchroniserAlertesPages(client, maintenant);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
