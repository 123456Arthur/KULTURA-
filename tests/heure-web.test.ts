// Heure et jour de Madagascar côté interface : le bloc « Aujourd'hui » du tableau de bord en dépend.
import { describe, expect, it } from 'vitest';
import { heureMadagascar, jourSemaineMadagascar } from '../web/src/lib/heure';

describe('heure de Madagascar (UTC+3)', () => {
  it('lit l’heure quel que soit le fuseau de l’appareil', () => {
    expect(heureMadagascar(new Date('2027-01-02T04:50:00Z'))).toBe(7);
    expect(heureMadagascar(new Date('2027-01-02T20:59:00Z'))).toBe(23);
    expect(heureMadagascar(new Date('2027-01-02T21:30:00Z'))).toBe(0);
    expect(Number.isNaN(heureMadagascar(new Date('2027-01-02T10:00:00Z')))).toBe(false);
  });
  it('donne le jour de la semaine à Madagascar', () => {
    expect(jourSemaineMadagascar(new Date('2027-01-02T04:50:00Z'))).toBe(6); // samedi
    expect(jourSemaineMadagascar(new Date('2027-01-02T21:30:00Z'))).toBe(0); // dimanche 0 h 30 à Madagascar
    expect(jourSemaineMadagascar(new Date('2027-01-04T05:00:00Z'))).toBe(1); // lundi
  });
});
