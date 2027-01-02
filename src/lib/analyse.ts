// Analyse experte d'une page : objectif, rythme, percées, formats, créneaux, publications les plus fortes.
// Fonctions pures (sans base de données) : testées unitairement. Aucune valeur manquante n'est remplacée par 0.

import { MS_JOUR, ajouterJours, joursEntre, type PointAbonnes } from './jours';
import { estSujetDate } from './programme-semaine';
import { JOURS_PAR_MOIS, MOTS_VERDICT, estEnRetard, gainMensuelObserve, gainMensuelRequis, lundiDe, objectifDeLaSemaine, partDuRythme, verdictObjectif } from './rythme';

export { ajouterJours, joursEntre, type PointAbonnes };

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
/** Un gain d'abonnés d'au moins ce nombre en un jour est une percée, même si la page est petite. */
export const SEUIL_PERCEE_MIN = 50;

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

/** Appel à l'action, en français et en malgache. « comment » seul (= how) n'en est pas un : seulement commenter, commentaire. */
export const MOTS_APPEL = /(commente|commentaire|partag|dites|écrivez|ecrivez|cliquez|inscrivez|tagg|identifiez|donnez|votre avis|participez|abonnez|suivez|zarao|ataovy\s+partage|lazao|manorata|hevitrao|valio|araho|tsindrio|mariho|aza\s+adino)/i;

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

  // Verdict : la définition unique du rythme (rythme.ts), la même que Cap 2027, le tableau de bord et le Débrief.
  // Le rythme hors pics reste une information (le rythme régulier), il ne décide plus du verdict.
  const requisParMois = gainMensuelRequis(actuel, cible, joursRestants);
  const observeParMois = gainMensuelObserve(params.serie).gain;
  const verdict = verdictObjectif({ actuel, cible, joursRestants, requis: requisParMois, observe: observeParMois });
  const rythmeTenu = partDuRythme(requisParMois, observeParMois);
  const enRetard = estEnRetard(verdict);
  const dateAtteinteRythme = restant !== null && restant > 0 && observeParMois !== null && observeParMois > 0
    ? ajouterJours(params.aujourdHui, Math.ceil((restant / observeParMois) * JOURS_PAR_MOIS)) : null;

  return {
    actuel, cible, dateCible: params.dateCible, aujourdHui: params.aujourdHui, restant, progression,
    joursRestants, rythmeRequis, rythmeObserve, rythmeHorsPic, seuilPercee: seuil,
    dateAtteinteObservee, dateAtteinteHorsPic, enRetard,
    requisParMois, observeParMois, rythmeTenu, verdict, dateAtteinteRythme,
    // Abonnés à l'échéance au rythme des 30 derniers jours, en ligne droite (la même projection que Cap 2027).
    projection: actuel !== null && observeParMois !== null && joursRestants !== null && joursRestants > 0
      ? Math.round(actuel + (observeParMois * joursRestants) / JOURS_PAR_MOIS) : null,
    objectifSemaine: objectifDeLaSemaine(params.serie, cible, params.dateCible, lundiDe(params.aujourdHui)),
  };
}

export type Objectif = ReturnType<typeof calculerObjectif>;

