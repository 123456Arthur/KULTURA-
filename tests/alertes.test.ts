import { describe, expect, it } from 'vitest';
import { ajouterJours, calculerObjectif } from '../src/lib/analyse';
import {
  HISTORIQUE_MIN_JOURS,
  extraitAccroche,
  messageObjectif,
  objectifEnRetardActif,
  pageSilencieuse,
  publicationForte,
} from '../src/lib/alertes';

const maintenant = new Date('2026-12-24T09:00:00Z');
const JOUR = 86_400_000;

describe('alertes : page silencieuse', () => {
  it('ne signale rien pour une page sans publication', () => {
    expect(pageSilencieuse(null, maintenant)).toBeNull();
  });

  it('signale une page qui n’a pas publié depuis plus de 7 jours', () => {
    expect(pageSilencieuse(new Date(maintenant.getTime() - 8 * JOUR), maintenant)).toBe(true);
  });

  it('ne signale pas une page qui a publié il y a 6 jours', () => {
    expect(pageSilencieuse(new Date(maintenant.getTime() - 6 * JOUR), maintenant)).toBe(false);
  });
});

describe('alertes : publication forte (seuil relevé à 3 fois, 10 publications minimum)', () => {
  // Moyenne de ces 10 publications : environ 0,81 %. Seuil : environ 2,42 %.
  const autres = [0.008, 0.007, 0.009, 0.008, 0.008, 0.0075, 0.008, 0.009, 0.0085, 0.0078];

  it('signale une publication à au moins trois fois la moyenne des autres', () => {
    expect(publicationForte(0.03, autres)).toBe(true);
  });

  it('ne signale plus une publication à seulement deux fois ou deux fois et demie la moyenne', () => {
    expect(publicationForte(0.02, autres)).toBe(false);
  });

  it('ne signale pas une publication proche de la moyenne', () => {
    expect(publicationForte(0.012, autres)).toBe(false);
  });

  it('ne calcule rien avec moins de 10 autres publications', () => {
    expect(publicationForte(0.05, [0.008, 0.009, 0.007, 0.008, 0.008, 0.0075, 0.009, 0.008, 0.0085])).toBe(false);
  });

  it('ne signale pas une publication sans taux (donnée indisponible)', () => {
    expect(publicationForte(null, autres)).toBe(false);
  });
});

describe('alertes : objectif en retard', () => {
  // 20 jours de relevés, +1 abonné par jour : le rythme est trop faible pour la date cible.
  const serie = Array.from({ length: 20 }, (_, i) => ({ jour: ajouterJours('2026-12-05', i), abonnes: 1400 + i }));

  it('signale un retard seulement après au moins 14 jours de relevés', () => {
    const objectif = calculerObjectif({ serie, cible: 6300, dateCible: '2027-12-31', aujourdHui: '2026-12-24' });
    expect(objectif.enRetard).toBe(true);
    expect(objectifEnRetardActif(objectif, HISTORIQUE_MIN_JOURS - 1)).toBe(false);
    expect(objectifEnRetardActif(objectif, HISTORIQUE_MIN_JOURS)).toBe(true);
  });

  it('n’alerte pas une page au rythme « à accélérer » (entre la moitié et 90 % du rythme requis)', () => {
    // 4 900 abonnés à gagner en un an : ~400 par mois requis ; +10 par jour (~304 par mois) = 76 % du rythme requis.
    const serieMoyenne = Array.from({ length: 31 }, (_, i) => ({ jour: ajouterJours('2026-11-23', i), abonnes: 1100 + 10 * i }));
    const objectif = calculerObjectif({ serie: serieMoyenne, cible: 6300, dateCible: '2027-12-31', aujourdHui: '2026-12-24' });
    expect(objectif.verdict).toBe('a_accelerer');
    expect(objectif.enRetard).toBe(true); // affiché « Rythme à accélérer » sur les écrans
    expect(objectifEnRetardActif(objectif, 31)).toBe(false); // mais pas d'alerte « Objectif en retard »
  });

  it('ne signale rien sans date cible', () => {
    const objectif = calculerObjectif({ serie, cible: 6300, dateCible: null, aujourdHui: '2026-12-24' });
    expect(objectifEnRetardActif(objectif, 20)).toBe(false);
  });

  it('écrit le message avec la date cible réelle, sans valeur inventée', () => {
    const objectif = calculerObjectif({ serie, cible: 6300, dateCible: '2027-12-31', aujourdHui: '2026-12-24' });
    const texte = messageObjectif('Natiora Kely', objectif);
    expect(texte).toContain('Natiora Kely');
    expect(texte).toContain('31/12/2027');
  });
});

describe('alertes : accroche des publications', () => {
  it('remplace une légende absente ou vide par « À compléter »', () => {
    expect(extraitAccroche(null)).toBe('À compléter');
    expect(extraitAccroche('   ')).toBe('À compléter');
  });

  it('raccourcit une légende longue à 80 caractères', () => {
    const resultat = extraitAccroche('a'.repeat(200));
    expect(resultat.length).toBe(80);
    expect(resultat.endsWith('…')).toBe(true);
  });
});
