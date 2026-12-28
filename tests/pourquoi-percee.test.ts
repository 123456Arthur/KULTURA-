// Pourquoi une publication a performé : verdict, constats chiffrés, fuseau de Madagascar, données à compléter.
import { describe, it, expect } from 'vitest';
import { analyserPublication, construireReference, heureLocale, jourLocal, mediane, type EntreePublication, type LignePourReference } from '../src/lib/pourquoi-percee';

// Référence de test : 10 publications à 10 % d'engagement, publiées à 9 h (Madagascar) le dimanche, format photo.
// 06:00 UTC = 09:00 à Madagascar (UTC+3 toute l'année). Le 27 décembre 2026 est un dimanche.
const dimanche9h = new Date('2026-12-27T06:00:00Z');
const reference = (): LignePourReference[] =>
  Array.from({ length: 10 }, () => ({ publieLe: dimanche9h, format: 'photo', taux: 0.1 }));

const publication = (surcharge: Partial<EntreePublication> = {}): EntreePublication => ({
  format: 'photo',
  legende: 'Une première phrase claire, avec un chiffre : 42 élèves formés.\nDétails utiles pour le lecteur.\nCommentez ci-dessous, partagez si ça vous parle.',
  publieLe: dimanche9h,
  likes: 12,
  comments: 4,
  shares: 3,
  taux: 0.1,
  ...surcharge,
});

const facteur = (analyse: ReturnType<typeof analyserPublication>, cle: string) => analyse.facteurs.find((f) => f.cle === cle);

describe('Fuseau et médiane', () => {
  it('lit l’heure et le jour à Madagascar, quel que soit le fuseau du serveur', () => {
    expect(heureLocale(dimanche9h)).toBe(9);
    expect(jourLocal(dimanche9h)).toBe(0);
  });

  it('calcule la médiane d’un nombre pair et impair de valeurs', () => {
    expect(mediane([3, 1, 2])).toBe(2);
    expect(mediane([4, 1, 3, 2])).toBe(2.5);
    expect(mediane([])).toBeNull();
  });
});

describe('Verdict par rapport à la page', () => {
  it('une publication à 1,5 fois la médiane ou plus est percée', () => {
    const analyse = analyserPublication(publication({ taux: 0.15 }), construireReference(reference()));
    expect(analyse.verdict).toBe('percee');
    expect(analyse.resume).toContain('Publication percée');
  });

  it('une publication sous les trois quarts de la médiane est sous la moyenne', () => {
    const analyse = analyserPublication(publication({ taux: 0.05 }), construireReference(reference()));
    expect(analyse.verdict).toBe('sous_la_moyenne');
  });

  it('les seuils tiennent aux limites : 1,5 fois est percée, 0,75 fois n’est pas sous la moyenne', () => {
    const percee = analyserPublication(publication({ taux: 0.15 }), construireReference(reference()));
    expect(percee.verdict).toBe('percee');
    expect(percee.resume).toContain('1,5 fois');
    const limite = analyserPublication(publication({ taux: 0.075 }), construireReference(reference()));
    expect(limite.verdict).toBe('au_niveau');
  });

  it('sans assez de publications de référence, le verdict reste à compléter', () => {
    const analyse = analyserPublication(publication({ taux: 0.3 }), construireReference(reference().slice(0, 3)));
    expect(analyse.verdict).toBe('a_completer');
    expect(analyse.resume).toContain('Pas encore assez de publications');
  });

  it('sans taux mesuré, le verdict reste à compléter : jamais un verdict inventé', () => {
    const analyse = analyserPublication(publication({ taux: null }), construireReference(reference()));
    expect(analyse.verdict).toBe('a_completer');
  });
});

describe('Constats du texte', () => {
  it('signale une accroche trop longue, car Facebook la coupe sur mobile', () => {
    const longue = 'x'.repeat(130);
    const analyse = analyserPublication(publication({ legende: longue }), construireReference(reference()));
    expect(facteur(analyse, 'accroche')?.statut).toBe('point_faible');
  });

  it('reconnaît une question ou un chiffre dans une accroche bien dimensionnée', () => {
    const analyse = analyserPublication(publication(), construireReference(reference()));
    expect(facteur(analyse, 'accroche')?.statut).toBe('atout');
  });

  it('signale l’absence d’appel à l’action', () => {
    const analyse = analyserPublication(
      publication({ legende: 'Une première phrase suffisamment longue pour être lue.\nUne seconde ligne qui raconte la journée.' }),
      construireReference(reference()),
    );
    expect(facteur(analyse, 'appel')?.statut).toBe('point_faible');
  });

  it('reconnaît un appel à l’action en fin de texte', () => {
    const analyse = analyserPublication(publication(), construireReference(reference()));
    expect(facteur(analyse, 'appel')?.statut).toBe('atout');
  });

  it('signale plus de dix emojis comme un point faible', () => {
    const analyse = analyserPublication(publication({ legende: '😀😀😀😀😀😀😀😀😀😀😀 Une annonce importante pour tous les élèves, à lire.' }), construireReference(reference()));
    expect(facteur(analyse, 'emojis')?.statut).toBe('point_faible');
  });

  it('une photo ou une vidéo n’est pas encore analysée : le constat le dit', () => {
    const analyse = analyserPublication(publication(), construireReference(reference()));
    expect(facteur(analyse, 'image')?.statut).toBe('a_completer');
  });
});

describe('Créneaux et format', () => {
  it('compare l’heure à Madagascar avec les publications de la même heure', () => {
    // Un créneau nettement meilleur est listé ; un créneau dans la moyenne reste masqué (facteur neutre).
    const ref = construireReference([
      ...Array.from({ length: 5 }, () => ({ publieLe: dimanche9h, format: 'photo', taux: 0.3 })),
      ...Array.from({ length: 5 }, () => ({ publieLe: new Date('2026-12-26T12:00:00Z'), format: 'photo', taux: 0.05 })),
    ]);
    const analyse = analyserPublication(publication({ taux: 0.1 }), ref);
    const heure = facteur(analyse, 'heure');
    expect(heure?.constat).toContain('à 9 h');
    expect(heure?.constat).toContain('5 publications');
    expect(analyserPublication(publication({ taux: 0.1 }), construireReference(reference())).facteurs.some((f) => f.cle === 'heure')).toBe(false);
  });

  it('sans assez de publications dans un créneau, la comparaison reste à compléter', () => {
    const ref = construireReference([
      ...reference().slice(0, 2),
      { publieLe: new Date('2026-12-26T12:00:00Z'), format: 'photo', taux: 0.1 },
    ]);
    const analyse = analyserPublication(publication(), ref);
    expect(facteur(analyse, 'heure')?.statut).toBe('a_completer');
  });

  it('un créneau nettement plus performant est un atout', () => {
    const ref = construireReference([
      ...Array.from({ length: 5 }, () => ({ publieLe: dimanche9h, format: 'photo', taux: 0.3 })),
      ...Array.from({ length: 5 }, () => ({ publieLe: new Date('2026-12-26T12:00:00Z'), format: 'photo', taux: 0.05 })),
    ]);
    const analyse = analyserPublication(publication({ taux: 0.1 }), ref);
    expect(facteur(analyse, 'heure')?.statut).toBe('atout');
  });
});