const signeFr = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${nombreFr(Math.round(Math.abs(v)))}`;

/** Où mène le rythme des 30 derniers jours : la date d'atteinte, ou ce qu'il manquera à l'échéance. */
export function phraseProjection(o: Pick<Objectif, 'projection' | 'cible' | 'dateAtteinteRythme' | 'restant'>): string {
  if (o.restant === 0) return '';
  if (o.projection === null || o.cible === null) return '';
  if (o.projection < o.cible) return `À ce rythme : ${nombreFr(o.projection)} abonnés à l’échéance, ${nombreFr(o.cible - o.projection)} de moins que la cible.`;
  return o.dateAtteinteRythme ? `À ce rythme, la cible est atteinte vers le ${dateFr(o.dateAtteinteRythme)}.` : '';
}

/** La phrase du rythme, identique partout : abonnés gagnés par mois ces 30 derniers jours, abonnés requis par mois, part tenue. */
export function phraseRythme(o: Pick<Objectif, 'observeParMois' | 'requisParMois' | 'rythmeTenu'>): string {
  if (o.requisParMois === null) return 'Rythme requis : À compléter (cible, échéance ou abonnés manquants, ou échéance passée).';
  if (o.observeParMois === null) return `Rythme requis : ${signeFr(o.requisParMois)} abonnés par mois. Rythme des 30 derniers jours : À compléter (au moins 14 jours de relevés).`;
  const tenu = o.rythmeTenu !== null ? ` (${Math.round(o.rythmeTenu * 100)} % du rythme requis)` : '';
  return `Rythme des 30 derniers jours : ${signeFr(o.observeParMois)} abonnés par mois, contre ${signeFr(o.requisParMois)} requis${tenu}.`;
}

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
    // Classés par médiane, comme le Programme : une moyenne se laisse tirer par une seule publication virale.
    .sort((a, b) => (b.scoreMedian ?? -1) - (a.scoreMedian ?? -1) || b.publications - a.publications);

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
      // Le relevé d'abonnés du jour est le dernier de la journée : une publication de la veille au soir
      // a pu faire le gain. On regarde donc la veille et le jour même.
      const veille = ajouterJours(g.jour, -1);
      const ce = pubs.filter((p) => p.jour === g.jour).map((p) => ({ p, s: scoreEngagement(p) }));
      const candidats = pubs.filter((p) => p.jour === g.jour || p.jour === veille).map((p) => ({ p, s: scoreEngagement(p) }));
      const meilleure = candidats.filter((x) => x.s !== null).sort((a, b) => (b.s ?? 0) - (a.s ?? 0))[0];
      return { jour: g.jour, gain: g.gain, meilleure: meilleure ? { publication: meilleure.p, score: meilleure.s } : null, publicationsCeJour: ce.length };
    });

  // Top 10 : pourquoi chaque publication a marché (règles, sans invention).
  const top = scores
    .sort((a, b) => b.s - a.s)
    .slice(0, 10)
    .map(({ p, s }, i) => {
      const raisons: string[] = [];
      // Format et tranche horaire comparés comme au Programme : médianes des AUTRES publications (celle-ci exclue,
      // sinon elle se justifierait elle-même), au moins 8 publications, 20 % d'écart avec la page.
      const autres = scores.filter((x) => x.p !== p);
      const medianeAutres = mediane(autres.map((x) => x.s));
      const memeFormat = p.format ? autres.filter((x) => x.p.format === p.format).map((x) => x.s) : [];
      const medFormat = memeFormat.length >= 8 ? mediane(memeFormat) : null;
      if (p.format && medFormat !== null && medianeAutres !== null && medianeAutres > 0 && medFormat >= 1.2 * medianeAutres) {
        raisons.push(`Format « ${p.format} » : médiane ${decimalFr(medFormat)} sur ${memeFormat.length} autres publications de ce format, contre ${decimalFr(medianeAutres)} pour la page`);
      }
      const debut = Math.floor(p.heure / 3) * 3;
      const memeTranche = autres.filter((x) => Math.floor(x.p.heure / 3) * 3 === debut).map((x) => x.s);
      const medTranche = memeTranche.length >= 8 ? mediane(memeTranche) : null;
      if (medTranche !== null && medianeAutres !== null && medianeAutres > 0 && medTranche >= 1.2 * medianeAutres) {
        raisons.push(`Publiée entre ${debut} h et ${debut + 3} h : médiane ${decimalFr(medTranche)} sur ${memeTranche.length} autres publications de cette tranche, contre ${decimalFr(medianeAutres)} pour la page`);
      }
      if (estSujetDate(p.texte)) raisons.push('Sujet lié à une date ou à l’actualité : il ne se refait pas tel quel ; gardez le format, le ton et l’heure');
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
      vuesConnues: pubs.filter((p) => p.vues !== null).length,
      videos: pubs.filter((p) => p.format === 'vidéo').length,
      videosAvecVues: pubs.filter((p) => p.format === 'vidéo' && p.vues !== null).length,
    },
  };
}

function construireConseils(c: {
  objectif: Objectif;
  formats: { format: string; publications: number; scoreMoyen: number | null; scoreMedian: number | null }[];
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
  } else if (o.verdict !== 'a_completer' && o.restant !== null) {
    // Le même verdict et les mêmes mots que Cap 2027 : en retard, à accélérer, dans le rythme, en avance.
    const hebdo = o.objectifSemaine;
    const niveau: Insight['niveau'] = o.verdict === 'en_retard' ? 'alerte' : o.verdict === 'a_accelerer' ? 'attention' : 'succes';
    out.push({
      niveau,
      titre: MOTS_VERDICT[o.verdict] + (o.verdict === 'dans_le_rythme' && o.rythmeTenu !== null && o.rythmeTenu < 1 ? ', de justesse' : ''),
      detail: `Il reste ${nombreFr(o.restant)} abonnés pour ${o.dateCible ? dateFr(o.dateCible) : 'À compléter'}. ${phraseRythme(o)} ${phraseProjection(o)}`.trim(),
      action: hebdo !== null && niveau !== 'succes' ? `Viser +${nombreFr(hebdo)} abonnés cette semaine.` : undefined,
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
          ? `Publication la plus engageante ${meilleure.publication.jour === p.jour ? 'ce jour-là' : 'la veille'} : ${meilleure.publication.format ?? 'format à compléter'} à ${meilleure.publication.heure} h (${nombreFr(meilleure.score ?? 0)} réactions et commentaires)${meilleure.publication.texte.trim() ? `, « ${meilleure.publication.texte.trim().split('\n')[0]?.slice(0, 70)} »` : ''}. Corrélation à vérifier, pas une preuve.`
          : 'Aucune publication ce jour-là : la cause est à chercher ailleurs (partage externe, mention, campagne).'),
      action: meilleure
        ? estSujetDate(meilleure.publication.texte)
          ? 'Sujet lié à l’actualité ou à une date : il ne se refait pas. Gardez le format, le ton et l’heure pour le prochain sujet de ce genre.'
          : `Reproduire le format « ${meilleure.publication.format ?? 'À compléter'} » et l’heure de cette publication, sur un sujet proche.`
        : undefined,
    });
  }

  // Formats comparés comme au Programme : médianes, au moins 8 publications mesurées, écart net d'au moins 20 %.
  const avecScore = c.formats.filter((f) => f.publications >= 8 && f.scoreMedian !== null);
  const meilleurFormat = avecScore[0];
  if (meilleurFormat && c.reference && (meilleurFormat.scoreMedian ?? 0) >= 1.2 * c.reference) {
    out.push({
      niveau: 'succes',
      titre: `Le format « ${meilleurFormat.format} » rapporte le plus`,
      detail: `Médiane ${decimalFr(meilleurFormat.scoreMedian ?? 0)} réactions et commentaires, contre ${decimalFr(c.reference)} pour l’ensemble de la page (${meilleurFormat.publications} publications).`,
      action: 'Le Programme de la semaine lui donne plus de place quand l’écart tient sur 90 jours.',
    });
  }
  const plusFaible = [...avecScore].reverse()[0];
  if (plusFaible && c.reference && avecScore.length > 1 && (plusFaible.scoreMedian ?? 0) <= 0.6 * c.reference) {
    out.push({
      niveau: 'attention',
      titre: `Le format « ${plusFaible.format} » sous-performe`,
      detail: `Médiane ${decimalFr(plusFaible.scoreMedian ?? 0)}, contre ${decimalFr(c.reference)} pour l’ensemble de la page (${plusFaible.publications} publications).`,
      action: 'Garder ce format seulement si un objectif précis le justifie (information, témoignage).',
    });
  }

  if (c.meilleursCreneaux.length > 0) {
    const liste = c.meilleursCreneaux.map((x) => `${x.jour} ${x.heure} h`).join(', ');
    out.push({
      niveau: 'info',
      titre: 'Détail par jour et par heure',
      detail: `Cases jour et heure les plus fortes, en moyenne (au moins 3 publications chacune) : ${liste}. Petits échantillons : à titre d’information.`,
      action: 'Les heures à suivre sont celles du Programme de la semaine (tranches de 3 h, au moins 8 publications mesurées).',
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
