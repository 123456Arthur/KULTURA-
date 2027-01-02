// Rapport automatique d’une page : assemble les mesures déjà calculées (panneau Expert, note sur 100, alertes, idées,
// veille du domaine) et produit des recommandations explicables. Aucune valeur n’est inventée : une donnée absente
// reste « À compléter ». Fonctions pures, testées sans base de données.
import type { analyserPage } from './analyse';
import { decimalFr, nombreFr, phraseProjection, phraseRythme } from './analyse';
import { MOTS_VERDICT } from './rythme';
import type { ScoreResultat } from './calculs';

type AnalysePage = ReturnType<typeof analyserPage>;

export interface EntreeRapport {
  genereLe: Date;
  nomPage: string;
  code: string;
  domaine: string | null;
  statut: string;
  analyse: AnalysePage;
  cible: number | null;
  dateCible: string | null;
  /** Abonnés au départ du suivi (réglages de la page) : la progression se mesure depuis ce point. */
  depart?: number | null;
  /** Heures du Programme de la semaine, avec leur preuve (tranche, médiane, nombre de publications). */
  programme?: { lundi: string; heures: number[]; preuves: { heure: number; preuve: string | null }[]; heuresSeDetachent?: boolean | null } | null;
  /** Note sur 100 calculée comme sur le tableau de bord global (30 derniers jours). Null si aucune donnée. */
  note: ScoreResultat | null;
  periode: { debut: string; fin: string };
  /** Dernière publication connue : sert à mesurer le silence de la page. */
  derniereLe: Date | null;
  /** Publications ayant une mesure finale (Meta a répondu pour au moins une mesure). */
  publicationsMesurees: number;
  alertes: { type: string; message: string; solution: string; created_at: Date }[];
  idees: { titre: string; statut: string; origine: string; objectif: string | null; source_lien: string | null }[];
  concurrents: { nom: string; url: string | null; notes: string | null }[];
}

export interface Recommandation {
  priorite: 'haute' | 'moyenne' | 'basse';
  titre: string;
  action: string;
}

const FUSEAU = 'Indian/Antananarivo';
const JOUR_MS = 86_400_000;
const pct = (v: number): string => `${decimalFr(v)} %`;
/** Accord au pluriel sans « (s) ». */
const plur = (n: number, un: string, plusieurs = `${un}s`): string => (n > 1 ? plusieurs : un);

/** Nombre de jours entiers depuis une date, à Madagascar (0 si aujourd’hui). */
export function joursDepuis(date: Date, maintenant: Date): number {
  const jour = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: FUSEAU, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const a = new Date(`${jour(date)}T00:00:00Z`).getTime();
  const b = new Date(`${jour(maintenant)}T00:00:00Z`).getTime();
  return Math.max(0, Math.round((b - a) / JOUR_MS));
}

