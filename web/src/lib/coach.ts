// Coach de publication : règles lisibles, sans IA générative.
// Chaque critère dit ce qui manque. Une information inconnue (aucun format, aucun créneau connu)
// ne compte pas : elle n’est jamais remplacée par 0.

export type IdCritere = 'longueur' | 'accroche' | 'appel' | 'question' | 'aeration' | 'format' | 'creneau';

export type Critere = {
  id: IdCritere;
  libelle: string;
  points: number;
  obtenu: number;
  conseil: string;
};

export type Evaluation = {
  /** Note sur 100 calculée sur les critères applicables ; null tant qu’il n’y a rien à évaluer. */
  note: number | null;
  obtenu: number;
  possible: number;
  criteres: Critere[];
  caracteres: number;
  lignes: number;
  emojis: number;
  motsCles: number;
  avertissements: string[];
};

export type Creneau = { jour: string; heure: number };

export type ContexteCoach = {
  /** Créneaux les plus efficaces de la page, du meilleur au moins bon. */
  meilleursCreneaux?: Creneau[];
  /** Formats de la page, du plus efficace au moins efficace. */
  formats?: string[];
};

export type Brouillon = {
  texte: string;
  format?: string | null;
  creneau?: Creneau | null;
};

export type IdPlan = 'abonnes' | 'regularite' | 'creneaux' | 'format';
export type EtatPlan = 'ok' | 'a_faire' | 'indisponible';

export type EntreePlan = { id: IdPlan; titre: string; detail: string; etat: EtatPlan };

export type DonneesPlan = {
  objectif: {
    actuel: number | null;
    restant: number | null;
    rythmeRequis: number | null;
    rythmeHorsPic: number | null;
    enRetard: boolean | null;
    dateCible: string | null;
  };
  meilleursCreneaux: Creneau[];
  formats: { format: string; publications: number }[];
  publicationsParJour: { jour: string; publications: number }[];
};

// Appels à l’action reconnus (français et anglais simples). C’est une heuristique : elle peut manquer des cas.
const APPELS =
  /(commentez|commentaire|partagez|partager|dites|écrivez|ecrivez|cliquez|inscrivez|mentionnez|tagguez|donnez votre avis|participez|suivez|abonnez|réagissez|envoyez|comment|share|follow)/i;
const EMOJI = /\p{Extended_Pictographic}/gu;
const MOTS_CLES = /#[\p{L}\p{N}_]+/gu;

const capitaliser = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const nombre = (n: number) => new Intl.NumberFormat('fr-FR').format(n);
const decimal = (n: number) => n.toFixed(1).replace('.', ',');

/** « Lundi 19 h » : libellé lisible d’un créneau. */
export function libelleCreneau(c: Creneau): string {
  return `${capitaliser(c.jour)} ${c.heure} h`;
}

/** Vrai si le texte contient un appel à l’action reconnu. */
export function contientAppelAction(texte: string): boolean {
  return APPELS.test(texte);
}

/** Note un brouillon sur 100 selon des critères explicites. */
export function evaluerBrouillon(brouillon: Brouillon, contexte: ContexteCoach = {}): Evaluation {
  const propre = brouillon.texte.replace(/\r\n/g, '\n').trim();
  const caracteres = propre.length;
  const lignesListe = propre.split('\n').filter((l) => l.trim() !== '');
  const lignes = lignesListe.length;
  const premiere = (lignesListe[0] ?? '').trim();
  const emojis = (propre.match(EMOJI) ?? []).length;
  const motsCles = (propre.match(MOTS_CLES) ?? []).length;

  const avertissements: string[] = [];
  if (emojis > 5) avertissements.push(`${emojis} emojis : gardez-en un à trois pour rester lisible.`);
  if (motsCles > 3) avertissements.push(`${motsCles} mots-clés : trois suffisent largement.`);

  if (caracteres === 0) {
    return { note: null, obtenu: 0, possible: 0, criteres: [], caracteres, lignes, emojis, motsCles, avertissements };
  }

  const criteres: Critere[] = [
    {
      id: 'longueur',
      libelle: 'Longueur',
      points: 20,
      obtenu: caracteres >= 100 && caracteres <= 600 ? 20 : caracteres >= 40 && caracteres <= 900 ? 10 : 0,
      conseil: 'Visez 100 à 600 caractères : assez pour donner une information, pas assez pour lasser.',
    },
    {
      id: 'accroche',
      libelle: 'Première ligne',
      points: 15,
      obtenu: premiere.length <= 90 ? 15 : premiere.length <= 140 ? 8 : 0,
      conseil: 'La première ligne reste visible seule dans le fil. Gardez-la sous 90 caractères, et rendez-la concrète.',
    },
    {
      id: 'appel',
      libelle: 'Appel à l’action',
      points: 15,
      obtenu: contientAppelAction(propre) ? 15 : 0,
      conseil: 'Terminez par une action simple : commenter, partager, dire ce que vous en pensez.',
    },
    {
      id: 'question',
      libelle: 'Question au public',
      points: 10,
      obtenu: propre.includes('?') ? 10 : 0,
      conseil: 'Une question directe invite à répondre et fait monter les commentaires.',
    },
    {
      id: 'aeration',
      libelle: 'Aération',
      points: 10,
      obtenu: lignes >= 2 || caracteres <= 200 ? 10 : 0,
      conseil: 'Sautez une ligne entre les idées : le texte se lit plus facilement sur téléphone.',
    },
  ];

  // Format : compté seulement si le format choisi est connu de la page.
  const formats = contexte.formats ?? [];
  if (brouillon.format && formats.includes(brouillon.format)) {
    criteres.push({
      id: 'format',
      libelle: 'Format',
      points: 15,
      obtenu: formats[0] === brouillon.format ? 15 : 8,
      conseil: `Le format qui fonctionne le mieux sur cette page est « ${formats[0] ?? ''} ».`,
    });
  }

  // Créneau : compté seulement si la page a des meilleurs créneaux connus.
  const meilleurs = contexte.meilleursCreneaux ?? [];
  if (brouillon.creneau && meilleurs.length > 0) {
    const { jour, heure } = brouillon.creneau;
    const dansLeTop = meilleurs.some((m) => m.jour === jour && m.heure === heure);
    criteres.push({
      id: 'creneau',
      libelle: 'Moment de publication',
      points: 15,
      obtenu: dansLeTop ? 15 : 0,
      conseil: `Les créneaux les plus efficaces de la page : ${meilleurs.map(libelleCreneau).join(', ')}.`,
    });
  }

  const possible = criteres.reduce((somme, c) => somme + c.points, 0);
  const obtenu = criteres.reduce((somme, c) => somme + c.obtenu, 0);
  return {
    note: Math.round((obtenu / possible) * 100),
    obtenu,
    possible,
    criteres,
    caracteres,
    lignes,
    emojis,
    motsCles,
    avertissements,
  };
}

