// Agents IA : cinq agents à règles. Chacun lit une partie de vos chiffres réels, cite ses preuves
// et propose une action. Ce ne sont pas des modèles génératifs : rien n’est deviné.
// Une donnée absente reste « Donnée indisponible » ; elle n’est jamais remplacée par 0.
import { contientAppelAction, libelleCreneau, type Creneau } from './coach';

export type EtatAgent = 'succes' | 'attention' | 'alerte' | 'indisponible';
export type IdAgent = 'abonnes' | 'portee' | 'engagement' | 'legendes' | 'planning';

export type Agent = {
  id: IdAgent;
  nom: string;
  mission: string;
  etat: EtatAgent;
  constat: string;
  action: string | null;
  preuves: { libelle: string; valeur: string }[];
};

export type DonneesAgents = {
  objectif: {
    actuel: number | null;
    cible: number | null;
    restant: number | null;
    progression: number | null;
    rythmeRequis: number | null;
    rythmeHorsPic: number | null;
    dateCible: string | null;
    dateAtteinteHorsPic: string | null;
    enRetard: boolean | null;
    /** Définition unique du rythme (serveur, rythme.ts). */
    requisParMois?: number | null;
    observeParMois?: number | null;
    rythmeTenu?: number | null;
    dateAtteinteRythme?: string | null;
    objectifSemaine?: number | null;
    /** Verdict de Cap 2027 et abonnés projetés à l'échéance. */
    verdict?: 'atteint' | 'en_avance' | 'dans_le_rythme' | 'a_accelerer' | 'en_retard' | 'a_completer';
    projection?: number | null;
  };
  qualite: { publications: number; impressionsConnues: number; videos: number; videosAvecVues: number };
  formats: { format: string; publications: number; scoreMoyen: number | null; scoreMedian?: number | null }[];
  top: { publication: { texte: string; format: string | null } }[];
  creneaux: { meilleurs: (Creneau & { publications: number; scoreMoyen: number | null })[] };
  /** Le programme de la semaine : ses heures et ses formats font foi pour les agents. */
  programme?: { total: number; reels: number; albums: number; photos: number; heures: number[]; heuresSeDetachent?: boolean | null; abonnesSemaine: number | null } | null;
};

/** Au moins 8 publications mesurées par format pour comparer, comme le Programme. */
const N_MIN_FORMAT = 8;

const INDISPO = 'Donnée indisponible';
const nombre = (n: number) => new Intl.NumberFormat('fr-FR').format(n);
const decimal = (n: number) => n.toFixed(1).replace('.', ',');
const pourcent = (fraction: number) => `${Math.round(fraction * 100)} %`;
const dateFr = (iso: string) => iso.split('-').reverse().join('/');

/** Construit les cinq agents à partir des données expert d’une page. */
export function construireAgents(d: DonneesAgents): Agent[] {
  return [agentAbonnes(d), agentPortee(d), agentEngagement(d), agentLegendes(d), agentPlanning(d)];
}

function agentAbonnes(d: DonneesAgents): Agent {
  const base = {
    id: 'abonnes' as const,
    nom: 'Agent Abonnés',
    mission: 'Suit la progression vers la cible et le rythme nécessaire.',
  };
  const o = d.objectif;
  if (o.actuel === null || o.cible === null || o.dateCible === null || o.restant === null) {
    return {
      ...base,
      etat: 'indisponible',
      constat: 'Abonnés, cible ou date de fin à compléter.',
      action: 'Renseigner la cible et la date de fin dans les réglages de la page.',
      preuves: [],
    };
  }
  const preuves = [
    { libelle: 'Progression', valeur: o.progression === null ? INDISPO : `${decimal(o.progression)} %` },
    { libelle: 'Rythme requis', valeur: o.requisParMois === undefined || o.requisParMois === null ? INDISPO : `${parMois(o.requisParMois)} / mois` },
    { libelle: 'Rythme des 30 jours', valeur: o.observeParMois === undefined || o.observeParMois === null ? INDISPO : `${parMois(o.observeParMois)} / mois` },
    { libelle: 'Rythme tenu', valeur: o.rythmeTenu === undefined || o.rythmeTenu === null ? INDISPO : `${Math.round(o.rythmeTenu * 100)} %` },
  ];
  const actionSemaine = o.objectifSemaine === undefined || o.objectifSemaine === null ? null : `Viser +${nombre(o.objectifSemaine)} abonnés cette semaine.`;
  if (o.restant === 0) {
    return {
      ...base,
      etat: 'succes',
      constat: 'Objectif atteint.',
      action: 'Fixer une nouvelle cible pour garder l’élan.',
      preuves,
    };
  }
  if (o.enRetard === null) {
    return {
      ...base,
      etat: 'indisponible',
      constat: 'Rythme des 30 derniers jours non mesurable pour l’instant : il faut au moins 14 jours de relevés.',
      action: null,
      preuves,
    };
  }
  const manque = o.projection != null && o.cible !== null && o.projection < o.cible ? o.cible - o.projection : null;
  if (o.enRetard) {
    const atteinte = o.dateAtteinteRythme ? `vers le ${dateFr(o.dateAtteinteRythme)}` : 'à une date non mesurable';
    return {
      ...base,
      // « À accélérer » (entre la moitié et 90 % du rythme requis) : attention ; « En retard » (moins de la moitié) : alerte.
      etat: o.verdict === 'a_accelerer' ? 'attention' : 'alerte',
      constat: `${o.verdict === 'a_accelerer' ? 'Rythme à accélérer' : 'En retard sur le rythme'}. Il manque ${nombre(o.restant)} abonnés pour le ${dateFr(o.dateCible)} ; au rythme des 30 derniers jours, la cible arrive ${atteinte}.`,
      action: actionSemaine,
      preuves,
    };
  }
  return {
    ...base,
    etat: manque !== null ? 'attention' : 'succes',
    constat: manque !== null
      ? `Dans le rythme, de justesse : au rythme des 30 derniers jours, ${nombre(o.projection ?? 0)} abonnés à l’échéance, ${nombre(manque)} de moins que la cible.`
      : `${o.verdict === 'en_avance' ? 'En avance sur le rythme' : 'Dans le rythme'} des 30 derniers jours. Il reste ${nombre(o.restant)} abonnés.`,
    action: manque !== null ? actionSemaine : 'Garder le rythme et vérifier chaque semaine.',
    preuves,
  };
}