/** Recommandations classées par priorité. Chaque règle ne se déclenche que si la donnée qui la fonde existe. */
export function recommandationsRapport(e: EntreeRapport): Recommandation[] {
  const reco: Recommandation[] = [];
  const { objectif } = e.analyse;

  const hebdo = objectif.objectifSemaine;
  if (objectif.verdict === 'en_retard' || objectif.verdict === 'a_accelerer') {
    reco.push({
      priorite: objectif.verdict === 'en_retard' ? 'haute' : 'moyenne',
      titre: MOTS_VERDICT[objectif.verdict],
      action: `${phraseRythme(objectif)} ${phraseProjection(objectif)}${hebdo !== null ? ` Objectif de la semaine : +${nombreFr(hebdo)} abonnés.` : ''} Suivez le Programme de la semaine.`.replace(/\s+/g, ' ').trim(),
    });
  } else if (objectif.verdict === 'dans_le_rythme' || objectif.verdict === 'en_avance') {
    reco.push({
      priorite: 'basse',
      titre: MOTS_VERDICT[objectif.verdict] + (objectif.rythmeTenu !== null && objectif.rythmeTenu < 1 ? ', de justesse' : ''),
      action: `${phraseRythme(objectif)} ${phraseProjection(objectif)} Gardez ce qui marche et surveillez la courbe chaque semaine.`.replace(/\s+/g, ' ').trim(),
    });
  }

  if (e.derniereLe) {
    const silence = joursDepuis(e.derniereLe, e.genereLe);
    if (silence >= 3) {
      reco.push({
        priorite: silence >= 7 ? 'haute' : 'moyenne',
        titre: 'Reprendre le rythme de publication',
        action: `Aucune publication depuis ${nombreFr(silence)} jour(s). Planifiez au moins deux publications par semaine dans le meilleur créneau.`,
      });
    }
  } else {
    reco.push({ priorite: 'moyenne', titre: 'Dernière publication à compléter', action: 'Aucune publication enregistrée pour cette page.' });
  }

  // Formats comparés comme au Programme : médianes, au moins 8 publications, écart d'au moins 20 % avec le suivant.
  const formats = e.analyse.formats.filter((f) => f.publications >= 8 && f.scoreMedian !== null);
  if (formats.length >= 2) {
    const meilleur = formats[0];
    const second = formats[1];
    if (meilleur && second && meilleur.scoreMedian !== null && second.scoreMedian !== null && meilleur.scoreMedian >= 1.2 * second.scoreMedian) {
      reco.push({
        priorite: 'moyenne',
        titre: `Le format « ${meilleur.format} » mène`,
        action: `Médiane de ${decimalFr(meilleur.scoreMedian, 1)} réactions et commentaires sur ${nombreFr(meilleur.publications)} publications, contre ${decimalFr(second.scoreMedian, 1)} pour « ${second.format} ». Le Programme de la semaine en tient compte.`,
      });
    }
  }

  // Les heures à suivre sont celles du Programme de la semaine (tranches de 3 h, médianes, 8 publications par tranche).
  if (e.programme && e.programme.heures.length > 0) {
    reco.push({
      priorite: 'basse',
      titre: 'Heures de publication',
      action: e.programme.heuresSeDetachent === false
        ? `Publiez aux heures du Programme de la semaine : ${e.programme.heures.map((h) => `${h} h`).join(', ')}. Aucune tranche de 3 h ne fait 20 % de réactions de plus qu’une autre sur 90 jours : ce sont les heures où la page publie le plus, gardez-les régulières ; le sujet compte davantage que l’heure.`
        : `Publiez aux heures du Programme de la semaine : ${e.programme.heures.map((h) => `${h} h`).join(', ')}. La première tranche fait au moins 20 % de réactions de plus que les autres (90 jours, au moins 8 publications chacune) ; le détail est plus bas.`,
    });
  }

  const { qualite } = e.analyse;
  if (qualite.publications > 0 && qualite.partagesConnus < qualite.publications) {
    reco.push({
      priorite: 'basse',
      titre: 'Partages partiellement connus',
      action: `Les partages sont connus pour ${nombreFr(qualite.partagesConnus)} ${plur(qualite.partagesConnus, 'publication')} sur ${nombreFr(qualite.publications)}. Les autres restent « Donnée indisponible » : Meta ne les fournit pas toujours. Rien à faire de votre côté.`,
    });
  }
  if (qualite.videos > 0 && qualite.videosAvecVues === 0) {
    reco.push({ priorite: 'basse', titre: 'Vues des vidéos indisponibles', action: 'Meta ne renvoie pas les vues de ces vidéos. Le taux d’engagement reste calculé sur les réactions, commentaires et partages.' });
  }

  if (e.analyse.percees.length > 0) {
    reco.push({
      priorite: 'moyenne',
      titre: 'Jours de gain exceptionnel',
      action: `${nombreFr(e.analyse.percees.length)} ${plur(e.analyse.percees.length, 'jour')} de forte progression d’abonnés (détail dans « Analyse et conseils »). Ouvrez la publication citée pour chacun dans « Pourquoi ça a percé » : reprenez son format et son heure, pas un sujet d’actualité déjà passé.`,
    });
  }

  if (e.alertes.length > 0) {
    reco.push({ priorite: 'moyenne', titre: `${nombreFr(e.alertes.length)} ${plur(e.alertes.length, 'alerte ouverte', 'alertes ouvertes')}`, action: 'Traitez-les dans la page Alertes : chacune indique la solution à appliquer.' });
  }

  if (e.concurrents.length < 2) {
    reco.push({
      priorite: 'basse',
      titre: 'Veille à renforcer',
      action: e.domaine
        ? `${e.concurrents.length === 0 ? 'Aucun concurrent suivi' : `${nombreFr(e.concurrents.length)} ${plur(e.concurrents.length, 'concurrent suivi', 'concurrents suivis')}`} dans « ${e.domaine} ». Suivez-en au moins deux dans la Veille.`
        : 'Domaine à compléter : la veille ne peut pas être rattachée à cette page.',
    });
  }

  if (e.note?.partiel) {
    reco.push({ priorite: 'basse', titre: 'Note partielle', action: 'Certaines composantes de la note n’ont pas de donnée : elle est calculée sur les seules composantes disponibles.' });
  }

  const ordre = { haute: 0, moyenne: 1, basse: 2 } as const;
  return reco.sort((a, b) => ordre[a.priorite] - ordre[b.priorite]);
}