/** Plan de la semaine : quatre points, chacun calculé à partir des chiffres réels de la page. */
export function planDeLaSemaine(d: DonneesPlan): EntreePlan[] {
  const o = d.objectif;
  const plan: EntreePlan[] = [];

  // 1. Croissance
  if (o.actuel === null) {
    plan.push({
      id: 'abonnes',
      titre: 'Abonnés : Donnée indisponible',
      detail: 'Pas encore de relevé d’abonnés pour cette page.',
      etat: 'indisponible',
    });
  } else if (o.restant === 0) {
    plan.push({
      id: 'abonnes',
      titre: 'Objectif atteint',
      detail: 'Consolidez la croissance en gardant le rythme des publications qui marchent.',
      etat: 'ok',
    });
  } else if (o.rythmeRequis === null) {
    plan.push({
      id: 'abonnes',
      titre: 'Rythme nécessaire : À compléter',
      detail: 'Il faut une cible et une date de fin pour calculer le rythme.',
      etat: 'indisponible',
    });
  } else {
    const parSemaine = nombre(Math.round(o.rythmeRequis * 7));
    if (o.enRetard === true) {
      plan.push({
        id: 'abonnes',
        titre: `Viser environ ${parSemaine} abonnés cette semaine`,
        detail: `Au rythme hors pics, l’objectif est en retard. Rythme nécessaire : ${decimal(o.rythmeRequis)} abonnés par jour.`,
        etat: 'a_faire',
      });
    } else if (o.enRetard === false) {
      plan.push({
        id: 'abonnes',
        titre: `Garder environ ${parSemaine} abonnés par semaine`,
        detail: 'Au rythme actuel, l’objectif reste atteignable à temps.',
        etat: 'ok',
      });
    } else {
      plan.push({
        id: 'abonnes',
        titre: `Viser environ ${parSemaine} abonnés cette semaine`,
        detail: 'Rythme hors pics non mesurable pour l’instant.',
        etat: 'indisponible',
      });
    }
  }

  // 2. Régularité sur les sept derniers jours
  const sept = d.publicationsParJour.slice(-7);
  if (sept.length === 0) {
    plan.push({
      id: 'regularite',
      titre: 'Régularité : Donnée indisponible',
      detail: 'Pas encore de publications sur la période.',
      etat: 'indisponible',
    });
  } else {
    const jours = sept.filter((j) => j.publications > 0).length;
    plan.push({
      id: 'regularite',
      titre: `${jours} ${jours === 1 ? 'jour' : 'jours'} sur ${sept.length} avec une publication`,
      detail: 'Visez au moins une publication par jour : la régularité entretient la portée.',
      etat: jours === sept.length ? 'ok' : 'a_faire',
    });
  }

  // 3. Créneaux les plus efficaces
  if (d.meilleursCreneaux.length === 0) {
    plan.push({
      id: 'creneaux',
      titre: 'Créneaux : À compléter',
      detail: 'Il faut au moins 3 publications sur un même créneau pour le classer.',
      etat: 'indisponible',
    });
  } else {
    plan.push({
      id: 'creneaux',
      titre: `Programmer sur ${d.meilleursCreneaux.slice(0, 3).map(libelleCreneau).join(', ')}`,
      detail: 'Réservez ces créneaux aux publications importantes : lancement, appel à l’action, sujet fort.',
      etat: 'a_faire',
    });
  }

  // 4. Format le plus efficace
  const meilleurFormat = d.formats[0];
  plan.push(
    meilleurFormat
      ? {
          id: 'format',
          titre: `Privilégier « ${meilleurFormat.format} »`,
          detail: 'Le format qui rapporte le plus d’engagement sur cette page.',
          etat: 'a_faire',
        }
      : {
          id: 'format',
          titre: 'Format : À compléter',
          detail: 'Pas encore de format avec un engagement mesurable.',
          etat: 'indisponible',
        },
  );

  return plan;
}