function agentPortee(d: DonneesAgents): Agent {
  const base = {
    id: 'portee' as const,
    nom: 'Agent Portée et vues',
    mission: 'Vérifie que la portée et les vues sont bien mesurées.',
  };
  const q = d.qualite;
  if (q.publications === 0) {
    return { ...base, etat: 'indisponible', constat: 'Aucune publication analysée pour l’instant.', action: null, preuves: [] };
  }
  const preuves = [
    { libelle: 'Impressions connues', valeur: `${nombre(q.impressionsConnues)} sur ${nombre(q.publications)}` },
    { libelle: 'Vues vidéo connues', valeur: q.videos === 0 ? 'Aucune vidéo' : `${nombre(q.videosAvecVues)} sur ${nombre(q.videos)}` },
  ];
  if (q.impressionsConnues === 0 && q.videosAvecVues === 0) {
    return {
      ...base,
      etat: 'indisponible',
      constat: 'La portée et les vues ne sont pas renvoyées pour cette page.',
      action: 'Vérifier que le jeton de la Page inclut l’autorisation read_insights, puis relancer la collecte.',
      preuves,
    };
  }
  const couverture = q.impressionsConnues / q.publications;
  const complet = couverture >= 0.8;
  return {
    ...base,
    etat: complet ? 'succes' : 'attention',
    constat: `Impressions connues pour ${pourcent(couverture)} des publications.`,
    action: complet ? null : 'Relancer la collecte pour compléter les impressions manquantes.',
    preuves,
  };
}

function agentEngagement(d: DonneesAgents): Agent {
  const base = {
    id: 'engagement' as const,
    nom: 'Agent Engagement',
    mission: 'Compare les formats sur la médiane des réactions et commentaires (au moins 8 publications par format).',
  };
  const mesures = d.formats
    .flatMap((f): { format: string; publications: number; score: number }[] => {
      const mediane = f.scoreMedian ?? null;
      return mediane === null || f.publications < N_MIN_FORMAT ? [] : [{ format: f.format, publications: f.publications, score: mediane }];
    })
    .sort((a, b) => b.score - a.score);
  const meilleur = mesures[0];
  const mix = d.programme && d.programme.total > 0
    ? `Cette semaine, le Programme prévoit ${d.programme.reels} Reel(s) en test, ${d.programme.albums} album(s) et ${d.programme.photos} photo(s).`
    : null;
  if (!meilleur) {
    return {
      ...base,
      etat: 'indisponible',
      constat: `Pas encore ${N_MIN_FORMAT} publications mesurées dans un même format pour comparer.`,
      action: mix,
      preuves: [],
    };
  }
  const second = mesures[1];
  const preuves = mesures.slice(0, 3).map((f) => ({
    libelle: `« ${f.format} »`,
    valeur: `médiane ${decimal(f.score)} · ${nombre(f.publications)} pub.`,
  }));
  // Un format « mène » seulement avec un écart net (au moins 20 % au-dessus du suivant), comme la règle du Programme.
  if (!second || meilleur.score < 1.2 * second.score) {
    return {
      ...base,
      etat: 'succes',
      constat: second
        ? `Pas d’écart net entre les formats : « ${meilleur.format} » ${decimal(meilleur.score)}, « ${second.format} » ${decimal(second.score)} (médianes).`
        : `Un seul format assez mesuré : « ${meilleur.format} », médiane ${decimal(meilleur.score)}.`,
      action: mix ?? 'Garder le mélange actuel et comparer de nouveau dans deux semaines.',
      preuves,
    };
  }
  return {
    ...base,
    etat: 'succes',
    constat: `« ${meilleur.format} » mène : médiane ${decimal(meilleur.score)} réactions et commentaires, contre ${decimal(second.score)} pour « ${second.format} ».`,
    action: mix ?? `Donner plus de place à « ${meilleur.format} », puis comparer après deux semaines.`,
    preuves,
  };
}

