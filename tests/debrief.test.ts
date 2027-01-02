import { describe, expect, it } from 'vitest';
import {
  abonnesAu, bilanPublications, historiqueSemaines, lundiDe, marquerCreneauxFaits, objectifSurJours, resultatSemaine, semainesAuChoix, verdictSemaine,
  type PublicationDebrief,
} from '../src/lib/debrief';
import { ajouterJours, type PointAbonnes } from '../src/lib/analyse';

/** Relevés quotidiens du 1er novembre au 31 décembre 2026, +5 abonnés par jour à partir de 2 000. */
const serie: PointAbonnes[] = Array.from({ length: 61 }, (_, i) => ({ jour: ajouterJours('2026-11-01', i), abonnes: 2000 + 5 * i }));

function pub(over: Partial<PublicationDebrief> & { id: string }): PublicationDebrief {
  return { jour: '2026-12-22', heure: 10, format: 'photo', score: 10, partages: 1, accroche: 'Texte', lien: null, aPhoto: false, publieeAt: '2026-12-22T07:00:00.000Z', ...over };
}

describe('débrief de la semaine', () => {
  it('trouve le lundi de la semaine', () => {
    expect(lundiDe('2027-01-01')).toBe('2026-12-28'); // vendredi
    expect(lundiDe('2026-12-28')).toBe('2026-12-28'); // lundi
    expect(lundiDe('2027-01-03')).toBe('2026-12-28'); // dimanche
  });

  it('prend le dernier relevé disponible, sans remonter de plus de 3 jours', () => {
    expect(abonnesAu(serie, '2026-12-20')).toBe(2000 + 5 * 49);
    expect(abonnesAu(serie, '2027-01-02')).toBe(2000 + 5 * 60); // relevé du 31/12, 2 jours avant
    expect(abonnesAu(serie, '2027-01-10')).toBeNull(); // 10 jours sans relevé
    expect(abonnesAu(serie, '2026-10-01')).toBeNull();
  });

  it('calcule l’objectif de la semaine au rythme régulier requis (le même gain chaque semaine)', () => {
    // 2 000 → 6 000 en 364 jours : 4 000 abonnés en 52 semaines, soit environ 77 par semaine.
    const o = objectifSurJours(2000, 6000, '2027-01-03', '2028-01-02', 7);
    expect(o).toBeCloseTo((4000 * 7) / 364, 6);
    expect(objectifSurJours(7000, 6000, '2027-01-03', '2027-12-31', 7)).toBe(0);
    expect(objectifSurJours(null, 6000, '2027-01-03', '2027-12-31', 7)).toBeNull();
  });

  it('classe la semaine par rapport à son objectif', () => {
    expect(verdictSemaine(90, 80)).toBe('gagnee');
    expect(verdictSemaine(50, 80)).toBe('moitie');
    expect(verdictSemaine(10, 80)).toBe('perdue');
    expect(verdictSemaine(-5, 80)).toBe('perdue');
    expect(verdictSemaine(3, 0)).toBe('atteint');
    expect(verdictSemaine(null, 80)).toBe('a_completer');
  });

  it('compte une semaine complète du dimanche précédent au dimanche', () => {
    const r = resultatSemaine(serie, 6300, '2027-12-31', '2026-12-21', '2027-01-01');
    expect(r.enCours).toBe(false);
    expect(r.joursComptes).toBe(7);
    expect(r.gain).toBe(35);
    // (6 300 − 2 245) × 7 / 376 jours ≈ 75 : 35 gagnés, moins de la moitié.
    expect(r.objectif).toBeGreaterThan(70);
    expect(r.verdict).toBe('perdue');
  });

  it('ramène l’objectif aux jours écoulés d’une semaine en cours', () => {
    const complete = resultatSemaine(serie, 6300, '2027-12-31', '2026-12-28', '2027-01-10');
    const enCours = resultatSemaine(serie, 6300, '2027-12-31', '2026-12-28', '2026-12-31');
    expect(enCours.enCours).toBe(true);
    expect(enCours.joursComptes).toBe(4);
    expect(enCours.gain).toBe(20);
    expect(complete.gain).toBe(20); // relevé du 31/12 utilisé pour le 3/01 : 3 jours d’écart, encore accepté
    expect(resultatSemaine(serie, 6300, '2027-12-31', '2027-01-04', '2027-01-20').gain).toBeNull(); // plus aucun relevé récent
    expect(enCours.objectif).toBeLessThan(resultatSemaine(serie, 6300, '2027-12-31', '2026-12-21', '2027-01-01').objectif ?? 0);
  });

  it('résume les publications et compare la meilleure à la médiane habituelle', () => {
    const b = bilanPublications([
      pub({ id: 'a', score: 30, format: 'carrousel', partages: 4 }),
      pub({ id: 'b', score: 10, format: 'vidéo', partages: null }),
      pub({ id: 'c', score: null, format: 'lien', partages: 2 }),
    ], 12);
    expect(b.total).toBe(3);
    expect(b.reels).toBe(1);
    expect(b.albums).toBe(1);
    expect(b.liens).toBe(1);
    expect(b.mesurees).toBe(2);
    expect(b.partages).toBe(6);
    expect(b.partagesConnus).toBe(2);
    expect(b.medianeSemaine).toBe(20);
    expect(b.meilleure?.id).toBe('a');
    expect(b.meilleure?.fois).toBeCloseTo(2.5, 5);
    const vide = bilanPublications([], null);
    expect(vide.meilleure).toBeNull();
    expect(vide.partages).toBeNull();
  });

  it('donne l’historique des semaines complètes et les semaines au choix', () => {
    const h = historiqueSemaines(serie, 6300, '2027-12-31', '2026-12-28', 4, '2027-01-01');
    expect(h.map((s) => s.lundi)).toEqual(['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21']);
    expect(h.every((s) => s.gain === 35)).toBe(true);
    expect(semainesAuChoix('2027-01-01', 2)).toEqual(['2026-12-28', '2026-12-21', '2026-12-14']);
  });
});

