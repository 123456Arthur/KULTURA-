// Analyse experte d'une page : objectif, rythme, percées, formats, créneaux, publications les plus fortes.
// Fonctions pures (sans base de données) : testées unitairement. Aucune valeur manquante n'est remplacée par 0.

export type PointAbonnes = { jour: string; abonnes: number };

export type Publication = {
  id: string;
  publieeAt: string;
  jour: string; // AAAA-MM-JJ, heure locale
  heure: number; // 0-23, heure locale
  jourSemaine: number; // 0 = dimanche
  format: string | null;
  texte: string;
  lien: string | null;
  reactions: number | null;
  commentaires: number | null;
  partages: number | null;
  impressions: number | null;
  vues: number | null;
  aPhoto: boolean;
  imageUrl?: string | null;
};

export type Insight = {
  niveau: 'succes' | 'attention' | 'alerte' | 'percee' | 'info';
  titre: string;
  detail: string;
  action?: string;
};

export const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MS_JOUR = 86_400_000;
/** Un gain d'abonnés d'au moins ce nombre en un jour est une percée, même si la page est petite. */
export const SEUIL_PERCEE_MIN = 50;

export function joursEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / MS_JOUR);
}
export function ajouterJours(jour: string, n: number): string {
  return new Date(Date.parse(`${jour}T00:00:00Z`) + n * MS_JOUR).toISOString().slice(0, 10);
}
function mediane(v: number[]): number | null {
  if (v.length === 0) return null;
  const s = [...v].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] ?? null) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}
