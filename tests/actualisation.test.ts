// Actualisation des publications : cadence selon l’âge, choix des publications à remesurer, budget horaire,
// et comparaison « au même âge ». Fonctions pures, sans base ni appel à Meta.
import { describe, it, expect } from 'vitest';
import {
  ageEnHeures,
  budgetActualisation,
  choisirAActualiser,
  intervalleActualisationHeures,
  mesureAAge,
  prochaineMesureLe,
  toleranceAgeHeures,
} from '../src/lib/actualisation';

const HEURE = 60 * 60 * 1000;

describe('Cadence de l’actualisation selon l’âge de la publication', () => {
  it('mesure toutes les 6 h avant 3 jours, chaque jour avant 30 jours, chaque semaine avant 90 jours, chaque mois ensuite', () => {
    expect(intervalleActualisationHeures(1)).toBe(6);
    expect(intervalleActualisationHeures(71.9)).toBe(6);
    expect(intervalleActualisationHeures(72)).toBe(24);
    expect(intervalleActualisationHeures(29 * 24)).toBe(24);
    expect(intervalleActualisationHeures(30 * 24)).toBe(168);
    expect(intervalleActualisationHeures(89 * 24)).toBe(168);
    expect(intervalleActualisationHeures(90 * 24)).toBe(720);
    expect(intervalleActualisationHeures(800 * 24)).toBe(720);
  });

  it('ne compte jamais un âge négatif', () => {
    const publieLe = new Date('2026-12-01T06:00:00Z');
    expect(ageEnHeures(publieLe, new Date('2026-11-30T06:00:00Z'))).toBe(0);
    expect(ageEnHeures(publieLe, new Date('2026-12-02T18:00:00Z'))).toBe(36);
  });

  it('calcule la prochaine mesure depuis la dernière, avec le délai de son âge', () => {
    const publieLe = new Date('2026-12-01T06:00:00Z');
    // Dernière mesure à 36 h : délai de 6 h.
    const dernier = new Date(publieLe.getTime() + 36 * HEURE);
    expect(prochaineMesureLe(publieLe, dernier).getTime()).toBe(publieLe.getTime() + 42 * HEURE);
    // Dernière mesure à 40 jours : délai hebdomadaire.
    const ancienne = new Date(publieLe.getTime() + 40 * 24 * HEURE);
    expect(prochaineMesureLe(publieLe, ancienne).getTime()).toBe(publieLe.getTime() + (40 * 24 + 168) * HEURE);
  });
});

describe('Choix des publications à actualiser', () => {
  const maintenant = new Date('2027-01-10T00:00:00Z');

  it('ignore une publication jamais mesurée : elle relève de la capture à 36 h', () => {
    const candidat = { id: 'neuve', publieLe: new Date(maintenant.getTime() - 40 * HEURE), derniereMesureLe: null };
    expect(choisirAActualiser([candidat], maintenant, 10)).toEqual([]);
  });

  it('ne retient pas une publication dont le délai court encore', () => {
    const publieLe = new Date(maintenant.getTime() - 5 * 24 * HEURE);
    const recente = { id: 'recente', publieLe, derniereMesureLe: new Date(maintenant.getTime() - 2 * HEURE) };
    expect(choisirAActualiser([recente], maintenant, 10)).toEqual([]);
  });

  it('classe par retard relatif, pas en heures brutes : une jeune publication très en retard passe avant une ancienne', () => {
    // Jeune : mesurée à 24 h d’âge, délai de 6 h, en retard de 24 h → retard relatif 4.
    const jeune = {
      id: 'jeune',
      publieLe: new Date(maintenant.getTime() - 48 * HEURE),
      derniereMesureLe: new Date(maintenant.getTime() - 24 * HEURE),
    };
    // Ancienne : mesurée à 1 200 h d’âge, délai hebdomadaire, en retard de 240 h → retard relatif 1,43.
    // En heures brutes elle serait devant (240 > 24), mais le retard relatif la place derrière.
    const ancienne = {
      id: 'ancienne',
      publieLe: new Date(maintenant.getTime() - 1440 * HEURE),
      derniereMesureLe: new Date(maintenant.getTime() - 240 * HEURE),
    };
    expect(choisirAActualiser([ancienne, jeune], maintenant, 10)).toEqual(['jeune', 'ancienne']);
  });

  it('respecte la limite et ne renvoie rien pour une limite nulle', () => {
    const jeune = {
      id: 'jeune',
      publieLe: new Date(maintenant.getTime() - 48 * HEURE),
      derniereMesureLe: new Date(maintenant.getTime() - 24 * HEURE),
    };
    const ancienne = {
      id: 'ancienne',
      publieLe: new Date(maintenant.getTime() - 1440 * HEURE),
      derniereMesureLe: new Date(maintenant.getTime() - 240 * HEURE),
    };
    expect(choisirAActualiser([ancienne, jeune], maintenant, 1)).toEqual(['jeune']);
    expect(choisirAActualiser([ancienne, jeune], maintenant, 0)).toEqual([]);
  });
});

describe('Budget horaire des actualisations automatiques', () => {
  it('ne dépasse jamais la limite de la passe ni le plafond de l’heure', () => {
    expect(budgetActualisation(0, 30, 10)).toBe(10);
    expect(budgetActualisation(25, 30, 10)).toBe(5);
    expect(budgetActualisation(30, 30, 10)).toBe(0);
    expect(budgetActualisation(40, 30, 10)).toBe(0);
  });
});

describe('Comparaison « au même âge »', () => {
  it('tolère au moins 12 h d’écart, et 10 % de l’âge pour les publications plus anciennes', () => {
    expect(toleranceAgeHeures(24)).toBe(12);
    expect(toleranceAgeHeures(500)).toBe(50);
  });

  it('retient la mesure dont l’âge est le plus proche, dans la tolérance', () => {
    const mesures = [
      { id: 'a', ageHeures: 30 },
      { id: 'b', ageHeures: 50 },
    ];
    expect(mesureAAge(mesures, 48)?.id).toBe('b');
  });

  it('renvoie null hors tolérance, ou sans mesure', () => {
    expect(mesureAAge([{ ageHeures: 10 }], 100)).toBeNull();
    expect(mesureAAge([{ ageHeures: 500 }, { ageHeures: 3000 }], 2000)).toBeNull();
    expect(mesureAAge([], 48)).toBeNull();
  });
});