function agentLegendes(d: DonneesAgents): Agent {
  const base = {
    id: 'legendes' as const,
    nom: 'Agent Légendes',
    mission: 'Lit les textes de vos publications les plus fortes.',
  };
  const textes = d.top.map((t) => t.publication.texte.trim()).filter((t) => t.length > 0);
  if (textes.length === 0) {
    return {
      ...base,
      etat: 'indisponible',
      constat: 'Pas encore de texte à analyser parmi les publications les plus fortes.',
      action: null,
      preuves: [],
    };
  }
  const n = textes.length;
  const longueur = Math.round(textes.reduce((somme, t) => somme + t.length, 0) / n);
  const avecQuestion = textes.filter((t) => t.includes('?')).length / n;
  const avecAppel = textes.filter((t) => contientAppelAction(t)).length / n;
  const preuves = [
    { libelle: 'Longueur moyenne', valeur: `${nombre(longueur)} caractères` },
    { libelle: 'Avec une question', valeur: pourcent(avecQuestion) },
    { libelle: 'Avec un appel à l’action', valeur: pourcent(avecAppel) },
  ];
  if (avecAppel < 0.5) {
    return {
      ...base,
      etat: 'attention',
      constat: 'Moins de la moitié de vos légendes les plus fortes contiennent un appel à l’action.',
      action: 'Terminer chaque légende par une action simple : commenter, partager, dire ce que vous en pensez.',
      preuves,
    };
  }
  if (avecQuestion < 0.3) {
    return {
      ...base,
      etat: 'attention',
      constat: 'Peu de vos légendes les plus fortes posent une question au public.',
      action: 'Poser une question directe dans une publication sur deux.',
      preuves,
    };
  }
  return {
    ...base,
    etat: 'succes',
    constat: 'Vos légendes les plus fortes combinent question et appel à l’action.',
    action: null,
    preuves,
  };
}

function agentPlanning(d: DonneesAgents): Agent {
  const base = {
    id: 'planning' as const,
    nom: 'Agent Planning',
    mission: 'Repère les jours et les heures qui rapportent le plus.',
  };
  const meilleurs = d.creneaux.meilleurs;
  if (d.programme && d.programme.heures.length > 0) {
    return {
      ...base,
      etat: 'succes',
      constat: d.programme.heuresSeDetachent === false
        ? `Les heures du Programme de la semaine : ${d.programme.heures.map((h) => `${h} h`).join(', ')}. Aucune tranche de 3 h ne se détache (moins de 20 % d’écart sur 90 jours) : ce sont les heures où la page publie le plus.`
        : `Les heures du Programme de la semaine : ${d.programme.heures.map((h) => `${h} h`).join(', ')} (tranches de 3 h les plus fortes de la page sur 90 jours, au moins 8 publications mesurées chacune).`,
      action: 'Placer les publications importantes (lancement, appel à l’action, sujet fort) sur ces heures, au moins 2 heures entre deux.',
      // Les cases jour et heure (moyennes sur 3 publications) ne sont pas citées ici : elles contrediraient le Programme.
      preuves: [
        { libelle: 'Heures', valeur: d.programme.heures.map((h) => `${h} h`).join(' · ') },
        { libelle: 'Source', valeur: 'Programme de la semaine : médianes par tranche de 3 h sur 90 jours' },
      ],
    };
  }
  if (meilleurs.length === 0) {
    return {
      ...base,
      etat: 'indisponible',
      constat: 'Pas encore assez de publications par créneau : il en faut au moins 3 sur un même créneau.',
      action: 'Publier régulièrement sur plusieurs créneaux pour pouvoir les comparer.',
      preuves: [],
    };
  }
  return {
    ...base,
    etat: 'succes',
    constat: `Programme de la semaine pas encore calculé. À titre indicatif, les cases jour et heure les plus fortes (au moins 3 publications chacune) : ${meilleurs.map(libelleCreneau).join(', ')}.`,
    action: 'Réserver ces créneaux aux publications importantes : lancement, appel à l’action, sujet fort.',
    preuves: meilleurs.map((c) => ({
      libelle: libelleCreneau(c),
      valeur: c.scoreMoyen === null ? INDISPO : `${decimal(c.scoreMoyen)} en moyenne · ${nombre(c.publications)} pub.`,
    })),
  };
}

function parMois(v: number): string {
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${nombre(Math.round(Math.abs(v)))}`;
}