function moyenne(v: number[]): number | null {
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/** Engagement = réactions + commentaires. Les partages sont affichés à part (ils manquent parfois). */
export function scoreEngagement(p: Pick<Publication, 'reactions' | 'commentaires'>): number | null {
  if (p.reactions === null || p.commentaires === null) return null;
  return p.reactions + p.commentaires;
}

/** Date en français (23/11/2026) : la donnée reste en AAAA-MM-JJ, seul l'affichage change. */
export function dateFr(jour: string): string {
  const [a, m, d] = jour.split('-');
  return `${d}/${m}/${a}`;
}
/** Nombre en français : 4 397, décimales avec virgule. */
export function nombreFr(n: number): string {
  return new Intl.NumberFormat('fr-FR').format(n);
}
export function decimalFr(n: number, decimales = 1): string {
  return n.toFixed(decimales).replace('.', ',');
}

export const MOTS_APPEL = /(comment|partag|dites|écrivez|ecrivez|cliquez|inscrivez|tagg|donnez|votre avis|participez)/i;

/**
 * Gains d'abonnés par jour calendaire, à partir des relevés (le premier jour n'a pas de gain).
 * Quand un relevé manque et que l'écart couvre plusieurs jours, le gain est réparti également sur ces jours :
 * une lacune ne peut pas former une « percée » d'un seul jour.
 */
export function gainsQuotidiens(serie: PointAbonnes[]): { jour: string; gain: number }[] {
  const sortie: { jour: string; gain: number }[] = [];
  for (let i = 1; i < serie.length; i++) {
    const cur = serie[i];
    const prev = serie[i - 1];
    if (!cur || !prev) continue;
    const ecart = joursEntre(prev.jour, cur.jour);
    // Même jour ou jour suivant : le gain est rattaché au jour du relevé, comme avant.
    if (ecart <= 1) {
      sortie.push({ jour: cur.jour, gain: cur.abonnes - prev.abonnes });
      continue;
    }
    const gainParJour = (cur.abonnes - prev.abonnes) / ecart;
    for (let k = 1; k <= ecart; k++) sortie.push({ jour: ajouterJours(prev.jour, k), gain: gainParJour });
  }
  return sortie;
}

/** Seuil de percée : au moins SEUIL_PERCEE_MIN et 5 fois le gain médian des jours positifs. */
export function seuilPercee(gains: { gain: number }[]): number {
  const positifs = gains.map((g) => g.gain).filter((g) => g > 0);
  return Math.max(SEUIL_PERCEE_MIN, 5 * (mediane(positifs) ?? 0));
}

export function calculerObjectif(params: {
  serie: PointAbonnes[];
  cible: number | null;
  dateCible: string | null;
  aujourdHui: string;
}) {
  const dernier = params.serie[params.serie.length - 1];
  const actuel = dernier ? dernier.abonnes : null;
  const cible = params.cible;
  const restant = actuel !== null && cible !== null ? Math.max(0, cible - actuel) : null;
  const progression = actuel !== null && cible !== null && cible > 0 ? Math.min(100, (actuel / cible) * 100) : null;
  const joursRestants = params.dateCible ? joursEntre(params.aujourdHui, params.dateCible) : null;
  const rythmeRequis = restant !== null && joursRestants !== null && joursRestants > 0 ? restant / joursRestants : null;

  // Rythme observé sur les 30 derniers jours de relevés.
  const fenetre = params.serie.slice(-31);
  const premier = fenetre[0];
  // Jours calendaires entre le premier et le dernier relevé : le nombre de relevés saute les jours sans relevé.
  const jours = premier && dernier ? Math.max(0, joursEntre(premier.jour, dernier.jour)) : 0;
  const gainsFenetre = gainsQuotidiens(fenetre);
  const seuil = seuilPercee(gainsFenetre);
  const net = premier && dernier ? dernier.abonnes - premier.abonnes : null;
  const rythmeObserve = net !== null && jours > 0 ? net / jours : null;
  const horsPic = gainsFenetre.filter((g) => g.gain < seuil).reduce((a, g) => a + g.gain, 0);
  const rythmeHorsPic = jours > 0 && premier ? horsPic / jours : null;

  const dateAtteinte = (rythme: number | null) =>
    restant !== null && rythme !== null && rythme > 0 ? ajouterJours(params.aujourdHui, Math.ceil(restant / rythme)) : null;
  const dateAtteinteObservee = dateAtteinte(rythmeObserve);
  const dateAtteinteHorsPic = dateAtteinte(rythmeHorsPic);

  let enRetard: boolean | null = null;
  if (cible !== null && restant !== null && restant > 0 && params.dateCible && rythmeHorsPic !== null) {
    enRetard = rythmeHorsPic <= 0 || (dateAtteinteHorsPic !== null && dateAtteinteHorsPic > params.dateCible);
  } else if (restant === 0) {
    enRetard = false;
  }

  return {
    actuel, cible, dateCible: params.dateCible, aujourdHui: params.aujourdHui, restant, progression,
    joursRestants, rythmeRequis, rythmeObserve, rythmeHorsPic, seuilPercee: seuil,
    dateAtteinteObservee, dateAtteinteHorsPic, enRetard,
  };
}

export type Objectif = ReturnType<typeof calculerObjectif>;

export function analyserPage(params: {
  serie: PointAbonnes[];
  cible: number | null;
  dateCible: string | null;
  aujourdHui: string;
  publications: Publication[];
}) {
  const { publications: pubs, aujourdHui } = params;
  const objectif = calculerObjectif(params);
  const scores = pubs.map((p) => ({ p, s: scoreEngagement(p) })).filter((x): x is { p: Publication; s: number } => x.s !== null);
  const scoreMoyen = moyenne(scores.map((x) => x.s));
  const scoreMedian = mediane(scores.map((x) => x.s));

  // Formats (les « À compléter » ne sont pas classés).
  const parFormat = new Map<string, { s: number[]; partages: number[]; impressions: number[] }>();
  for (const p of pubs) {
    if (!p.format) continue;
    const g = parFormat.get(p.format) ?? { s: [], partages: [], impressions: [] };
    const s = scoreEngagement(p);
    if (s !== null) g.s.push(s);
    if (p.partages !== null) g.partages.push(p.partages);
    if (p.impressions !== null) g.impressions.push(p.impressions);
    parFormat.set(p.format, g);
  }
  const formats = [...parFormat.entries()]
    .map(([format, g]) => ({
      format, publications: g.s.length, scoreMoyen: moyenne(g.s), scoreMedian: mediane(g.s),
      partagesMoyen: moyenne(g.partages), impressionsMoyen: moyenne(g.impressions),
    }))
    .sort((a, b) => (b.scoreMoyen ?? 0) - (a.scoreMoyen ?? 0));

  // Créneaux : jour de la semaine × heure locale.
  const cases = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => [] as number[]));
  for (const { p, s } of scores) cases[p.jourSemaine]?.[p.heure]?.push(s);
  const heatmap = cases.map((ligne, j) =>
    ligne.map((v, h) => ({ jour: JOURS[j] ?? '', heure: h, publications: v.length, scoreMoyen: moyenne(v) })),
  );
  const meilleursCreneaux = heatmap
    .flat()
    .filter((c) => c.publications >= 3 && c.scoreMoyen !== null)
    .sort((a, b) => (b.scoreMoyen ?? 0) - (a.scoreMoyen ?? 0))
    .slice(0, 3);

  // Séries : publications par jour (zéro publication = zéro réel) et abonnés.
  const parJour = new Map<string, { publications: number; scoreTotal: number }>();
  for (const p of pubs) {
    const g = parJour.get(p.jour) ?? { publications: 0, scoreTotal: 0 };
    g.publications += 1;
    g.scoreTotal += scoreEngagement(p) ?? 0;
    parJour.set(p.jour, g);
  }
  const premierJour = pubs[0]?.jour ?? aujourdHui;
  const seriePubs: { jour: string; publications: number; scoreTotal: number }[] = [];
  for (let j = premierJour; j <= aujourdHui; j = ajouterJours(j, 1)) {
    const g = parJour.get(j);
    seriePubs.push({ jour: j, publications: g?.publications ?? 0, scoreTotal: g?.scoreTotal ?? 0 });
  }

  // Percées : jours de gain exceptionnel.
  const gains = gainsQuotidiens(params.serie);
  const seuil = seuilPercee(gains);
  const percees = gains
    .filter((g) => g.gain >= seuil)
    .sort((a, b) => b.jour.localeCompare(a.jour))
    .slice(0, 3)
    .map((g) => {
      const ce = pubs.filter((p) => p.jour === g.jour).map((p) => ({ p, s: scoreEngagement(p) }));
      const meilleure = ce.filter((x) => x.s !== null).sort((a, b) => (b.s ?? 0) - (a.s ?? 0))[0];
      return { jour: g.jour, gain: g.gain, meilleure: meilleure ? { publication: meilleure.p, score: meilleure.s } : null, publicationsCeJour: ce.length };
    });

  // Top 10 : pourquoi chaque publication a marché (règles, sans invention).
  const top = scores
    .sort((a, b) => b.s - a.s)
    .slice(0, 10)
    .map(({ p, s }, i) => {
      const raisons: string[] = [];
      const f = p.format ? parFormat.get(p.format) : undefined;
      const moyFormat = f ? moyenne(f.s) : null;
      if (p.format && moyFormat !== null && scoreMedian !== null && moyFormat >= scoreMedian * 1.2) {
        raisons.push(`Format « ${p.format} » : ${moyFormat.toFixed(0)} en moyenne contre une médiane de ${scoreMedian.toFixed(0)} pour la page`);
      }
      const creneau = meilleursCreneaux.findIndex((c) => c.jour === JOURS[p.jourSemaine] && c.heure === p.heure);
      if (creneau >= 0) raisons.push(`Publiée un ${JOURS[p.jourSemaine]} à ${p.heure} h, parmi les meilleurs créneaux de la page`);
      if (p.texte.includes('?')) raisons.push('Pose une question au public');
      if (MOTS_APPEL.test(p.texte)) raisons.push('Contient un appel à l’action (commenter, partager, écrire…)');
      if (p.texte.length >= 300) raisons.push(`Texte développé (${p.texte.length} caractères)`);
      else if (p.texte.length > 0 && p.texte.length < 120) raisons.push('Message court et direct');
      if (scoreMedian && s >= 3 * scoreMedian) raisons.push(`${decimalFr(s / scoreMedian)} fois la médiane de la page`);
      return {
        rang: i + 1, publication: p, score: s,
        raisons: raisons.length ? raisons.slice(0, 4) : ['Pas de facteur évident : publication au-dessus de la moyenne de la page'],
      };
    });

  const insights = construireConseils({ objectif, formats, meilleursCreneaux, percees, reference: scoreMedian, pubs, aujourdHui, top });

  return {
    objectif,
    percees,
    formats,
    creneaux: { heatmap, meilleurs: meilleursCreneaux },
    series: { publicationsParJour: seriePubs, abonnes: params.serie, seuilPercee: seuil },
    top,
    insights,
    qualite: {
      publications: pubs.length,
      avecPhoto: pubs.filter((p) => p.aPhoto).length,
      partagesConnus: pubs.filter((p) => p.partages !== null).length,
      impressionsConnues: pubs.filter((p) => p.impressions !== null).length,
      videos: pubs.filter((p) => p.format === 'vidéo').length,
      videosAvecVues: pubs.filter((p) => p.format === 'vidéo' && p.vues !== null).length,
    },
  };
}

