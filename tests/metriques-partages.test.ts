import { describe, expect, it } from 'vitest';
import { compteursDepuisLecture } from '../src/lib/compteurs';
import { libelleManquant, libelleMetrique, manquantesReelles, texteIndisponibles } from '../src/lib/mesure';

// 09:00 à Madagascar (UTC+3)
const maintenant = new Date('2026-12-27T06:00:00Z');

describe('compteursDepuisLecture', () => {
  it('compte un partage absent comme 0 quand la lecture a réussi', () => {
    expect(compteursDepuisLecture({
      reactions: { summary: { total_count: 8 } },
      comments: { summary: { total_count: 0 } },
    })).toEqual({ likes: 8, comments: 0, shares: 0, indisponibles: [] });
  });

  it('garde le nombre de partages quand Meta le renvoie', () => {
    expect(compteursDepuisLecture({
      reactions: { summary: { total_count: 3 } },
      comments: { summary: { total_count: 1 } },
      shares: { count: 5 },
    }).shares).toBe(5);
  });

  it('ne transforme jamais un J’aime ou un commentaire absent en 0', () => {
    const c = compteursDepuisLecture({ shares: { count: 2 } });
    expect(c.likes).toBeNull();
    expect(c.comments).toBeNull();
    expect(c.indisponibles).toEqual(['likes', 'comments']);
  });
});

describe('libelleManquant', () => {
  it('annonce la date de mesure pour une publication récente', () => {
    expect(libelleManquant({ statut: 'planifiee', echeance: new Date('2026-12-27T12:00:00Z'), maintenant }))
      .toMatch(/^Prévue le 27\/12\s15:00$/);
  });

  it('signale une mesure en retard', () => {
    expect(libelleManquant({ statut: 'en_cours', echeance: new Date('2026-12-25T10:00:00Z'), maintenant }))
      .toBe('En retard');
  });

  it('signale une capture définitivement échouée', () => {
    expect(libelleManquant({ statut: 'echec_definitif', echeance: null, maintenant })).toBe('Mesure non réalisée');
  });

  it('garde « Donnée indisponible » pour une métrique absente d’une publication mesurée', () => {
    expect(libelleManquant({ statut: 'capturee', echeance: null, maintenant })).toBe('Donnée indisponible');
  });
});

describe('manquantesReelles', () => {
  it('retire une métrique qui a une valeur, même si la liste la signale encore', () => {
    expect(manquantesReelles(['shares', 'engagement_rate', 'reach'], { shares: 0, engagement_rate: 0.006, reach: null }))
      .toEqual(['reach']);
  });

  it('garde une métrique absente des valeurs fournies', () => {
    expect(manquantesReelles(['impressions'], { likes: 3 })).toEqual(['impressions']);
  });
});

describe('métriques indisponibles', () => {
  it('nomme les métriques en français', () => {
    expect(libelleMetrique('reach')).toBe('Portée');
    expect(libelleMetrique('followers_at_capture')).toBe('Abonnés à la capture');
    expect(libelleMetrique('cle_inconnue')).toBe('cle_inconnue');
  });

  it('liste les métriques absentes d’une publication mesurée', () => {
    expect(texteIndisponibles(['views', 'reach'], { statut: 'capturee', echeance: null, maintenant }))
      .toBe('Vues, Portée');
  });

  it('indique l’heure de mesure prévue pour une publication récente', () => {
    expect(texteIndisponibles([], { statut: 'planifiee', echeance: new Date('2026-12-27T12:00:00Z'), maintenant }))
      .toMatch(/^En attente de mesure, prévue le 27\/12\/2026\s15:00$/);
  });
});
