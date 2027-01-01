// Analyse d’un concurrent à partir des publications saisies à la main. Aucun verdict sans comparaison fiable :
// une piste n’apparaît que si notre propre page a une comparaison chiffrée sur le même trait. Sinon : « À compléter ».
import {
  MIN_POUR_COMPARER,
  TRAIT_VIDEO,
  TRAITS_ACCROCHE,
  TRAITS_LEGENDE,
  type AtelierDonnees,
  type Comparaison,
  type PublicationAtelier,
} from './atelier';
import { tauxConcurrent } from './veille';

/** Écart d’engagement médian, en pourcentage, à partir duquel un trait devient une piste. */
export const SEUIL_PISTE_POURCENT = 10;

export interface PublicationConcurrente {
  id: string;
  publieeAt: string;
  format: string | null;
  accroche: string | null;
  lien: string | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  abonnesAuMoment: number | null;
}

export interface PisteConcurrent {
  genre: 'copier' | 'tester' | 'ameliorer';
  titre: string;
  detail: string;
}

export interface MeilleureConcurrente {
  id: string;
  publieeAt: string;
  format: string | null;
  accroche: string | null;
  lien: string | null;
  critere: 'taux' | 'reactions_commentaires';
  valeur: number;
}

export interface AnalyseConcurrent {
  nombreSaisies: number;
  nombreAvecTaux: number;
  tauxMoyen: number | null;
  meilleure: MeilleureConcurrente | null;
  pistes: PisteConcurrent[];
  manques: string[];
  pageComparee: string | null;
}

const arrondi = (v: number): number => Math.round(v) || 0;

const signe = (v: number): string => {
  const r = arrondi(v);
  if (r > 0) return `+${r}`;
  if (r < 0) return `−${Math.abs(r)}`;
  return '0';
};

const minuscule = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

function versPublication(p: PublicationConcurrente): PublicationAtelier {
  return {
    id: p.id,
    publieeAt: p.publieeAt,
    format: p.format,
    texte: p.accroche,
    lien: p.lien,
    reactions: p.likes,
    commentaires: p.comments,
    partages: p.shares,
    vues: null,
    aPhoto: false,
  };
}

/** Par taux quand il est calculable (abonnés du moment connus). Sinon par réactions + commentaires, et on le dit. */
function meilleureDe(publications: PublicationConcurrente[]): MeilleureConcurrente | null {
  const avecTaux = publications.flatMap((p) => {
    const taux = tauxConcurrent({ likes: p.likes, comments: p.comments, shares: p.shares, abonnes: p.abonnesAuMoment });
    return taux === null ? [] : [{ p, valeur: taux }];
  });
  const critere = avecTaux.length > 0 ? 'taux' : 'reactions_commentaires';
  const candidates =
    avecTaux.length > 0
      ? avecTaux
      : publications.flatMap((p) => (p.likes === null || p.comments === null ? [] : [{ p, valeur: p.likes + p.comments }]));
  const meilleure = [...candidates].sort((a, b) => b.valeur - a.valeur)[0];
  if (!meilleure) return null;
  return {
    id: meilleure.p.id,
    publieeAt: meilleure.p.publieeAt,
    format: meilleure.p.format,
    accroche: meilleure.p.accroche,
    lien: meilleure.p.lien,
    critere,
    valeur: meilleure.valeur,
  };
}

