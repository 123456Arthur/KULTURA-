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
  /** Formats à moins de 20 % du meilleur (écart trop faible pour les départager) : ils comptent tous comme le meilleur. */
  formatsEnTete?: string[];
  /** Reels prévus au Programme de la semaine : une vidéo fait alors partie du plan, même si sa médiane est plus basse. */
  reelsAuProgramme?: number;
};

export type Brouillon = {
  texte: string;
  format?: string | null;
  creneau?: Creneau | null;
};

export type IdPlan = 'abonnes' | 'regularite' | 'creneaux' | 'format';
export type EtatPlan = 'ok' | 'a_faire' | 'indisponible' | 'a_completer';

export type EntreePlan = { id: IdPlan; titre: string; detail: string; etat: EtatPlan };

export type DonneesPlan = {
  objectif: {
    actuel: number | null;
    restant: number | null;
    rythmeRequis: number | null;
    rythmeHorsPic: number | null;
    enRetard: boolean | null;
    dateCible: string | null;
    /** Définition unique du rythme (serveur, rythme.ts) : abonnés nets par mois, requis et gagnés ces 30 derniers jours. */
    requisParMois?: number | null;
    observeParMois?: number | null;
    rythmeTenu?: number | null;
    /** Abonnés à gagner cette semaine au rythme régulier : le même chiffre que le Programme et le Débrief. */
    objectifSemaine?: number | null;
    /** Verdict de Cap 2027 et abonnés projetés à l'échéance (rythme des 30 derniers jours). */
    verdict?: 'atteint' | 'en_avance' | 'dans_le_rythme' | 'a_accelerer' | 'en_retard' | 'a_completer' | null;
    projection?: number | null;
    cible?: number | null;
    joursRestants?: number | null;
  };
  meilleursCreneaux: Creneau[];
  formats: { format: string; publications: number }[];
  publicationsParJour: { jour: string; publications: number }[];
  /** Le programme de la semaine : ses heures et son mélange de formats font foi pour le Coach. */
  programme?: ResumeProgramme | null;
};

export type ResumeProgramme = { total: number; reels: number; albums: number; photos: number; heures: number[]; heuresSeDetachent?: boolean | null; abonnesSemaine: number | null };

