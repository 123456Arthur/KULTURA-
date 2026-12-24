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
};

export type Insight = {
  niveau: 'succes' | 'attention' | 'alerte' | 'percee' | 'info';
  titre: string;
  detail: string;
  action?: string;
};

export type ExpertDonnees = {
  page: { nom: string; code: string; cible: number; dateCible: string | null };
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
