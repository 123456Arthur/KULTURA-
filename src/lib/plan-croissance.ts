// Plan de croissance vers l'objectif d'abonnés : rythme requis, rythme observé, projection, paliers,
// et leviers chiffrés tirés des données de la page.
// Fonctions pures, sans base de données : testées unitairement. Une donnée manquante reste null (« À compléter »).
//
// Repères (recherche du 1er janvier 2027, sources dans la fiche de chaque levier) :
//  - Meta (Transparency Center, 2026) : les recommandations aux non-abonnés reposent sur le temps de visionnage,
//    les partages (y compris privés) et les signaux négatifs (« Voir moins », masquer). Le contenu original est
//    privilégié ; l'engagement bait, le clickbait et les reprises sont rétrogradés.
//  - Buffer 2026 : semaine sans publication = croissance sous la moyenne ; la portée par publication baisse
//    quand la fréquence monte. Pages de 1 000 à 5 000 abonnés : environ 23 publications par mois.
//  - Socialinsider 2026 : les Reels obtiennent 4 à 6 fois plus de vues ; les albums, le plus de partages
//    sous 10 000 abonnés ; les liens, l'engagement le plus faible (0,05 %).
//  - Meta teste depuis décembre 2025 une limite de 2 publications avec lien par mois pour certaines pages.
import { joursEntre, ajouterJours, type PointAbonnes } from './jours';
import { JOURS_MIN_RYTHME, JOURS_PAR_MOIS, gainMensuelObserve, gainMensuelRequis, partDuRythme, verdictObjectif, verdictRythme, type Verdict } from './rythme';
import { publicationsAPrevoir, reelsDeLaSemaine } from './programme-semaine';
import { dateFr } from './analyse';

export { JOURS_MIN_RYTHME, gainMensuelObserve, gainMensuelRequis, verdictRythme, type Verdict };

const FENETRE_JOURS = 28;

/** Pages d'actualité : elles peuvent publier plus souvent, si chaque publication apporte une information nouvelle. */
export const PAGES_ACTUALITES = new Set(['tsidika', 'tatitra']);

export type PublicationPlan = {
  jour: string; // AAAA-MM-JJ, heure de Madagascar
  heure: number; // 0-23, heure de Madagascar
  format: string | null;
  texte: string;
  partages: number | null;
};

export type Ambition = 'realiste' | 'ambitieux' | 'tres_ambitieux' | 'atteint' | 'a_completer';
export type NiveauLevier = 'alerte' | 'attention' | 'succes';

export type Levier = {
  id: string;
  niveau: NiveauLevier;
  titre: string;
  constat: string;
  action: string;
  repere: string;
};

export type Plage = { min: number; max: number };