export function analyserConcurrent(args: {
  concurrent: { nom: string; abonnesActuels: number | null };
  publications: PublicationConcurrente[];
  page: { nom: string; donnees: AtelierDonnees } | null;
}): AnalyseConcurrent {
  const { concurrent, publications, page } = args;
  const manques: string[] = [];

  // Le taux n’est calculé qu’avec les abonnés du moment de la publication. Jamais avec les abonnés actuels.
  const avecTaux = publications.flatMap((p) => {
    const taux = tauxConcurrent({ likes: p.likes, comments: p.comments, shares: p.shares, abonnes: p.abonnesAuMoment });
    return taux === null ? [] : [taux];
  });
  const tauxMoyen = avecTaux.length > 0 ? avecTaux.reduce((somme, t) => somme + t, 0) / avecTaux.length : null;

  const pistes: PisteConcurrent[] = [];
  if (page === null) {
    manques.push('Comparaison avec notre page : À compléter, aucune page n’est rattachée à ce domaine.');
  } else if (publications.length > 0) {
    const reperes = new Map<string, Comparaison>();
    for (const r of [...page.donnees.accroches.reperes, ...page.donnees.legendes.reperes]) reperes.set(r.libelle, r);
    reperes.set(TRAIT_VIDEO.libelle, page.donnees.videos.scoreVideos);
    const textes = publications.map(versPublication);
    const total = textes.length;
    let comparables = 0;

    for (const trait of [...TRAITS_ACCROCHE, ...TRAITS_LEGENDE, TRAIT_VIDEO]) {
      const repere = reperes.get(trait.libelle);
      if (!repere || repere.ecartPourcent === null) continue;
      const ecart = repere.ecartPourcent;
      comparables += 1;
      const chez = textes.filter(trait.present).length;
      const libelle = minuscule(trait.libelle);

      if (ecart >= SEUIL_PISTE_POURCENT && chez >= 1) {
        pistes.push({
          genre: 'copier',
          titre: `Copier : ${libelle}`,
          detail: `Chez ${page.nom}, ce trait va de pair avec ${signe(ecart)} % de réactions et de commentaires (médiane de ${repere.nombreAvec} publications avec, ${repere.nombreSans} sans). ${concurrent.nom} l’utilise dans ${chez} publication(s) sur ${total}.`,
        });
      } else if (ecart >= SEUIL_PISTE_POURCENT) {
        pistes.push({
          genre: 'tester',
          titre: `Tester : ${libelle}`,
          detail: `Chez ${page.nom}, ce trait va de pair avec ${signe(ecart)} % de réactions et de commentaires (médiane). ${concurrent.nom} ne l’utilise dans aucune des ${total} publications saisies : à tester sur notre page.`,
        });
      } else if (ecart <= -SEUIL_PISTE_POURCENT && chez >= 1) {
        pistes.push({
          genre: 'ameliorer',
          titre: `Améliorer : ${libelle}`,
          detail: `Chez ${page.nom}, ce trait va de pair avec ${signe(ecart)} % de réactions et de commentaires (médiane). ${concurrent.nom} l’utilise dans ${chez} publication(s) sur ${total} : ne le copiez pas tel quel, travaillez d’abord la façon de le faire sur notre page.`,
        });
      }
    }
    if (pistes.length === 0) {
      manques.push(
        comparables === 0
          ? `Pistes : aucune comparaison fiable sur ${page.nom} pour l’instant (il faut au moins ${MIN_POUR_COMPARER} publications mesurées de chaque côté d’un trait).`
          : `Pistes : aucun trait ne dépasse ±${SEUIL_PISTE_POURCENT} % sur ${page.nom} : pas de piste nette pour l’instant.`,
      );
    }
  }

  if (publications.length === 0) {
    manques.push(
      'Publications : aucune saisie pour ce concurrent. Ajoutez ses meilleures publications (lien, date, réactions, commentaires, abonnés au moment).',
    );
  }
  if (concurrent.abonnesActuels === null) {
    manques.push('Abonnés : À compléter (le nombre affiché sur sa page).');
  }
  const sansTaux = publications.length - avecTaux.length;
  if (sansTaux > 0) {
    manques.push(`Taux d’engagement : À compléter pour ${sansTaux} publication(s). Il manque les abonnés au moment de la publication ou son nombre de partages.`);
  }

  return {
    nombreSaisies: publications.length,
    nombreAvecTaux: avecTaux.length,
    tauxMoyen,
    meilleure: meilleureDe(publications),
    pistes,
    manques,
    pageComparee: page?.nom ?? null,
  };
}
