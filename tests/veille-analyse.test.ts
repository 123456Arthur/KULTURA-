import { describe, expect, it } from 'vitest';
import { construireAtelier, type PublicationAtelier } from '../src/lib/atelier';
import { analyserConcurrent, type PublicationConcurrente } from '../src/lib/veille-analyse';

function notre(over: Partial<PublicationAtelier> & { id: string }): PublicationAtelier {
  return {
    publieeAt: '2026-12-01T10:00:00.000Z',
    format: 'photo',
    texte: 'Une phrase sans signe.',
    lien: null,
    reactions: 10,
    commentaires: 0,
    partages: 0,
    vues: null,
    aPhoto: false,
    ...over,
  };
}

function concurrente(over: Partial<PublicationConcurrente> & { id: string }): PublicationConcurrente {
  return {
    publieeAt: '2026-12-01T10:00:00.000Z',
    format: 'photo',
    accroche: 'Une phrase sans signe.',
    lien: null,
    likes: 10,
    comments: 0,
    shares: 0,
    abonnesAuMoment: null,
    ...over,
  };
}

/** Notre page : six accroches avec « ? » et six sans, aux réactions données. */
function pageAvecQuestions(reactionsQuestion: number, reactionsSans: number) {
  return construireAtelier([
    ...Array.from({ length: 6 }, (_, i) => notre({ id: `q${i}`, texte: 'Pourquoi ? Dites-le.', reactions: reactionsQuestion })),
    ...Array.from({ length: 6 }, (_, i) => notre({ id: `s${i}`, texte: 'Une phrase sans signe.', reactions: reactionsSans })),
  ]);
}