/** Assemble le rapport complet, prêt à être affiché ou imprimé. */
export function construireRapport(e: EntreeRapport) {
  const { objectif, top, formats, creneaux, percees, qualite, insights } = e.analyse;
  return {
    genere_le: e.genereLe.toISOString(),
    page: { nom: e.nomPage, code: e.code, domaine: e.domaine, statut: e.statut, cible: e.cible, date_cible: e.dateCible },
    periode: e.periode,
    note: e.note
      ? { score: e.note.score, partiel: e.note.partiel, forts: e.note.forts, faibles: e.note.faibles }
      : { score: null, partiel: true, forts: [], faibles: [] },
    synthese: {
      abonnes: objectif.actuel,
      cible: objectif.cible,
      progression: objectif.progression,
      restant: objectif.restant,
      // Depuis le départ du suivi : abonnés gagnés / abonnés à gagner au départ (Tsidika : 51 000 → 76 500).
      depart: e.depart ?? null,
      progression_depart: e.depart != null && objectif.actuel !== null && objectif.cible !== null && objectif.cible > e.depart
        ? (objectif.actuel - e.depart) / (objectif.cible - e.depart) : null,
      projection: objectif.projection,
      objectif_semaine: objectif.objectifSemaine,
      rythme_observe: objectif.rythmeObserve,
      rythme_hors_pics: objectif.rythmeHorsPic,
      rythme_requis: objectif.rythmeRequis,
      jours_restants: objectif.joursRestants,
      en_retard: objectif.enRetard,
      verdict: objectif.verdict,
      rythme_tenu: objectif.rythmeTenu,
      abonnes_requis_par_mois: objectif.requisParMois,
      abonnes_gagnes_par_mois: objectif.observeParMois,
      publications: qualite.publications,
      publications_mesurees: e.publicationsMesurees,
      derniere_publication: e.derniereLe ? e.derniereLe.toISOString() : null,
    },
    recommandations: recommandationsRapport(e),
    meilleures_publications: top.slice(0, 5).map((t) => ({
      rang: t.rang,
      texte: t.publication.texte,
      format: t.publication.format,
      publiee_le: t.publication.publieeAt,
      lien: t.publication.lien,
      score: t.score,
      raisons: t.raisons,
    })),
    formats: formats.map((f) => ({ format: f.format, publications: f.publications, score_moyen: f.scoreMoyen, score_median: f.scoreMedian })),
    meilleurs_creneaux: creneaux.meilleurs.map((c) => ({ jour: c.jour, heure: c.heure, publications: c.publications, score_moyen: c.scoreMoyen })),
    heures_programme: e.programme ? { lundi: e.programme.lundi, heures: e.programme.preuves } : null,
    jours_de_percee: percees.map((p) => ({ jour: p.jour, gain: p.gain, publications_ce_jour: p.publicationsCeJour })),
    qualite_des_donnees: {
      publications: qualite.publications,
      avec_photo: qualite.avecPhoto,
      partages_connus: qualite.partagesConnus,
      impressions_connues: qualite.impressionsConnues,
      vues_connues: qualite.vuesConnues,
      videos: qualite.videos,
      videos_avec_vues: qualite.videosAvecVues,
    },
    conseils: insights,
    alertes: e.alertes,
    idees: e.idees,
    veille: e.concurrents,
  };
}
