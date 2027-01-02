// Forme de la réponse de /api/pages/:code/expert (voir src/lib/analyse.ts).
// Les écrans de pilotage s’appuient sur ce type ; tout champ absent doit s’afficher « Donnée indisponible ».

export type PubExpert = {
  id: string;
  publieeAt: string;
  jour: string;
  heure: number;
  jourSemaine: number;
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

export type ObjectifExpert = {
  actuel: number | null;
  cible: number | null;
  dateCible: string | null;
  aujourdHui: string;
  restant: number | null;
  progression: number | null;
  joursRestants: number | null;
  rythmeRequis: number | null;
  rythmeObserve: number | null;
  rythmeHorsPic: number | null;
  seuilPercee: number;
  dateAtteinteObservee: string | null;
  dateAtteinteHorsPic: string | null;
  enRetard: boolean | null;
  /** Définition unique du rythme (serveur, rythme.ts), la même que Cap 2027 et le tableau de bord. */
  verdict?: 'atteint' | 'en_avance' | 'dans_le_rythme' | 'a_accelerer' | 'en_retard' | 'a_completer';
  /** Abonnés à l'échéance au rythme des 30 derniers jours (en ligne droite). */
  projection?: number | null;
  requisParMois?: number | null;
  observeParMois?: number | null;
  rythmeTenu?: number | null;
  dateAtteinteRythme?: string | null;
  objectifSemaine?: number | null;
};

/** Résumé du programme de la semaine en cours (heures, formats, objectif) : il fait foi pour le Coach et les agents. */
export type ResumeProgrammeExpert = { lundi: string; total: number; reels: number; albums: number; photos: number; heures: number[]; heuresSeDetachent?: boolean | null; abonnesSemaine: number | null };

export type Insight = {
  niveau: 'succes' | 'attention' | 'alerte' | 'percee' | 'info';
  titre: string;
  detail: string;
  action?: string;
};

export type ExpertDonnees = {
  page: { nom: string; code: string; cible: number; dateCible: string | null };
  programme?: ResumeProgrammeExpert | null;
  objectif: ObjectifExpert;
  percees: {
    jour: string;
    gain: number;
    meilleure: { publication: PubExpert; score: number | null } | null;
    publicationsCeJour: number;
  }[];
  formats: {
    format: string;
    publications: number;
    scoreMoyen: number | null;
    scoreMedian: number | null;
    partagesMoyen: number | null;
    impressionsMoyen: number | null;
  }[];
  creneaux: {
    heatmap: { jour: string; heure: number; publications: number; scoreMoyen: number | null }[][];
    meilleurs: { jour: string; heure: number; publications: number; scoreMoyen: number | null }[];
  };
  series: {
    publicationsParJour: { jour: string; publications: number; scoreTotal: number }[];
    abonnes: { jour: string; abonnes: number }[];
    seuilPercee: number;
  };
  top: { rang: number; publication: PubExpert; score: number; raisons: string[] }[];
  insights: Insight[];
  qualite: {
    publications: number;
    avecPhoto: number;
    partagesConnus: number;
    impressionsConnues: number;
    videos: number;
    videosAvecVues: number;
  };
};
