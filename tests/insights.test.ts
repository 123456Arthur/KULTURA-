// Insights des publications : portée et vues, motifs des métriques refusées, reprise sur les captures existantes.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { lireInsightsPost, METRIQUES_INSIGHTS_POST, MetaApiError } from '../src/worker/meta';
import { fusionnerInsights, type LigneIncomplete } from '../src/worker/insights';

const reponse = (status: number, corps: unknown) =>
  new Response(JSON.stringify(corps), { status, headers: { 'content-type': 'application/json' } });

const metriqueDemandee = (url: string | URL) => new URL(String(url)).searchParams.get('metric') ?? '';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Lecture des insights d’une publication', () => {
  it('demande la portée et les vues dans un seul appel', async () => {
    const appels: string[] = [];
    vi.stubGlobal('fetch', async (url: string | URL) => {
      appels.push(metriqueDemandee(url));
      return reponse(200, {
        data: [
          { name: METRIQUES_INSIGHTS_POST.portee, values: [{ value: 120 }] },
          { name: METRIQUES_INSIGHTS_POST.vues, values: [{ value: 150 }] },
        ],
      });
    });

    const lu = await lireInsightsPost('1_2', 'jeton-de-test');

    expect(appels).toEqual([`${METRIQUES_INSIGHTS_POST.portee},${METRIQUES_INSIGHTS_POST.vues}`]);
    expect(lu).toEqual({ reach: 120, views: 150, erreurs: [], transitoire: false });
  });

  it('garde la métrique qui fonctionne quand Meta refuse l’autre, et note son motif', async () => {
    vi.stubGlobal('fetch', async (url: string | URL) => {
      const metrique = metriqueDemandee(url);
      if (metrique.includes(',')) return reponse(400, { error: { message: '(#100) Métrique inconnue' } });
      if (metrique === METRIQUES_INSIGHTS_POST.portee) return reponse(400, { error: { message: '(#100) Métrique retirée' } });
      return reponse(200, { data: [{ name: METRIQUES_INSIGHTS_POST.vues, values: [{ value: 42 }] }] });
    });

    const lu = await lireInsightsPost('1_2', 'jeton-de-test');

    expect(lu.views).toBe(42);
    expect(lu.reach).toBeNull();
    expect(lu.transitoire).toBe(false);
    expect(lu.erreurs).toEqual([{ metrique: METRIQUES_INSIGHTS_POST.portee, motif: '(#100) Métrique retirée' }]);
  });

  it('signale une métrique que Meta ne renvoie pas, au lieu de la compter à 0', async () => {
    vi.stubGlobal('fetch', async () => reponse(200, { data: [] }));

    const lu = await lireInsightsPost('1_2', 'jeton-de-test');

    expect(lu.reach).toBeNull();
    expect(lu.views).toBeNull();
    expect(lu.erreurs).toHaveLength(2);
    expect(lu.erreurs[0]!.motif).toBe('Meta n’a renvoyé aucune valeur');
  });

  it('efface le jeton si Meta le renvoie dans un message d’erreur', async () => {
    vi.stubGlobal('fetch', async () => reponse(400, { error: { message: 'Jeton EAAXYZ123abc refusé' } }));

    const lu = await lireInsightsPost('1_2', 'jeton-de-test');

    expect(lu.erreurs.every((e) => !e.motif.includes('EAAXYZ123abc'))).toBe(true);
    expect(lu.erreurs[0]!.motif).toContain('[jeton masqué]');
  });

  it('une panne de Meta est signalée comme transitoire, sans relire métrique par métrique', async () => {
    const appels = vi.fn(async () => reponse(503, { error: { message: 'Service indisponible' } }));
    vi.stubGlobal('fetch', appels);

    const lu = await lireInsightsPost('1_2', 'jeton-de-test');

    expect(lu.transitoire).toBe(true);
    expect(appels).toHaveBeenCalledTimes(1);
    expect(lu.erreurs).toHaveLength(2);
  });

  it('un jeton invalide (401) est relancé, pour ne pas enregistrer des données incomplètes en silence', async () => {
    vi.stubGlobal('fetch', async () => reponse(401, { error: { message: 'Session expirée' } }));

    await expect(lireInsightsPost('1_2', 'jeton-de-test')).rejects.toBeInstanceOf(MetaApiError);
  });
});

describe('Reprise des insights sur les captures existantes', () => {
  const maintenant = new Date('2027-01-02T10:00:00.000Z');
  const captureSansPortee: LigneIncomplete = {
    likes: 10,
    comments: 2,
    shares: 0,
    reach: null,
    views: null,
    followers_at_capture: 2000,
    donnees_indisponibles: ['reach', 'views'],
    raw_response: { base: {} },
  };

  it('complète la portée et les vues, recalcule le taux sur les abonnés et retire les indisponibles', () => {
    const maj = fusionnerInsights(captureSansPortee, { reach: 400, views: 500, erreurs: [], transitoire: false }, maintenant);

    expect(maj.reach).toBe(400);
    expect(maj.views).toBe(500);
    expect(maj.engagementRate).toBeCloseTo(12 / 2000);
    expect(maj.denominateurType).toBe('abonnes');
    expect(maj.donneesIndisponibles).toEqual([]);
    expect(maj.complete).toBe(true);
  });

  it('ne remplace jamais une valeur déjà enregistrée', () => {
    const maj = fusionnerInsights(
      { ...captureSansPortee, reach: 300 },
      { reach: 999, views: null, erreurs: [{ metrique: METRIQUES_INSIGHTS_POST.vues, motif: 'Refusée' }], transitoire: false },
      maintenant,
    );

    expect(maj.reach).toBe(300);
    expect(maj.views).toBeNull();
    expect(maj.donneesIndisponibles).toEqual(['views']);
    expect(maj.complete).toBe(false);
  });

  it('compte les tentatives et garde le motif de la dernière lecture', () => {
    const maj = fusionnerInsights(
      { ...captureSansPortee, raw_response: { tentatives_insights: 2 } },
      { reach: null, views: null, erreurs: [{ metrique: METRIQUES_INSIGHTS_POST.vues, motif: 'Refusée' }], transitoire: false },
      maintenant,
    );

    expect(maj.raw.tentatives_insights).toBe(3);
    expect(maj.raw.erreurs_insights).toEqual([{ metrique: METRIQUES_INSIGHTS_POST.vues, motif: 'Refusée' }]);
    expect(maj.raw.insights_reprises_le).toBe('2027-01-02T10:00:00.000Z');
  });
});
