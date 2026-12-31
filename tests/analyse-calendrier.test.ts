import { describe, expect, it } from 'vitest';
import { ajouterJours, calculerObjectif, gainsQuotidiens, joursEntre } from '../src/lib/analyse';

describe('gains quotidiens : jours calendaires', () => {
  it('rattache un gain normal au jour du relevé', () => {
    expect(
      gainsQuotidiens([
        { jour: '2026-12-01', abonnes: 100 },
        { jour: '2026-12-02', abonnes: 105 },
      ]),
    ).toEqual([{ jour: '2026-12-02', gain: 5 }]);
  });

  it('ne décale pas deux relevés du même jour', () => {
    expect(
      gainsQuotidiens([
        { jour: '2026-12-01', abonnes: 100 },
        { jour: '2026-12-01', abonnes: 110 },
      ]),
    ).toEqual([{ jour: '2026-12-01', gain: 10 }]);
  });

  it('répartit un écart de plusieurs jours sur chacun de ces jours', () => {
    expect(
      gainsQuotidiens([
        { jour: '2026-12-01', abonnes: 100 },
        { jour: '2026-12-04', abonnes: 130 },
      ]),
    ).toEqual([
      { jour: '2026-12-02', gain: 10 },
      { jour: '2026-12-03', gain: 10 },
      { jour: '2026-12-04', gain: 10 },
    ]);
  });
});

describe('rythme : jours calendaires, pas nombre de relevés', () => {
  it('divise la hausse par le nombre de jours écoulés', () => {
    const r = calculerObjectif({
      serie: [
        { jour: '2026-12-01', abonnes: 100 },
        { jour: '2026-12-10', abonnes: 190 },
      ],
      cible: 500,
      dateCible: '2027-06-30',
      aujourdHui: '2026-12-31',
    });
    expect(r.rythmeObserve).toBe(10);
  });
});

describe('dates', () => {
  it('compte les jours entre deux dates et en ajoute', () => {
    expect(joursEntre('2026-12-01', '2026-12-10')).toBe(9);
    expect(ajouterJours('2026-12-31', 1)).toBe('2027-01-01');
  });
});