function construireConseils(c: {
  objectif: Objectif;
  formats: { format: string; publications: number; scoreMoyen: number | null }[];
  meilleursCreneaux: { jour: string; heure: number; scoreMoyen: number | null }[];
  percees: { jour: string; gain: number; meilleure: { publication: Publication; score: number | null } | null; publicationsCeJour: number }[];
  reference: number | null; // médiane des publications : plus robuste qu’une moyenne
  pubs: Publication[];
  aujourdHui: string;
  top: { publication: Publication }[];
}): Insight[] {
  const o = c.objectif;
  const out: Insight[] = [];
  if (o.cible === null || o.dateCible === null) {
    out.push({ niveau: 'info', titre: 'Objectif à compléter', detail: 'La cible d’abonnés ou la date de fin n’est pas renseignée.', action: 'Renseigner l’objectif dans les réglages de la page.' });
  } else if (o.restant === 0) {
    out.push({ niveau: 'succes', titre: 'Objectif atteint', detail: `${nombreFr(o.actuel ?? 0)} abonnés, cible ${nombreFr(o.cible ?? 0)}.` });
  } else if (o.enRetard) {
    const requis = o.rythmeRequis !== null ? `${decimalFr(o.rythmeRequis)} abonnés par jour` : '—';
    const observe = o.rythmeHorsPic !== null ? `${decimalFr(o.rythmeHorsPic)} abonnés par jour` : 'non mesurable';
    out.push({
      niveau: 'alerte',
      titre: 'Objectif en retard au rythme actuel',
      detail: `Il manque ${nombreFr(o.restant ?? 0)} abonnés pour ${o.dateCible ? dateFr(o.dateCible) : '—'}. Rythme hors pics : ${observe}. Rythme nécessaire : ${requis}.`,
      action: o.rythmeRequis !== null ? `Viser environ ${nombreFr(Math.round(o.rythmeRequis * 7))} nouveaux abonnés par semaine.` : undefined,
    });
  } else if (o.restant !== null) {
    out.push({
      niveau: 'succes',
      titre: 'Objectif atteignable au rythme actuel',
      detail: `Il reste ${nombreFr(o.restant ?? 0)} abonnés. Au rythme hors pics, la cible est atteinte vers ${o.dateAtteinteHorsPic ? dateFr(o.dateAtteinteHorsPic) : '—'}.`,
    });
  }

  for (const p of c.percees) {
    const ratio = o.rythmeHorsPic && o.rythmeHorsPic > 0 ? p.gain / o.rythmeHorsPic : null;
    const meilleure = p.meilleure;
    out.push({
      niveau: 'percee',
      titre: `Percée le ${dateFr(p.jour)} : +${nombreFr(p.gain)} abonnés en un jour`,
      detail:
        (ratio ? `Soit environ ${ratio.toFixed(0)} fois le rythme habituel. ` : '') +
        (meilleure
          ? `Publication la plus engageante ce jour-là : ${meilleure.publication.format ?? 'format à compléter'} à ${meilleure.publication.heure} h (${meilleure.score ?? '—'} réactions et commentaires). Corrélation à vérifier, pas une preuve.`
          : 'Aucune publication ce jour-là : la cause est à chercher ailleurs (partage externe, mention, campagne).'),
      action: meilleure ? `Reproduire le format « ${meilleure.publication.format ?? '—'} » et le créneau de cette publication.` : undefined,
    });
  }

  const avecScore = c.formats.filter((f) => f.publications >= 5 && f.scoreMoyen !== null);
  const meilleurFormat = avecScore[0];
  if (meilleurFormat && c.reference && (meilleurFormat.scoreMoyen ?? 0) >= 1.3 * c.reference) {
    out.push({
      niveau: 'succes',
      titre: `Le format « ${meilleurFormat.format} » rapporte le plus`,
      detail: `${decimalFr(meilleurFormat.scoreMoyen ?? 0)} réactions et commentaires en moyenne, contre une médiane de ${decimalFr(c.reference)} pour la page (${meilleurFormat.publications} publications).`,
      action: `Augmenter la part de « ${meilleurFormat.format} » dans le planning.`,
    });
  }
  const plusFaible = [...avecScore].reverse()[0];
  if (plusFaible && c.reference && avecScore.length > 1 && (plusFaible.scoreMoyen ?? 0) <= 0.6 * c.reference) {
    out.push({
      niveau: 'attention',
      titre: `Le format « ${plusFaible.format} » sous-performe`,
      detail: `${decimalFr(plusFaible.scoreMoyen ?? 0)} en moyenne, contre une médiane de ${decimalFr(c.reference)} pour la page.`,
      action: 'Garder ce format seulement si un objectif précis le justifie (information, témoignage).',
    });
  }

  if (c.meilleursCreneaux.length > 0) {
    const liste = c.meilleursCreneaux.map((x) => `${x.jour} ${x.heure} h`).join(', ');
    out.push({
      niveau: 'info',
      titre: 'Créneaux les plus efficaces',
      detail: `Meilleurs créneaux (au moins 3 publications chacun) : ${liste}.`,
      action: 'Programmer en priorité les publications importantes sur ces créneaux.',
    });
  }

  const quatorze = new Set(c.pubs.map((p) => p.jour));
  let sansPublication = 0;
  for (let i = 0; i < 14; i++) if (!quatorze.has(ajouterJours(c.aujourdHui, -i))) sansPublication++;
  if (sansPublication >= 3) {
    out.push({
      niveau: 'attention',
      titre: `${sansPublication} jours sans publication sur les 14 derniers`,
      detail: 'Les jours sans publication font perdre de la régularité.',
      action: 'Planifier au moins une publication par jour.',
    });
  }

  const dernier30 = c.pubs.filter((p) => joursEntre(p.jour, c.aujourdHui) <= 30).length;
  const moyJour = dernier30 / 30;
  if (moyJour > 4) {
    out.push({
      niveau: 'attention',
      titre: `Volume élevé : ${decimalFr(moyJour)} publications par jour sur 30 jours`,
      detail: 'Un volume élevé peut diluer l’attention. Vérifier que chaque publication a un sujet propre.',
      action: 'Réduire le volume sur les formats les moins performants.',
    });
  }

  const sansPhotoTop = c.top.filter((t) => !t.publication.aPhoto).length;
  if (sansPhotoTop > 0) {
    out.push({
      niveau: 'info',
      titre: `${sansPhotoTop} publication(s) du top 10 sans photo`,
      detail: 'Ces publications n’ont pas de photo enregistrée (la source ne la fournit pas toujours).',
      action: 'Ajouter une capture d’écran ou une photo depuis la fiche de la publication.',
    });
  }
  return out;
}