const pct = (v: number, decimales = 1) => `${(v * 100).toLocaleString('fr-FR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales })} %`;
const nb = (v: number, decimales = 0) => v.toLocaleString('fr-FR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
/** Abonnés avec leur signe : « +359 », « −12 », « 0 ». */
const sg = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${nb(Math.round(Math.abs(v)))}`;

// ---------- Objectif ----------

/** Ambition de l'objectif d'après le multiplicateur encore à parcourir (cible / abonnés actuels). */
export function ambitionObjectif(actuel: number | null, cible: number | null): { ambition: Ambition; multiplicateur: number | null } {
  if (actuel === null || cible === null || actuel <= 0) return { ambition: 'a_completer', multiplicateur: null };
  const multiplicateur = cible / actuel;
  if (multiplicateur <= 1) return { ambition: 'atteint', multiplicateur };
  if (multiplicateur <= 1.6) return { ambition: 'realiste', multiplicateur };
  if (multiplicateur <= 2.2) return { ambition: 'ambitieux', multiplicateur };
  return { ambition: 'tres_ambitieux', multiplicateur };
}

/** Fins de trimestre entre aujourd'hui (exclu) et la date cible (incluse), avec le nombre d'abonnés à atteindre. */
export function paliersTrimestriels(actuel: number | null, requis: number | null, aujourdHui: string, dateCible: string | null): { jour: string; abonnes: number }[] {
  if (actuel === null || requis === null || !dateCible) return [];
  const paliers: { jour: string; abonnes: number }[] = [];
  const anneeDebut = Number(aujourdHui.slice(0, 4));
  const anneeFin = Number(dateCible.slice(0, 4));
  for (let annee = anneeDebut; annee <= anneeFin; annee += 1) {
    for (const fin of ['03-31', '06-30', '09-30', '12-31']) {
      const jour = `${annee}-${fin}`;
      if (jour <= aujourdHui || jour > dateCible) continue;
      const mois = joursEntre(aujourdHui, jour) / JOURS_PAR_MOIS;
      paliers.push({ jour, abonnes: Math.round(actuel + requis * mois) });
    }
  }
  return paliers;
}

export type ObjectifPlan = ReturnType<typeof calculerObjectifPlan>;

export function calculerObjectifPlan(serie: PointAbonnes[], cible: number | null, dateCible: string | null, aujourdHui: string) {
  const dernier = serie[serie.length - 1];
  const actuel = dernier ? dernier.abonnes : null;
  const joursRestants = dateCible ? joursEntre(aujourdHui, dateCible) : null;
  const moisRestants = joursRestants !== null ? joursRestants / JOURS_PAR_MOIS : null;
  // Rythme régulier (rythme.ts) : abonnés nets par mois, le même chaque mois jusqu'à l'échéance.
  const requis = gainMensuelRequis(actuel, cible, joursRestants);
  const { gain: observe, jours: joursObserves } = gainMensuelObserve(serie);
  const verdict = verdictObjectif({ actuel, cible, joursRestants, requis, observe });
  const { ambition, multiplicateur } = ambitionObjectif(actuel, cible);
  // Projection au même rythme que les 30 derniers jours, sans l'amplifier : une droite, pas une courbe composée.
  const projection = actuel !== null && observe !== null && moisRestants !== null && moisRestants > 0
    ? Math.round(actuel + observe * moisRestants) : null;
  const moisPourAtteindre = actuel !== null && cible !== null && observe !== null && observe > 0 && cible > actuel
    ? (cible - actuel) / observe : null;
  const dateAtteinte = moisPourAtteindre !== null ? ajouterJours(aujourdHui, Math.ceil(moisPourAtteindre * JOURS_PAR_MOIS)) : null;
  return {
    actuel, cible, dateCible, joursRestants, moisRestants, requis, observe, joursObserves, verdict, ambition,
    multiplicateur, projection, dateAtteinte,
    /** Même valeur que « requis » : abonnés nets à gagner par mois (gardé pour les écrans et l'export existants). */
    gainMensuelRequis: requis,
    rythmeTenu: partDuRythme(requis, observe),
    progression: actuel !== null && cible !== null && cible > 0 ? Math.min(1, actuel / cible) : null,
    paliers: paliersTrimestriels(actuel, requis, aujourdHui, dateCible),
  };
}

// ---------- Publication : cadence, formats, originalité ----------

/** Crédit ou hashtag d'un autre compte : signe de contenu repris (Meta rétrograde le contenu non original). */
export const REGEX_REPRISE = /(📷|📸|©|\bcr[ée]dits?\b|\bvia\s*@|\bsource\s*:|\bphoto\s*:|\bpic\s*:|#repost\b|\brepost\b|\bregram\b)/i;
/** Demandes explicites de réactions, partages, tags ou commentaires (« engagement bait » selon Meta). */
export const REGEX_APPAT = /(\b(likez|aimez|like|partagez|share|commentez|tapez|écrivez|ecrivez|mettez)\s+(si|oui|1|un|«\s*oui|"oui)|\b(identifiez|taguez|taggez|tag)\s+(un|une|vos|ton|ta|tes|quelqu)|\bamen\s+si\b|\btsindrio\b|\bzarao\s+raha\b|\bataovy\s+like\b)/i;

export function estReprise(texte: string): boolean { return REGEX_REPRISE.test(texte); }
export function estAppat(texte: string): boolean { return REGEX_APPAT.test(texte); }

const REGEX_VIDEO = /vid[ée]o|reel/i;
const REGEX_ALBUM = /carrousel|album/i;

/** Plage de publications par semaine conseillée, selon le type et la taille de la page. */
export function cadenceConseillee(code: string, abonnes: number | null): Plage {
  if (PAGES_ACTUALITES.has(code)) return { min: 21, max: 35 };
  if (abonnes !== null && abonnes >= 5000) return { min: 7, max: 14 };
  return { min: 5, max: 10 };
}

/** Part de vidéos (Reels) conseillée : plus élevée quand l'objectif est très ambitieux. */
export function partVideoConseillee(ambition: Ambition): Plage {
  return ambition === 'tres_ambitieux' ? { min: 0.3, max: 0.5 } : { min: 0.2, max: 0.3 };
}

export function analyserPublication(publications: PublicationPlan[], aujourdHui: string) {
  const debut = ajouterJours(aujourdHui, -FENETRE_JOURS);
  const fenetre = publications.filter((p) => p.jour > debut && p.jour <= aujourdHui);
  const total = fenetre.length;

  const parJour = new Map<string, number>();
  const parHeure = new Map<string, number>();
  for (const p of fenetre) {
    parJour.set(p.jour, (parJour.get(p.jour) ?? 0) + 1);
    const cle = `${p.jour} ${p.heure}`;
    parHeure.set(cle, (parHeure.get(cle) ?? 0) + 1);
  }
  let joursSans = 0;
  let suite = 0;
  let maxSuiteSans = 0;
  for (let i = FENETRE_JOURS - 1; i >= 0; i -= 1) {
    const jour = ajouterJours(aujourdHui, -i);
    if (parJour.has(jour)) { suite = 0; continue; }
    joursSans += 1;
    suite += 1;
    maxSuiteSans = Math.max(maxSuiteSans, suite);
  }
  const heuresRafale = [...parHeure.values()].filter((n) => n > 2);
  const enRafale = heuresRafale.reduce((somme, n) => somme + n, 0);

  const avecFormat = fenetre.filter((p) => p.format !== null);
  const nbVideo = avecFormat.filter((p) => REGEX_VIDEO.test(p.format ?? '')).length;
  const nbAlbum = avecFormat.filter((p) => REGEX_ALBUM.test(p.format ?? '')).length;
  const nbLiens = avecFormat.filter((p) => p.format === 'lien').length;
  const nbReprises = fenetre.filter((p) => estReprise(p.texte)).length;
  const exemplesAppats = fenetre.filter((p) => estAppat(p.texte));

  return {
    total,
    parSemaine: total / (FENETRE_JOURS / 7),
    parJourMoyen: total / FENETRE_JOURS,
    maxJour: Math.max(0, ...parJour.values()),
    joursSans,
    maxSuiteSans,
    heuresRafale: heuresRafale.length,
    partEnRafale: total > 0 ? enRafale / total : null,
    formatsConnus: avecFormat.length,
    nbVideo,
    partVideo: avecFormat.length > 0 ? nbVideo / avecFormat.length : null,
    nbAlbum,
    albumsParSemaine: nbAlbum / (FENETRE_JOURS / 7),
    nbLiens,
    nbReprises,
    partReprises: total > 0 ? nbReprises / total : null,
    nbAppats: exemplesAppats.length,
  };
}

export type AnalysePublication = ReturnType<typeof analyserPublication>;

// ---------- Leviers ----------

const ORDRE_NIVEAU: Record<NiveauLevier, number> = { alerte: 0, attention: 1, succes: 2 };

/** Leviers classés : d'abord ce qui freine le plus la croissance, puis ce qui va bien. Chaque constat cite ses chiffres. */
export function leviersDeCroissance(args: {
  code: string;
  nom: string;
  objectif: ObjectifPlan;
  pub: AnalysePublication;
  pagePourCollaborer: string | null;
}): Levier[] {
  const { code, nom, objectif: o, pub } = args;
  const leviers: Levier[] = [];
  const cadence = cadenceConseillee(code, o.actuel);
  const actualite = PAGES_ACTUALITES.has(code);
  const plafondJour = actualite ? { orange: 5, rouge: 8 } : { orange: 3, rouge: 5 };

  // 1. Cap : rythme observé contre rythme requis.
  if (o.verdict === 'en_retard' || o.verdict === 'a_accelerer') {
    leviers.push({
      id: 'rythme',
      niveau: o.verdict === 'en_retard' ? 'alerte' : 'attention',
      titre: o.verdict === 'en_retard' ? 'Rythme très en dessous du cap' : 'Rythme à accélérer',
      constat: o.requis === null
        ? `L’échéance du ${o.dateCible ? dateFr(o.dateCible) : 'À compléter'} est passée sans atteindre ${nb(o.cible ?? 0)} abonnés : fixez une nouvelle échéance dans les réglages.`
        : `Il faut ${sg(o.requis)} abonnés nets par mois pour ${nb(o.cible ?? 0)} le ${o.dateCible ? dateFr(o.dateCible) : 'À compléter'}. `
          + `Les ${o.joursObserves} derniers jours : ${o.observe === null ? 'À compléter' : `${sg(o.observe)} par mois`}`
          + (o.rythmeTenu !== null ? `, soit ${Math.round(o.rythmeTenu * 100)} % du rythme requis.` : '.')
          + (o.projection !== null ? ` À ce rythme : ${nb(o.projection)} abonnés à l’échéance.` : ''),
      action: args.pagePourCollaborer
        ? `Le gain d’abonnés vient des non-abonnés touchés par les recommandations : suivez les Reels du Programme de la semaine, et co-publiez un Reel par semaine avec ${args.pagePourCollaborer} (collaboration Facebook, jamais le même fichier remis en ligne).`
        : 'Le gain d’abonnés vient des non-abonnés touchés par les recommandations : misez sur des Reels originaux et des albums qui se partagent, et proposez des Reels en collaboration aux petites pages du groupe.',
      repere: 'Meta, Transparency Center (2026) : recommandations aux non-abonnés fondées sur le visionnage et les partages.',
    });
  } else if (o.verdict === 'en_avance' || o.verdict === 'dans_le_rythme' || o.verdict === 'atteint') {
    leviers.push({
      id: 'rythme',
      niveau: 'succes',
      titre: o.verdict === 'atteint' ? 'Objectif atteint' : o.verdict === 'en_avance' ? 'En avance sur le cap' : 'Dans le rythme du cap',
      constat: o.verdict === 'atteint'
        ? `${nom} a atteint ${nb(o.cible ?? 0)} abonnés.`
        : `Les ${o.joursObserves} derniers jours : ${sg(o.observe ?? 0)} abonnés par mois, pour ${sg(o.requis ?? 0)} requis`
          + (o.rythmeTenu !== null ? ` (${Math.round(o.rythmeTenu * 100)} % du rythme).` : '.'),
      action: o.verdict === 'atteint'
        ? 'Fixez une nouvelle cible pour garder l’élan.'
        : 'Notez ce qui a fait monter la page ces 30 derniers jours pour le refaire, et appliquez les autres leviers ci-dessous.',
      repere: 'Calcul sur les relevés d’abonnés de la page.',
    });
  }

  // 2. Volume et rafales.
  // Une page qui tient son cap n'est pas poussée à couper d'un coup : on lui propose un essai mesuré.
  const surLeCap = o.verdict === 'en_avance' || o.verdict === 'dans_le_rythme' || o.verdict === 'atteint';
  // Le même palier que le Programme de la semaine : le Cap, le Programme et le Débrief donnent le même chiffre.
  const palierVolume = publicationsAPrevoir({ surLeCap, actualite, parSemaineActuel: pub.parSemaine, cadence });
  if (pub.total > 0 && pub.parJourMoyen > plafondJour.orange) {
    leviers.push({
      id: 'volume',
      niveau: !surLeCap && pub.parJourMoyen > plafondJour.rouge ? 'alerte' : 'attention',
      titre: 'Trop de publications par jour',
      constat: `${nb(pub.parJourMoyen, 1)} en moyenne (${pub.total} publications en 28 jours, jusqu’à ${pub.maxJour} le même jour)`
        + (pub.partEnRafale !== null && pub.partEnRafale > 0 ? `, dont ${pct(pub.partEnRafale, 0)} publiées à plus de 2 dans la même heure.` : '.'),
      action: surLeCap
        ? `La croissance est bonne : ne coupez pas d’un coup. Testez 2 semaines avec ${plafondJour.orange} publications par jour au plus, espacées de 2 heures, puis comparez les abonnés gagnés ici avant de décider.`
        : `Visez ${cadence.min} à ${cadence.max} publications par semaine, par paliers pour ne pas casser la portée : ${palierVolume} cette semaine au Programme, puis moins chaque semaine. Espacez-les d’au moins 2 heures, gardez les meilleures et regroupez les photos d’un même sujet en un album.`,
      repere: 'Buffer 2026 : la portée par publication baisse quand la fréquence monte ; les signaux « Voir moins » pèsent sur toute la page (Meta).',
    });
  } else if (pub.partEnRafale !== null && pub.partEnRafale > 0.2) {
    leviers.push({
      id: 'rafales',
      niveau: 'attention',
      titre: 'Publications en rafales',
      constat: `${pct(pub.partEnRafale, 0)} des publications partent à plus de 2 dans la même heure.`,
      action: 'Espacez les publications d’au moins 2 heures : chacune a alors sa chance auprès du même public.',
      repere: 'Buffer 2026 : rendements décroissants des publications rapprochées.',
    });
  }

  // 3. Régularité.
  if (pub.maxSuiteSans >= 7) {
    leviers.push({
      id: 'regularite',
      niveau: 'alerte',
      titre: 'Semaine sans publication',
      constat: `${pub.maxSuiteSans} jours de suite sans publication sur les 28 derniers jours.`,
      action: `Publiez au moins ${cadence.min} fois par semaine, sans trou de plus de 2 jours ; lancez une série fixe (même jour, même format).`,
      repere: 'Buffer 2026 : une semaine sans publication fait tomber la croissance sous la moyenne du compte.',
    });
  } else if (pub.parSemaine < cadence.min) {
    leviers.push({
      id: 'regularite',
      niveau: 'attention',
      titre: 'Cadence sous le repère',
      constat: `${nb(pub.parSemaine, 1)} publications par semaine, pour un repère de ${cadence.min} à ${cadence.max}.`,
      action: 'Ajoutez une série récurrente (même jour, même format) : elle crée l’habitude chez vos abonnés.',
      repere: 'Rival IQ 2026 : médiane de 3 publications par semaine ; Buffer 2026 : pénalité des semaines vides.',
    });
  }

  // 4. Vidéos (Reels).
  const cibleVideo = partVideoConseillee(o.ambition);
  // Le même nombre de Reels que le Programme de la semaine ; le levier ne sort que si la page en publie moins
  // (une page qui fait déjà 7 vidéos par semaine n'a pas « pas assez de Reels » parce que ses photos sont nombreuses).
  const videosParSemaine = pub.nbVideo / 4;
  const visees = reelsDeLaSemaine(palierVolume, o.ambition === 'tres_ambitieux', videosParSemaine);
  if (pub.partVideo !== null && pub.formatsConnus >= 10 && pub.partVideo < cibleVideo.min && Math.round(videosParSemaine) < visees) {
    leviers.push({
      id: 'video',
      niveau: o.ambition === 'tres_ambitieux' && pub.partVideo < 0.15 ? 'alerte' : 'attention',
      titre: 'Pas assez de Reels',
      constat: `${pct(pub.partVideo, 0)} de vidéos (${pub.nbVideo} sur ${pub.formatsConnus} publications en 28 jours), pour un repère de ${pct(cibleVideo.min, 0)} à ${pct(cibleVideo.max, 0)}.`,
      action: `Visez ${visees} Reels par semaine, comme au Programme, pendant 4 semaines : 15 à 45 secondes, l’essentiel dans la première seconde, sous-titres incrustés, un appel à suivre précis à la fin (« Suivez ${nom} pour… »). Puis comparez les abonnés gagnés.`,
      repere: 'Socialinsider 2026 : les Reels obtiennent 4 à 6 fois plus de vues ; Meta mesure le visionnage complet et le fait de passer.',
    });
  }

  // 5. Albums, pour les pages de moins de 10 000 abonnés.
  if (o.actuel !== null && o.actuel < 10_000 && pub.total >= 10 && pub.albumsParSemaine < 2) {
    leviers.push({
      id: 'albums',
      niveau: 'attention',
      titre: 'Albums à développer',
      constat: `${nb(pub.albumsParSemaine, 1)} album ou carrousel par semaine.`,
      action: 'Publiez au moins 2 albums par semaine (une série sur un même sujet) : c’est le format le plus partagé à votre taille.',
      repere: 'Socialinsider 2026 : sous 10 000 abonnés, les albums obtiennent le plus de partages et de J’aime.',
    });
  }

  // 6. Liens externes.
  if (pub.nbLiens > 2) {
    leviers.push({
      id: 'liens',
      niveau: 'attention',
      titre: 'Trop de liens externes',
      constat: `${pub.nbLiens} publications avec lien en 28 jours.`,
      action: 'Mettez l’information dans le texte de la publication, avec une image ou un album ; gardez au plus 2 liens par mois.',
      repere: 'Socialinsider 2026 : engagement des liens 0,05 % ; Meta teste une limite de 2 liens par mois pour certaines pages.',
    });
  }

  // 7. Originalité.
  if (pub.partReprises !== null && pub.partReprises > 0.05) {
    leviers.push({
      id: 'originalite',
      niveau: pub.partReprises > 0.2 ? 'alerte' : 'attention',
      titre: 'Contenus repris d’autres comptes',
      constat: `${pct(pub.partReprises, 0)} des publications (${pub.nbReprises} en 28 jours) portent un crédit ou un hashtag d’un autre compte.`,
      action: 'Publiez vos propres photos et vidéos, ou transformez vraiment le contenu repris (analyse, récit, contexte local). Une page qui reprend souvent perd de la portée sur tout ce qu’elle publie.',
      repere: 'Meta, 14 juillet 2025 et 13 mars 2026 : le contenu non original est moins recommandé.',
    });
  }

  // 8. Appâts à engagement.
  if (pub.nbAppats > 0) {
    leviers.push({
      id: 'appats',
      niveau: 'attention',
      titre: 'Demandes de J’aime ou de partage',
      constat: `${pub.nbAppats} publication(s) demandent explicitement un J’aime, un partage, un tag ou un commentaire.`,
      action: 'Remplacez-les par une vraie question ouverte sur l’expérience du lecteur, et répondez aux commentaires.',
      repere: 'Meta : l’engagement bait est rétrogradé ; Buffer 2026 : répondre aux commentaires donne environ 9,5 % de réactions en plus.',
    });
  }

  return leviers.sort((a, b) => ORDRE_NIVEAU[a.niveau] - ORDRE_NIVEAU[b.niveau]);
}

/** La plus grande page du groupe (hors la page elle-même) : partenaire de collaboration pour les pages en retard. */
export function partenaireCollaboration(code: string, pages: { code: string; nom: string; actuel: number | null }[]): string | null {
  const moi = pages.find((p) => p.code === code);
  const candidats = pages
    .filter((p) => p.code !== code && p.actuel !== null && (moi?.actuel === null || moi?.actuel === undefined || (p.actuel as number) > 3 * moi.actuel))
    .sort((a, b) => (b.actuel ?? 0) - (a.actuel ?? 0));
  return candidats[0]?.nom ?? null;
}

/** Trajectoire pour le graphique : relevés (un par semaine), chemin requis et projection (un point par mois). */
export function trajectoire(serie: PointAbonnes[], o: ObjectifPlan, aujourdHui: string) {
  const observe = serie.filter((_, i) => i % 7 === 0 || i === serie.length - 1);
  const requis: PointAbonnes[] = [];
  const projection: PointAbonnes[] = [];
  if (o.actuel !== null && o.dateCible && o.moisRestants !== null && o.moisRestants > 0) {
    const mois = Math.ceil(o.moisRestants);
    for (let m = 0; m <= mois; m += 1) {
      const jour = m === mois ? o.dateCible : ajouterJours(aujourdHui, Math.round(m * JOURS_PAR_MOIS));
      const t = Math.min(m, o.moisRestants);
      if (o.requis !== null) requis.push({ jour, abonnes: Math.round(o.actuel + o.requis * t) });
      if (o.observe !== null) projection.push({ jour, abonnes: Math.round(o.actuel + o.observe * t) });
    }
  }
  return { observe, requis, projection };
}
