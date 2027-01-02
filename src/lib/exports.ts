// Export CSV. Les valeurs nulles deviennent « Donnée indisponible », jamais 0.
import { pagesAutorisees } from '../config/pages';

export const LIBELLE_INDISPONIBLE = 'Donnée indisponible';

function cellule(valeur: unknown): string {
  if (valeur === null || valeur === undefined) return LIBELLE_INDISPONIBLE;
  const texte = String(valeur);
  // Protection contre l'injection de formules dans un tableur (y compris tabulation et retour chariot en tête).
  const securise = /^[=+\-@\t\r]/.test(texte) ? `'${texte}` : texte;
  return /[",\n;]/.test(securise) ? `"${securise.replace(/"/g, '""')}"` : securise;
}

/** Fuseau d'affichage de l'équipe : les dates des exports sont celles de Madagascar. */
export const FUSEAU = 'Indian/Antananarivo';
/** Durée maximale d'un export, en jours. */
export const PERIODE_MAX_JOURS = 400;

/** Colonnes du fichier des publications, dans l'ordre du tableur. */
export const COLONNES_PUBLICATIONS = [
  'Page', 'Code page', 'Date', 'Heure', 'Publiée (UTC)', 'Lien', 'Format', 'Texte',
  'J’aime', 'Commentaires', 'Partages', 'Vues', 'Portée', 'Taux d’engagement (%)',
  'Base du taux', 'Abonnés à la capture', 'Statut de capture', 'Métriques indisponibles',
];

const FORMAT_DATE = /^\d{4}-\d{2}-\d{2}$/;

function dateValide(texte: string): boolean {
  if (!FORMAT_DATE.test(texte)) return false;
  const d = new Date(`${texte}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === texte;
}

export type PeriodeExport = { du: string | null; au: string | null; page: string | null };
export type ResultatPeriode = { ok: true; valeur: PeriodeExport } | { ok: false; erreur: string };

/** Contrôle les paramètres d'export : dates AAAA-MM-JJ existantes, ordre, durée maximale, code de page. */
export function validerPeriodeExport(entree: { from?: unknown; to?: unknown; page?: unknown }): ResultatPeriode {
  const lire = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const du = lire(entree.from) || null;
  const au = lire(entree.to) || null;
  const page = lire(entree.page) || null;
  if (du && !dateValide(du)) return { ok: false, erreur: 'Date de début invalide (format AAAA-MM-JJ)' };
  if (au && !dateValide(au)) return { ok: false, erreur: 'Date de fin invalide (format AAAA-MM-JJ)' };
  if (du && au) {
    if (du > au) return { ok: false, erreur: 'La date de fin doit être après la date de début' };
    const jours = (Date.parse(`${au}T00:00:00Z`) - Date.parse(`${du}T00:00:00Z`)) / 86_400_000;
    if (jours > PERIODE_MAX_JOURS) return { ok: false, erreur: `Période trop longue : ${PERIODE_MAX_JOURS} jours maximum` };
  }
  if (page && !pagesAutorisees().some((p) => p.code === page)) return { ok: false, erreur: 'Page inconnue' };
  return { ok: true, valeur: { du, au, page } };
}

/** Colonnes de l'export CSV « Relevés » : chaque mesure d'une publication, à son âge réel (tous les relevés). */
export const COLONNES_RELEVES = [
  'Page', 'Lien', 'Publiée le', 'Relevé le', 'Âge (jours)', 'Origine du relevé', 'J’aime', 'Commentaires', 'Partages',
  'Vues', 'Portée', 'Abonnés au relevé', 'Taux d’engagement (%)',
];

export function versCsv(colonnes: string[], lignes: Record<string, unknown>[]): string {
  const entete = colonnes.join(';');
  const corps = lignes.map((l) => colonnes.map((c) => cellule(l[c])).join(';'));
  // BOM UTF-8 pour un bon affichage dans Excel
  return '﻿' + [entete, ...corps].join('\n');
}
