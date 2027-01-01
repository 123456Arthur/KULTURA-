import { describe, expect, it } from 'vitest';
import {
  construireProgramme, lundiAProgrammer, melangeFormats, publicationsAPrevoir, type EntreeProgramme, type PublicationForte,
} from '../src/lib/programme-semaine';

function forte(i: number, format = 'photo'): PublicationForte {
  return { id: `p${i}`, accroche: `Sujet ${i}`, format, score: 100 - i, partages: 2, lien: null, publieeAt: '2026-12-10T10:00:00.000Z' };
}

function entree(over: Partial<EntreeProgramme> = {}): EntreeProgramme {
  return {
    nom: 'Page test', aujourdHui: '2027-01-01', surLeCap: false, actualite: false, tresAmbitieux: true, actuel: 2200,
    gainMensuelRequis: 350, parSemaineActuel: 72, cadence: { min: 5, max: 10 }, partenaire: 'Tsidika',
    tranches: [{ debut: 15, n: 174, mediane: 13 }, { debut: 12, n: 77, mediane: 11 }, { debut: 18, n: 129, mediane: 10 }, { debut: 3, n: 5, mediane: 30 }],
    formats: [{ format: 'photo', n: 600, mediane: 10 }, { format: 'carrousel', n: 28, mediane: 9 }],
    fortes: Array.from({ length: 6 }, (_, i) => forte(i)),
    ...over,
  };
}

describe('programme de la semaine', () => {
  it('programme le lundi qui vient, ou aujourd’hui si c’est lundi', () => {
    expect(lundiAProgrammer('2027-01-01')).toBe('2027-01-04'); // vendredi
    expect(lundiAProgrammer('2027-01-04')).toBe('2027-01-04'); // lundi
    expect(lundiAProgrammer('2027-01-03')).toBe('2027-01-04'); // dimanche
  });

  it('baisse par paliers une page en retard qui publie beaucoup trop, et fait tester une page en avance', () => {
    expect(publicationsAPrevoir({ surLeCap: false, actualite: false, parSemaineActuel: 72, cadence: { min: 5, max: 10 } })).toBe(21);
    expect(publicationsAPrevoir({ surLeCap: false, actualite: false, parSemaineActuel: 22, cadence: { min: 5, max: 10 } })).toBe(11);
    expect(publicationsAPrevoir({ surLeCap: true, actualite: false, parSemaineActuel: 75, cadence: { min: 5, max: 10 } })).toBe(21);
    expect(publicationsAPrevoir({ surLeCap: false, actualite: true, parSemaineActuel: 78, cadence: { min: 21, max: 35 } })).toBe(35);
    expect(publicationsAPrevoir({ surLeCap: false, actualite: false, parSemaineActuel: 2, cadence: { min: 5, max: 10 } })).toBe(5);
  });

  it('met plus d’albums seulement quand ils gagnent nettement sur la page', () => {
    const gagne = melangeFormats(entree({ formats: [{ format: 'photo', n: 591, mediane: 19 }, { format: 'carrousel', n: 64, mediane: 30.5 }] }), 21);
    expect(gagne.albumsGagnent).toBe(true);
    expect(gagne.albums).toBe(8);
    const perd = melangeFormats(entree(), 21);
    expect(perd.albumsGagnent).toBe(false);
    expect(perd.albums).toBe(2);
    expect(perd.reels).toBe(3);
  });

  it('répartit la semaine avec un Reel en collaboration, des heures tirées des données et 3 h d’écart', () => {
    const p = construireProgramme(entree());
    expect(p.lundi).toBe('2027-01-04');
    expect(p.dimanche).toBe('2027-01-10');
    expect(p.total).toBe(21);
    expect(p.creneaux).toHaveLength(21);
    expect(p.creneaux.filter((c) => c.format === 'collaboration')).toHaveLength(1);
    expect(p.creneaux.find((c) => c.format === 'collaboration')?.sujet).toContain('Tsidika');
    // La tranche 3 h (5 publications seulement) n'est jamais utilisée : trop peu de données.
    expect(p.creneaux.every((c) => c.heure !== 4)).toBe(true);
    for (const jour of new Set(p.creneaux.map((c) => c.jour))) {
      const heures = p.creneaux.filter((c) => c.jour === jour).map((c) => c.heure as number).sort((a, b) => a - b);
      for (let i = 1; i < heures.length; i += 1) expect((heures[i] as number) - (heures[i - 1] as number)).toBeGreaterThanOrEqual(3);
    }
    // Les Reels tombent sur des jours différents.
    const joursReels = p.creneaux.filter((c) => c.format === 'reel' || c.format === 'collaboration').map((c) => c.jour);
    expect(new Set(joursReels).size).toBe(joursReels.length);
    expect(p.abonnesSemaine).toBe(80);
    expect(p.creneaux[0]?.pourquoi).toMatch(/médiane/);
  });

  it('ne met jamais deux publications à la même heure quand les tranches fiables manquent', () => {
    const p = construireProgramme(entree({ actualite: true, parSemaineActuel: 78, cadence: { min: 21, max: 35 }, partenaire: null }));
    expect(p.total).toBe(35);
    for (const jour of new Set(p.creneaux.map((c) => c.jour))) {
      const heures = p.creneaux.filter((c) => c.jour === jour && c.heure !== null).map((c) => c.heure);
      expect(new Set(heures).size).toBe(heures.length);
    }
    expect(p.creneaux.some((c) => c.pourquoi.startsWith('Heure libre'))).toBe(true);
  });

  it('n’invente ni heure ni sujet sans données', () => {
    const p = construireProgramme(entree({ tranches: [], fortes: [], partenaire: null }));
    expect(p.creneaux.every((c) => c.heure === null)).toBe(true);
    expect(p.creneaux.every((c) => c.inspiration === null)).toBe(true);
    expect(p.creneaux.some((c) => c.sujet.includes('À compléter'))).toBe(true);
    expect(p.manques).toHaveLength(2);
  });
});