// Appels à l’action reconnus (français, malgache, anglais simples). « comment » seul (= how) n’en est pas un.
// C’est une heuristique : elle peut manquer des cas.
const APPELS =
  /(commentez|commentaire|partagez|partager|dites|écrivez|ecrivez|cliquez|inscrivez|mentionnez|tagguez|identifiez|donnez votre avis|participez|suivez|abonnez|réagissez|envoyez|zarao|ataovy\s+partage|lazao|manorata|hevitrao|valio|araho|tsindrio|mariho|aza\s+adino|share|follow)/i;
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
      obtenu: (contexte.formatsEnTete ?? formats.slice(0, 1)).includes(brouillon.format)
        || ((contexte.reelsAuProgramme ?? 0) > 0 && /vid[ée]o|reel/i.test(brouillon.format)) ? 15 : 8,
      conseil: (contexte.reelsAuProgramme ?? 0) > 0 && /vid[ée]o|reel/i.test(brouillon.format)
        ? `Vidéo : ${contexte.reelsAuProgramme} Reels sont prévus au Programme de cette semaine (pour toucher des non-abonnés).`
        : (contexte.formatsEnTete ?? []).length > 1
        ? `Les formats qui fonctionnent le mieux sur cette page, à moins de 20 % d’écart : ${(contexte.formatsEnTete ?? []).map((f) => `« ${f} »`).join(', ')}.`
        : `Le format qui fonctionne le mieux sur cette page est « ${formats[0] ?? ''} ».`,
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
      conseil: conseilCreneaux(meilleurs),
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
      titre: 'Abonnés : À compléter',
      detail: 'Pas encore de relevé d’abonnés pour cette page.',
      etat: 'a_completer',
    });
  } else if (o.restant === 0) {
    plan.push({
      id: 'abonnes',
      titre: 'Objectif atteint',
      detail: 'Consolidez la croissance en gardant le rythme des publications qui marchent.',
      etat: 'ok',
    });
  } else if (o.rythmeRequis === null) {
    const echeancePassee = o.cible != null && o.dateCible !== null && o.joursRestants != null && o.joursRestants <= 0;
    plan.push({
      id: 'abonnes',
      titre: echeancePassee ? 'Échéance passée' : 'Rythme nécessaire : À compléter',
      detail: echeancePassee
        ? 'La date de fin est passée sans atteindre la cible : fixez une nouvelle échéance dans les réglages de la page.'
        : 'Il faut une cible et une date de fin pour calculer le rythme.',
      etat: echeancePassee ? 'a_faire' : 'a_completer',
    });
  } else {
    // Même objectif de la semaine que le Programme et le Débrief (rythme régulier jusqu'à la cible).
    const semaine = o.objectifSemaine ?? null;
    const titreObjectif = (verbe: string) => (semaine === null ? 'Objectif de la semaine : À compléter' : `${verbe} +${nombre(semaine)} abonnés cette semaine`);
    const rythme = phraseRythmeWeb(o);
    const verdict = o.verdict ?? null;
    if (verdict === 'en_retard' || verdict === 'a_accelerer' || (verdict === null && o.enRetard === true)) {
      plan.push({
        id: 'abonnes',
        titre: titreObjectif('Viser'),
        detail: `${verdict === 'a_accelerer' ? 'Rythme à accélérer' : 'En retard sur le rythme'}. ${rythme}`,
        etat: 'a_faire',
      });
    } else if (verdict === 'dans_le_rythme' || verdict === 'en_avance' || (verdict === null && o.enRetard === false)) {
      const juste = o.projection != null && o.cible != null && o.projection < o.cible;
      plan.push({
        id: 'abonnes',
        titre: titreObjectif('Garder le cap :'),
        detail: juste
          ? `Dans le rythme, de justesse : à ce rythme, ${nombre(o.projection as number)} abonnés à l’échéance, ${nombre((o.cible as number) - (o.projection as number))} de moins que la cible. ${rythme}`
          : `${verdict === 'en_avance' ? 'En avance sur le rythme' : 'Dans le rythme'}. ${rythme}`,
        etat: juste ? 'a_faire' : 'ok',
      });
    } else {
      plan.push({
        id: 'abonnes',
        titre: titreObjectif('Viser'),
        detail: 'Rythme des 30 derniers jours non mesurable pour l’instant : il faut au moins 14 jours de relevés.',
        etat: 'a_completer',
      });
    }
  }

  // 2. Régularité sur les sept derniers jours
  const sept = d.publicationsParJour.slice(-7);
  if (sept.length === 0) {
    plan.push({
      id: 'regularite',
      titre: 'Régularité : À compléter',
      detail: 'Pas encore de publications sur la période.',
      etat: 'a_completer',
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

  // 3. Créneaux : ceux du Programme de la semaine (les tranches de 3 h les plus fortes de la page, 90 jours).
  if (d.programme && d.programme.heures.length > 0) {
    plan.push({
      id: 'creneaux',
      titre: `Publier vers ${d.programme.heures.map((h) => `${h} h`).join(', ')}`,
      detail: d.programme.heuresSeDetachent === false
        ? 'Les heures du Programme de la semaine : aucune tranche de 3 h ne fait 20 % de réactions de plus qu’une autre (90 jours) ; ce sont les heures où la page publie le plus. Gardez-les régulières.'
        : 'Les heures du Programme de la semaine : les tranches de 3 h qui font le plus de réactions et de commentaires sur cette page (90 jours, au moins 8 publications mesurées chacune).',
      etat: 'a_faire',
    });
  } else if (d.meilleursCreneaux.length === 0) {
    plan.push({
      id: 'creneaux',
      titre: 'Créneaux : À compléter',
      detail: 'Il faut au moins 3 publications sur un même créneau pour le classer.',
      etat: 'a_completer',
    });
  } else {
    plan.push({
      id: 'creneaux',
      titre: `Programmer sur ${d.meilleursCreneaux.slice(0, 3).map(libelleCreneau).join(', ')}`,
      detail: 'Réservez ces créneaux aux publications importantes : lancement, appel à l’action, sujet fort.',
      etat: 'a_faire',
    });
  }

  // 4. Formats : le mélange du Programme de la semaine, calculé sur les médianes de la page.
  if (d.programme && d.programme.total > 0) {
    const p = d.programme;
    const partie = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;
    plan.push({
      id: 'format',
      titre: `Cette semaine : ${partie(p.reels, 'Reel', 'Reels')}, ${partie(p.albums, 'album', 'albums')}, ${partie(p.photos, 'photo', 'photos')}`,
      detail: `Le mélange du Programme (${partie(p.total, 'publication', 'publications')}) : les Reels en test pendant 4 semaines, les albums et les photos selon ce qui marche sur cette page.`,
      etat: 'a_faire',
    });
    return plan;
  }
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
          etat: 'a_completer',
        },
  );

  return plan;
}

const signeAbonnes = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${nombre(Math.round(Math.abs(v)))}`;

/** La phrase du rythme, avec les mêmes mots que les alertes et les rapports du serveur. */
export function phraseRythmeWeb(o: { requisParMois?: number | null; observeParMois?: number | null; rythmeTenu?: number | null }): string {
  const requis = o.requisParMois ?? null;
  const observe = o.observeParMois ?? null;
  if (requis === null) return 'Rythme requis : À compléter (cible, échéance ou abonnés manquants, ou échéance passée).';
  if (observe === null) return `Rythme requis : ${signeAbonnes(requis)} abonnés par mois. Rythme des 30 derniers jours : À compléter (au moins 14 jours de relevés).`;
  const tenu = o.rythmeTenu !== undefined && o.rythmeTenu !== null ? ` (${Math.round(o.rythmeTenu * 100)} % du rythme requis)` : '';
  return `Rythme des 30 derniers jours : ${signeAbonnes(observe)} abonnés par mois, contre ${signeAbonnes(requis)} requis${tenu}.`;
}

/** Les mêmes heures chaque jour (celles du Programme) se disent en heures ; sinon, la liste des créneaux. */
function conseilCreneaux(meilleurs: Creneau[]): string {
  const heures = [...new Set(meilleurs.map((m) => m.heure))].sort((a, b) => a - b);
  const chaqueJour = heures.every((h) => new Set(meilleurs.filter((m) => m.heure === h).map((m) => m.jour)).size === 7);
  return chaqueJour
    ? `Les heures du Programme de la semaine : ${heures.map((h) => `${h} h`).join(', ')}, chaque jour.`
    : `Les créneaux les plus efficaces de la page : ${meilleurs.map(libelleCreneau).join(', ')}.`;
}
