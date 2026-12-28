// Tests des règles critiques : délai de 36 h, unicité de capture, backoff, BTC exclue, données manquantes.
import { describe, it, expect } from 'vitest';
import {
  calculerCaptureDue,
  captureEstDue,
  delaiRetry,
  cleIdempotenceCapture,
  captureEstEnRetard,
  DELAI_CAPTURE_MS,
} from '../src/lib/capture';
import { tauxEngagement, progressionAbonnes, statutObjectif, scorePage, scoreRelatif } from '../src/lib/calculs';
import { PAGES_PERIMETRE, pagesAutorisees, estExclue } from '../src/config/pages';

describe('Délai de capture : 36 heures exactement', () => {
  it('vaut 36 heures en millisecondes', () => {
    expect(DELAI_CAPTURE_MS).toBe(36 * 60 * 60 * 1000);
  });

  it('calcule capture_due_at = published_at + 36 h', () => {
    const publie = new Date('2026-12-01T08:00:00Z');
    expect(calculerCaptureDue(publie).toISOString()).toBe('2026-12-02T20:00:00.000Z');
  });

  it('n\'autorise aucune capture une milliseconde avant l\'échéance', () => {
    const due = new Date('2026-12-02T20:00:00.000Z');
    expect(captureEstDue(due, new Date('2026-12-02T19:59:59.999Z'))).toBe(false);
  });

  it('autorise la capture à l\'échéance exacte', () => {
    const due = new Date('2026-12-02T20:00:00.000Z');
    expect(captureEstDue(due, new Date('2026-12-02T20:00:00.000Z'))).toBe(true);
  });

  it('marque la capture en retard si elle s\'exécute après l\'échéance', () => {
    const due = new Date('2026-12-02T20:00:00.000Z');
    expect(captureEstEnRetard(due, new Date('2026-12-03T01:00:00.000Z'))).toBe(true);
    expect(captureEstEnRetard(due, new Date('2026-12-02T20:00:00.000Z'))).toBe(false);
  });
});

describe('Unicité de la capture', () => {
  it('produit une clé d\'idempotence stable pour une même publication', () => {
    expect(cleIdempotenceCapture('abc')).toBe('capture:abc:J+36h');
    expect(cleIdempotenceCapture('abc')).toBe(cleIdempotenceCapture('abc'));
  });

  it('produit une clé différente pour une autre publication', () => {
    expect(cleIdempotenceCapture('abc')).not.toBe(cleIdempotenceCapture('def'));
  });
});

describe('Backoff de réessai : 15 min, 1 h, 6 h, 24 h, puis échec', () => {
  it('suit la séquence prévue', () => {
    expect(delaiRetry(1)).toBe(15 * 60 * 1000);
    expect(delaiRetry(2)).toBe(60 * 60 * 1000);
    expect(delaiRetry(3)).toBe(6 * 60 * 60 * 1000);
    expect(delaiRetry(4)).toBe(24 * 60 * 60 * 1000);
  });

  it('ne planifie plus rien au-delà de 4 échecs', () => {
    expect(delaiRetry(5)).toBeNull();
  });
});

describe('Exclusion de BTC', () => {
  it('ne contient aucune page BTC dans le périmètre', () => {
    expect(PAGES_PERIMETRE.some((p: { code: string; nom: string }) => estExclue(p.code) || estExclue(p.nom))).toBe(false);
  });

  it('retourne exactement 7 pages autorisées', () => {
    expect(pagesAutorisees()).toHaveLength(7);
  });

  it('refuse les variantes de BTC', () => {
    expect(estExclue('btc')).toBe(true);
    expect(estExclue('BTC')).toBe(true);
    expect(estExclue('btc-media')).toBe(true);
    expect(estExclue('BTC Media')).toBe(true);
  });

  it('ne refuse pas les pages légitimes qui contiennent des lettres proches', () => {
    expect(estExclue('tatitra')).toBe(false);
    expect(estExclue('tsidika')).toBe(false);
  });
});

describe('Données manquantes jamais remplacées par zéro', () => {
  it('retourne null si une métrique manque', () => {
    const r = tauxEngagement({ likes: null, comments: 2, shares: 1 }, 100, 50);
    expect(r.engagementRate).toBeNull();
  });

  it('retourne null s\'il n\'existe aucun dénominateur', () => {
    const r = tauxEngagement({ likes: 5, comments: 2, shares: 1 }, null, null);
    expect(r.engagementRate).toBeNull();
    expect(r.denominateurType).toBeNull();
  });

  it('ne compte pas une composante manquante comme zéro dans le score', () => {
    const s = scorePage([
      { nom: 'Abonnés', max: 30, valeur: 30 },
      { nom: 'Engagement', max: 25, valeur: null },
    ]);
    expect(s.score).toBe(100);
    expect(s.partiel).toBe(true);
  });
});

describe('Taux d\'engagement', () => {
  it('se calcule sur les abonnés, même si la portée est connue', () => {
    const r = tauxEngagement({ likes: 10, comments: 5, shares: 5 }, 200, 1000);
    expect(r.engagementRate).toBeCloseTo(0.02);
    expect(r.denominateurType).toBe('abonnes');
  });

  it('reste indisponible sans nombre d\'abonnés, même si la portée est connue', () => {
    const r = tauxEngagement({ likes: 10, comments: 5, shares: 5 }, 200, null);
    expect(r.engagementRate).toBeNull();
    expect(r.denominateurType).toBeNull();
  });
});

describe('Progression et statut', () => {
  it('calcule la progression vers la cible', () => {
    expect(progressionAbonnes(3150, 6300)).toBeCloseTo(50);
  });

  it('renvoie « à compléter » sans dates d\'objectif', () => {
    expect(statutObjectif(50, null, null)).toBe('a_completer');
  });

  it('classe en retard si la progression est très en dessous de l\'attendu', () => {
    const debut = new Date('2026-01-01T00:00:00Z');
    const fin = new Date('2026-12-31T00:00:00Z');
    const milieu = new Date('2026-07-01T00:00:00Z');
    expect(statutObjectif(10, debut, fin, milieu)).toBe('en_retard');
  });
});

describe('Score relatif', () => {
  it('donne le maximum à la meilleure page', () => {
    expect(scoreRelatif(100, 100, 25)).toBe(25);
  });

  it('retourne null si la donnée est absente', () => {
    expect(scoreRelatif(null, 100, 25)).toBeNull();
  });
});