describe('analyse d’un concurrent', () => {
  it('sans page rattachée : « À compléter » et aucune piste inventée', () => {
    const a = analyserConcurrent({
      concurrent: { nom: 'Concurrent', abonnesActuels: 1000 },
      publications: [concurrente({ id: 'c1', abonnesAuMoment: 900 })],
      page: null,
    });
    expect(a.pistes).toEqual([]);
    expect(a.pageComparee).toBeNull();
    expect(a.manques.some((m) => m.startsWith('Comparaison avec notre page : À compléter'))).toBe(true);
  });

  it('sans publication saisie : demande la saisie, sans chiffre inventé', () => {
    const a = analyserConcurrent({
      concurrent: { nom: 'Concurrent', abonnesActuels: null },
      publications: [],
      page: { nom: 'Natiora Kely', donnees: pageAvecQuestions(40, 10) },
    });
    expect(a.nombreSaisies).toBe(0);
    expect(a.meilleure).toBeNull();
    expect(a.tauxMoyen).toBeNull();
    expect(a.pistes).toEqual([]);
    expect(a.manques.some((m) => m.startsWith('Publications : aucune saisie'))).toBe(true);
    expect(a.manques.some((m) => m.startsWith('Abonnés : À compléter'))).toBe(true);
  });

  it('le taux ne se calcule qu’avec les abonnés du moment', () => {
    const a = analyserConcurrent({
      concurrent: { nom: 'Concurrent', abonnesActuels: 5000 },
      publications: [
        concurrente({ id: 'a', likes: 100, comments: 10, shares: 5, abonnesAuMoment: 1000 }),
        concurrente({ id: 'b', likes: 300, comments: 0, shares: 0, abonnesAuMoment: null }),
      ],
      page: null,
    });
    expect(a.nombreAvecTaux).toBe(1);
    expect(a.meilleure?.id).toBe('a');
    expect(a.meilleure?.critere).toBe('taux');
    expect(a.manques.some((m) => m.startsWith('Taux d’engagement : À compléter pour 1 publication'))).toBe(true);
  });

  it('sans abonnés du moment : classe par réactions et commentaires, et le dit', () => {
    const a = analyserConcurrent({
      concurrent: { nom: 'Concurrent', abonnesActuels: 3000 },
      publications: [concurrente({ id: 'x', likes: 10, comments: 1 }), concurrente({ id: 'y', likes: 50, comments: 5 })],
      page: null,
    });
    expect(a.tauxMoyen).toBeNull();
    expect(a.meilleure?.id).toBe('y');
    expect(a.meilleure?.critere).toBe('reactions_commentaires');
    expect(a.meilleure?.valeur).toBe(55);
  });

  it('copier : un trait qui réussit chez nous et que le concurrent utilise', () => {
    const a = analyserConcurrent({
      concurrent: { nom: 'Concurrent', abonnesActuels: 5000 },
      publications: [
        concurrente({ id: 'c1', accroche: 'Pourquoi tant de gens aiment ça ?' }),
        concurrente({ id: 'c2', accroche: 'Une phrase sans signe.' }),
      ],
      page: { nom: 'Natiora Kely', donnees: pageAvecQuestions(40, 10) },
    });
    const piste = a.pistes.find((p) => p.genre === 'copier');
    expect(piste?.titre.startsWith('Copier : ')).toBe(true);
    expect(piste?.detail).toContain('Natiora Kely');
    expect(piste?.detail).toContain('Concurrent');
  });

  it('tester : un trait qui réussit chez nous et que le concurrent n’utilise pas', () => {
    const a = analyserConcurrent({
      concurrent: { nom: 'Concurrent', abonnesActuels: 5000 },
      publications: [concurrente({ id: 'c1', accroche: 'Une phrase sans signe.' })],
      page: { nom: 'Natiora Kely', donnees: pageAvecQuestions(40, 10) },
    });
    expect(a.pistes.some((p) => p.genre === 'tester' && p.titre.startsWith('Tester : '))).toBe(true);
    expect(a.pistes.some((p) => p.genre === 'copier')).toBe(false);
  });

  it('améliorer : un trait qui recule chez nous et que le concurrent utilise', () => {
    const a = analyserConcurrent({
      concurrent: { nom: 'Concurrent', abonnesActuels: 5000 },
      publications: [concurrente({ id: 'c1', accroche: 'Pourquoi ce choix ?' })],
      page: { nom: 'Natiora Kely', donnees: pageAvecQuestions(10, 40) },
    });
    const piste = a.pistes.find((p) => p.genre === 'ameliorer');
    expect(piste?.titre.startsWith('Améliorer : ')).toBe(true);
    expect(piste?.detail).toContain('ne le copiez pas tel quel');
  });

  it('pas assez de comparaisons : « À compléter », aucune piste', () => {
    const a = analyserConcurrent({
      concurrent: { nom: 'Concurrent', abonnesActuels: 5000 },
      publications: [concurrente({ id: 'c1', accroche: 'Pourquoi ?' })],
      page: {
        nom: 'Natiora Kely',
        donnees: construireAtelier([notre({ id: 'a', texte: 'Pourquoi ?' }), notre({ id: 'b', texte: 'Autre' })]),
      },
    });
    expect(a.pistes).toEqual([]);
    expect(a.manques.some((m) => m.startsWith('Pistes : aucune comparaison fiable'))).toBe(true);
  });

  it('comparaison fiable mais aucun trait au seuil : le dit, sans parler de comparaison absente', () => {
    const a = analyserConcurrent({
      concurrent: { nom: 'Concurrent', abonnesActuels: 5000 },
      publications: [concurrente({ id: 'c1', accroche: 'Pourquoi ?' })],
      page: { nom: 'Natiora Kely', donnees: pageAvecQuestions(10, 10) },
    });
    expect(a.pistes).toEqual([]);
    expect(a.manques.some((m) => m.startsWith('Pistes : aucun trait ne dépasse'))).toBe(true);
    expect(a.manques.some((m) => m.startsWith('Pistes : aucune comparaison fiable'))).toBe(false);
  });

  it('sans nombre de partages : pas de taux, et le manque dit quoi compléter', () => {
    const a = analyserConcurrent({
      concurrent: { nom: 'Concurrent', abonnesActuels: 5000 },
      publications: [concurrente({ id: 'p', likes: 40, comments: 2, shares: null, abonnesAuMoment: 1000 })],
      page: null,
    });
    expect(a.nombreAvecTaux).toBe(0);
    expect(a.manques.some((m) => m.includes('nombre de partages'))).toBe(true);
  });
});
