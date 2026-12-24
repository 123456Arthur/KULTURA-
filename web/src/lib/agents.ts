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
  };
  qualite: { publications: number; impressionsConnues: number; videos: number; videosAvecVues: number };
  formats: { format: string; publications: number; scoreMoyen: number | null }[];
  top: { publication: { texte: string; format: string | null } }[];
  creneaux: { meilleurs: (Creneau & { publications: number; scoreMoyen: number | null })[] };
};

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
    { libelle: 'Rythme nécessaire', valeur: o.rythmeRequis === null ? INDISPO : `${decimal(o.rythmeRequis)} / jour` },
    { libelle: 'Rythme hors pics', valeur: o.rythmeHorsPic === null ? INDISPO : `${decimal(o.rythmeHorsPic)} / jour` },
  ];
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
      constat: 'Rythme hors pics non mesurable pour l’instant.',
      action: null,
      preuves,
    };
  }
  if (o.enRetard) {
    const atteinte = o.dateAtteinteHorsPic ? `vers le ${dateFr(o.dateAtteinteHorsPic)}` : 'à une date non mesurable';
    return {
      ...base,
      etat: 'alerte',
      constat: `Il manque ${nombre(o.restant)} abonnés pour le ${dateFr(o.dateCible)}. Au rythme hors pics, la cible arrive ${atteinte}.`,
      action: o.rythmeRequis === null ? null : `Viser environ ${nombre(Math.round(o.rythmeRequis * 7))} nouveaux abonnés par semaine.`,
      preuves,
    };
  }
  return {
    ...base,
    etat: 'succes',
    constat: `Au rythme hors pics, l’objectif reste atteignable à temps. Il reste ${nombre(o.restant)} abonnés.`,
    action: 'Garder le rythme et vérifier chaque semaine.',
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
    mission: 'Compare les formats sur les réactions et commentaires moyens.',
  };
  const mesures = d.formats
    .flatMap((f): { format: string; publications: number; score: number }[] =>
      f.scoreMoyen === null || f.publications === 0
        ? []
        : [{ format: f.format, publications: f.publications, score: f.scoreMoyen }],
    )
    .sort((a, b) => b.score - a.score);
  const meilleur = mesures[0];
  if (!meilleur) {
    return {
      ...base,
      etat: 'indisponible',
      constat: 'Aucun format avec un engagement mesurable.',
      action: 'Vérifier que la source renvoie les réactions et les commentaires.',
      preuves: [],
    };
  }
  const plusFaible = mesures.length > 1 ? mesures[mesures.length - 1] : undefined;
  const preuves = mesures.slice(0, 3).map((f) => ({
    libelle: `« ${f.format} »`,
    valeur: `${decimal(f.score)} en moyenne · ${nombre(f.publications)} pub.`,
  }));
  if (meilleur.publications < 5) {
    return {
      ...base,
      etat: 'attention',
      constat: `« ${meilleur.format} » semble en tête, mais l’échantillon est trop petit (${nombre(meilleur.publications)} publication(s)).`,
      action: 'Publier quelques contenus de plus dans chaque format avant de trancher.',
      preuves,
    };
  }
  const comparaison =
    plusFaible && plusFaible.format !== meilleur.format
      ? ` Le plus faible : « ${plusFaible.format} », ${decimal(plusFaible.score)} en moyenne.`
      : '';
  return {
    ...base,
    etat: 'succes',
    constat: `« ${meilleur.format} » mène avec ${decimal(meilleur.score)} réactions et commentaires en moyenne.${comparaison}`,
    action: `Programmer davantage de « ${meilleur.format} », puis comparer après deux semaines.`,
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
    constat: `Les créneaux les plus efficaces : ${meilleurs.map(libelleCreneau).join(', ')}.`,
    action: 'Réserver ces créneaux aux publications importantes : lancement, appel à l’action, sujet fort.',
    preuves: meilleurs.map((c) => ({
      libelle: libelleCreneau(c),
      valeur: c.scoreMoyen === null ? INDISPO : `${decimal(c.scoreMoyen)} en moyenne · ${nombre(c.publications)} pub.`,
    })),
  };
}
