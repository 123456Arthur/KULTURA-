import { describe, expect, it } from 'vitest';
import {
  construireProgramme, estSujetDate, lundiAProgrammer, melangeFormats, publicationsAPrevoir, reelsDeLaSemaine,
  type EntreeProgramme, type PublicationForte,
} from '../src/lib/programme-semaine';

function forte(i: number, format = 'photo'): PublicationForte {
  return { id: `p${i}`, accroche: `Sujet ${i}`, format, score: 100 - i, partages: 2, lien: null, publieeAt: '2026-12-10T10:00:00.000Z' };
}

function entree(over: Partial<EntreeProgramme> = {}): EntreeProgramme {
  return {
    nom: 'Page test', aujourdHui: '2027-01-01', surLeCap: false, actualite: false, tresAmbitieux: true, actuel: 2200,
    objectifSemaine: 80, parSemaineActuel: 72, cadence: { min: 5, max: 10 }, partenaire: 'Tsidika',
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

  it('écarte les sujets datés et ne refait jamais le même sujet le même jour', () => {
    expect(estSujetDate('TOMBAN’NY TOETRY NY ANDRO | 29 Novambra')).toBe(true);
    expect(estSujetDate('La magie de Noël à Antananarivo')).toBe(true);
    expect(estSujetDate('Résultats du 25/12')).toBe(true);
    expect(estSujetDate('Personne ne te doit rien : prends ta vie en main')).toBe(false);
    const fortes = [forte(0), { ...forte(1), accroche: 'Météo du 11 décembre' }, forte(2), forte(3)];
    const p = construireProgramme(entree({ fortes }));
    const sujets = p.creneaux.map((c) => c.inspiration?.id ?? null);
    expect(sujets).not.toContain('p1'); // sujet daté écarté
    for (const jour of new Set(p.creneaux.map((c) => c.jour))) {
      const duJour = p.creneaux.filter((c) => c.jour === jour && c.inspiration).map((c) => c.inspiration?.id);
      expect(new Set(duJour).size).toBe(duJour.length);
    }
    // Chaque sujet deux fois au plus dans la semaine ; le reste est « À compléter », jamais inventé.
    const compte = new Map<string, number>();
    for (const id of sujets) if (id) compte.set(id, (compte.get(id) ?? 0) + 1);
    expect(Math.max(...compte.values())).toBeLessThanOrEqual(2);
    expect(p.creneaux.some((c) => /À compléter/.test(c.sujet))).toBe(true);
  });

  it('annonce le nombre de Reels réellement prévu et compare vidéos et photos sur les chiffres de la page', () => {
    expect(reelsDeLaSemaine(21, true)).toBe(3);
    expect(reelsDeLaSemaine(10, true)).toBe(2);
    expect(reelsDeLaSemaine(1, false)).toBe(1);
    // Une page qui fait déjà 7,5 vidéos par semaine en garde 8 (jamais moins qu'elle n'en fait), au plus la moitié de la semaine.
    expect(reelsDeLaSemaine(21, true, 7.5)).toBe(8);
    expect(reelsDeLaSemaine(10, true, 9)).toBe(5);
    const p = construireProgramme(entree({ formats: [{ format: 'photo', n: 600, mediane: 10 }, { format: 'vidéo', n: 40, mediane: 14 }] }));
    const reel = p.creneaux.find((c) => c.format === 'reel');
    expect(reel?.pourquoi).toContain(`Test Reels : ${p.reels} par semaine`);
    expect(reel?.pourquoi).toContain('au moins autant de réactions que les photos (médiane 14,0 contre 10,0)');
    const sansVideo = construireProgramme(entree());
    expect(sansVideo.creneaux.find((c) => c.format === 'reel')?.pourquoi).toContain('pas encore assez de vidéos mesurées');
  });

  it('place chaque créneau à l’heure où la page publie le plus dans la tranche', () => {
    const p = construireProgramme(entree({ tranches: [{ debut: 3, n: 40, mediane: 20, heureType: 5 }, { debut: 12, n: 40, mediane: 12, heureType: 12 }] }));
    const heures = new Set(p.creneaux.map((c) => c.heure).filter((h) => h !== null));
    expect(heures.has(5)).toBe(true);
    expect(heures.has(4)).toBe(false);
  });

  it('ne fait passer une heure devant qu’avec 20 % d’écart, et le dit quand aucune ne se détache', () => {
    const serrees = [{ debut: 9, n: 264, mediane: 11 }, { debut: 12, n: 119, mediane: 11 }, { debut: 15, n: 152, mediane: 11.5 }];
    const p = construireProgramme(entree({ tranches: serrees }));
    expect(p.heuresSeDetachent).toBe(false);
    // À égalité, la tranche la plus utilisée (la mieux mesurée) passe d'abord.
    expect(p.heures[0]).toBe(10);
    expect(p.reperes.some((r) => r.startsWith('Heures : aucune tranche'))).toBe(true);
    const nette = construireProgramme(entree({ tranches: [{ debut: 18, n: 40, mediane: 20 }, { debut: 9, n: 200, mediane: 11 }] }));
    expect(nette.heuresSeDetachent).toBe(true);
    expect(nette.heures[0]).toBe(19);
  });

  it('garde au moins 2 h entre deux créneaux d’une journée, même avec les heures habituelles', () => {
    // 8 h et 9 h : trop proches, les deux tranches reprennent leur milieu (7 h et 10 h).
    const p = construireProgramme(entree({
      tranches: [{ debut: 6, n: 40, mediane: 20, heureType: 8 }, { debut: 9, n: 40, mediane: 15, heureType: 9 }, { debut: 15, n: 40, mediane: 12, heureType: 16 }],
    }));
    for (const jour of new Set(p.creneaux.map((c) => c.jour))) {
      const heures = p.creneaux.filter((c) => c.jour === jour && c.heure !== null).map((c) => c.heure as number).sort((x, y) => x - y);
      for (let i = 1; i < heures.length; i += 1) expect((heures[i] as number) - (heures[i - 1] as number)).toBeGreaterThanOrEqual(2);
    }
    expect(new Set(p.creneaux.map((c) => c.heure))).toEqual(new Set([7, 10, 16]));
    // Les heures du programme, de la meilleure tranche à la moins bonne : ce que reprennent le Coach et les agents.
    expect(p.heures).toEqual([7, 10, 16]);
  });

  it('reconnaît les sujets datés écrits en lettres stylisées, en malgache ou avec une année', () => {
    expect(estSujetDate('𝗡𝗼𝗲̈𝗹 ho an’ny ankizy')).toBe(true);
    expect(estSujetDate('Toetr’andro : orana be')).toBe(true);
    expect(estSujetDate('ANDROANY ihany !')).toBe(true);
    expect(estSujetDate('Alerte météo sur la côte Est')).toBe(true);
    expect(estSujetDate('MISS AFRICA 2026 : la finale')).toBe(true);
    expect(estSujetDate('🌪️ METY HISY FIKORONTANAN’NY TOETRA’NDRO ANY AVARATRA')).toBe(true);
    expect(estSujetDate('🔴 FAMPITANDREMANA MILOKO MENA ANY ANDROY')).toBe(true);
    expect(estSujetDate('MIHENA NY HERIN’NY ANDRO RATSY ANY SAVA')).toBe(true);
    expect(estSujetDate('Les 5 erreurs qui bloquent ta croissance')).toBe(false);
  });

  it('ne reprend pas deux fois le même sujet et laisse les sujets de la semaine passée pour la fin', () => {
    const fortes = [
      { ...forte(0), accroche: 'Le secret des entrepreneurs qui durent' },
      { ...forte(1), accroche: 'Le secret des entrepreneurs qui durent (partie 2)' },
      forte(2), forte(3), forte(4),
    ];
    const sans = construireProgramme(entree({ fortes }));
    expect(sans.creneaux.map((c) => c.inspiration?.id)).not.toContain('p1'); // doublon du sujet p0
    // Le meilleur sujet va d'abord au Reel en collaboration ; s'il servait déjà la semaine passée, le suivant prend sa place.
    expect(sans.creneaux.find((c) => c.format === 'collaboration')?.inspiration?.id).toBe('p0');
    // p0 servait la semaine passée : il passe après les autres (ici son double p1, gardé à sa place, puis p2…).
    const avec = construireProgramme(entree({ fortes, sujetsRecents: ['p0'] }));
    const ids = avec.creneaux.map((c) => c.inspiration?.id);
    expect(avec.creneaux.find((c) => c.format === 'collaboration')?.inspiration?.id).not.toBe('p0');
    expect(ids).not.toContain('p0');
  });

  it('sur une page d’actualité, propose l’actualité du jour dans le genre des sujets forts, sans republier une nouvelle', () => {
    const p = construireProgramme(entree({ actualite: true, cadence: { min: 21, max: 35 }, parSemaineActuel: 80 }));
    const photo = p.creneaux.find((c) => c.format === 'photo');
    expect(photo?.sujet).toContain('actualité du jour');
    expect(photo?.sujet).not.toContain('nouvelle version');
  });

  it('signale à la grande page les Reels que les petites pages lui proposent', () => {
    const p = construireProgramme(entree({ nom: 'Tsidika', partenaire: null, collaborationsRecues: ['Natiora Kely', 'Tetik’asako'] }));
    expect(p.reperes.some((r) => r.includes('Natiora Kely, Tetik’asako vous proposent'))).toBe(true);
  });

  it('ne cite la règle des albums sous 10 000 abonnés qu’aux pages qui en ont moins', () => {
    const petite = construireProgramme(entree({ actuel: 2200 }));
    const grande = construireProgramme(entree({ actuel: 51000 }));
    const album = (p: ReturnType<typeof construireProgramme>) => p.creneaux.find((c) => c.format === 'album')?.pourquoi ?? '';
    expect(album(petite)).toContain('sous 10 000 abonnés');
    expect(album(grande)).not.toContain('sous 10 000 abonnés');
  });
});