describe('créneaux du jour faits', () => {
  it('marque un créneau fait quand une publication paraît près de son heure, une seule fois par publication', () => {
    const creneaux = [{ heure: 7 }, { heure: 13 }, { heure: 19 }, { heure: null }];
    // 7 h 20, 13 h 05 et 15 h 40 : le créneau de 19 h reste à faire, l'heure libre prend 15 h 40.
    const r = marquerCreneauxFaits(creneaux, [440, 785, 940]);
    expect(r.map((c) => c.fait)).toEqual([true, true, false, true]);
    expect(r[0]?.publieA).toBe('7 h 20');
    expect(r[1]?.publieA).toBe('13 h 05');
    expect(r[3]?.publieA).toBe('15 h 40');
  });
  it('ne compte pas une publication trop éloignée de l’heure prévue', () => {
    const r = marquerCreneauxFaits([{ heure: 7 }], [7 * 60 + 100]);
    expect(r[0]?.fait).toBe(false);
    expect(r[0]?.publieA).toBeNull();
  });
  it('ne compte pas deux fois la même publication pour deux créneaux proches', () => {
    const r = marquerCreneauxFaits([{ heure: 13 }, { heure: 14 }], [13 * 60 + 30]);
    expect(r.filter((c) => c.fait)).toHaveLength(1);
  });
});

describe('semaine jugée sur son programme fixé', () => {
  it('prend l’objectif du programme fixé, ramené aux jours écoulés d’une semaine en cours', () => {
    const complete = resultatSemaine(serie, 6300, '2027-12-31', '2026-12-21', '2027-01-01', 30);
    expect(complete.objectif).toBe(30);
    expect(complete.verdict).toBe('gagnee'); // +35 pour +30
    const enCours = resultatSemaine(serie, 6300, '2027-12-31', '2026-12-28', '2026-12-31', 70);
    expect(enCours.enCours).toBe(true);
    expect(enCours.objectif).toBe(40); // 70 × 4 / 7
  });

  it('juge sur l’objectif affiché : autant d’abonnés que l’objectif arrondi, c’est une semaine tenue', () => {
    const exact = resultatSemaine(serie, 6300, '2027-12-31', '2026-12-21', '2027-01-01', 35);
    expect(exact.gain).toBe(35);
    expect(exact.verdict).toBe('gagnee');
    expect(exact.ratio).toBe(1);
  });

  it('garde le dimanche comme jour de la semaine en cours', () => {
    const dimanche = resultatSemaine(serie, 6300, '2027-12-31', '2026-12-21', '2026-12-27');
    expect(dimanche.enCours).toBe(true);
    expect(dimanche.joursComptes).toBe(7);
  });
});
