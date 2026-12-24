// Règles de sécurité partagées : politique des mots de passe, mots de passe temporaires, validation des saisies.
import { randomInt } from 'node:crypto';

export const LONGUEUR_MIN_MOT_DE_PASSE = 12;
export const LONGUEUR_MAX_MOT_DE_PASSE = 128;

/** Rôles des comptes, du plus large au plus restreint. */
export const ROLES = ['administrateur', 'editeur', 'lecteur'] as const;
export type RoleCompte = (typeof ROLES)[number];

/** Mots courants refusés, comparés sans tenir compte de la casse. */
const MOTS_REFUSES = ['motdepasse', 'password', 'azerty', 'qwerty', 'bienvenue', 'administrateur', 'pilotage', 'iiss'];

/** Renvoie le motif du refus, ou null si le mot de passe respecte la politique. */
export function verifierPolitiqueMotDePasse(motDePasse: string, email?: string): string | null {
  if (motDePasse.length < LONGUEUR_MIN_MOT_DE_PASSE) {
    return `Le mot de passe doit contenir au moins ${LONGUEUR_MIN_MOT_DE_PASSE} caractères.`;
  }
  if (motDePasse.length > LONGUEUR_MAX_MOT_DE_PASSE) {
    return `Le mot de passe ne doit pas dépasser ${LONGUEUR_MAX_MOT_DE_PASSE} caractères.`;
  }
  if (/^(.)\1+$/.test(motDePasse)) return 'Le mot de passe ne peut pas être un même caractère répété.';
  if (/^\d+$/.test(motDePasse)) return 'Le mot de passe ne peut pas être composé uniquement de chiffres.';
  const minuscules = motDePasse.toLowerCase();
  if (MOTS_REFUSES.some((mot) => minuscules.includes(mot))) {
    return 'Le mot de passe contient un mot trop courant. Choisis une autre formule.';
  }
  if (email) {
    const partieLocale = email.trim().toLowerCase().split('@')[0] ?? '';
    if (partieLocale.length >= 4 && minuscules.includes(partieLocale)) {
      return 'Le mot de passe ne doit pas contenir la partie de l’adresse e-mail.';
    }
  }
  return null;
}

// Sans caractères ambigus (i, l, o, 0, 1, I, O) : le mot de passe temporaire se lit et se recopie sans erreur.
const MINUSCULES = 'abcdefghjkmnpqrstuvwxyz';
const MAJUSCULES = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const CHIFFRES = '23456789';
const SPECIAUX = '!#%+=?@';

function choisir(alphabet: string): string {
  return alphabet.charAt(randomInt(alphabet.length));
}

/** Mot de passe temporaire : 16 caractères aléatoires, conformes à la politique. */
export function genererMotDePasseTemporaire(): string {
  const tous = MINUSCULES + MAJUSCULES + CHIFFRES + SPECIAUX;
  for (;;) {
    const caracteres = [
      choisir(MINUSCULES), choisir(MAJUSCULES), choisir(CHIFFRES), choisir(SPECIAUX),
      ...Array.from({ length: 12 }, () => choisir(tous)),
    ];
    for (let i = caracteres.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      const tmp = caracteres[i] as string;
      caracteres[i] = caracteres[j] as string;
      caracteres[j] = tmp;
    }
    const candidat = caracteres.join('');
    if (verifierPolitiqueMotDePasse(candidat) === null) return candidat;
  }
}

const FORMAT_ADRESSE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function adresseValide(email: string): boolean {
  return email.length <= 200 && FORMAT_ADRESSE.test(email);
}

export function estRole(valeur: unknown): valeur is RoleCompte {
  return typeof valeur === 'string' && (ROLES as readonly string[]).includes(valeur);
}

/** Date saisie (AAAA-MM-JJ ou horodatage ISO) : la date, null si elle est absente, ou 'invalide'. */
export function lireDateSaisie(valeur: unknown): Date | null | 'invalide' {
  if (valeur === undefined || valeur === null || valeur === '') return null;
  if (typeof valeur !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(valeur)) {
    return 'invalide';
  }
  const date = new Date(valeur);
  return Number.isNaN(date.getTime()) ? 'invalide' : date;
}
