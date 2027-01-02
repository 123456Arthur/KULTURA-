import { describe, it, expect } from 'vitest';
import { calculerObjectif, analyserPage, gainsQuotidiens, seuilPercee, joursEntre, ajouterJours, scoreEngagement, type Publication } from '../src/lib/analyse';

const serie = (valeurs: number[], debut = '2026-11-17') =>
  valeurs.map((abonnes, i) => ({ jour: ajouterJours(debut, i), abonnes }));

const pub = (over: Partial<Publication>): Publication => ({
  id: 'x', publieeAt: '2026-12-01T10:00:00Z', jour: '2026-12-01', heure: 10, jourSemaine: 2, format: 'photo',
  texte: 'Texte', lien: null, reactions: 5, commentaires: 1, partages: 0, impressions: 100, vues: null, aPhoto: true, ...over,
});

describe('Dates', () => {
  it('compte les jours entre deux dates calendaires', () => {
    expect(joursEntre('2026-12-17', '2027-12-31')).toBe(379);
    expect(ajouterJours('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('Objectif et rythme', () => {
  it('calcule le rythme nécessaire et la progression', () => {
    const s = serie([1480, 1903]);
    const o = calculerObjectif({ serie: s, cible: 6300, dateCible: '2027-12-31', aujourdHui: '2026-12-17' });
    expect(o.actuel).toBe(1903);
    expect(o.restant).toBe(4397);
    expect(o.joursRestants).toBe(379);
    expect(o.rythmeRequis).toBeCloseTo(11.6, 1);
    expect(o.progression).toBeCloseTo(30.2, 1);
  });

  it('exclut les percées du rythme de fond', () => {
    // 30 jours : +1 par jour, puis un saut de +192 un jour.
    const valeurs = [1000];
    for (let i = 1; i <= 30; i++) valeurs.push(valeurs[i - 1]! + (i === 15 ? 192 : 1));
    const s = serie(valeurs, '2026-11-17');
    const gains = gainsQuotidiens(s);
    expect(seuilPercee(gains)).toBe(50);
    const o = calculerObjectif({ serie: s, cible: 6000, dateCible: '2027-12-31', aujourdHui: '2026-12-17' });
    expect(o.rythmeObserve).toBeGreaterThan(o.rythmeHorsPic ?? 0);
    expect(o.rythmeHorsPic).toBeCloseTo((30 - 0) / 30 + 0, 1); // 30 jours de +1, le pic est exclu
  });

  it('signale un objectif en retard quand le rythme des 30 derniers jours ne suffit pas (même verdict que Cap 2027)', () => {
    const valeurs = [1480];
    // +2 par jour : environ +4 % par mois, quand il en faut environ +12 % pour passer de 1 520 à 6 300 fin 2027.
    for (let i = 1; i <= 20; i++) valeurs.push(valeurs[i - 1]! + 2);
    const o = calculerObjectif({ serie: serie(valeurs), cible: 6300, dateCible: '2027-12-31', aujourdHui: '2026-12-17' });
    expect(o.verdict).toBe('en_retard');
    expect(o.enRetard).toBe(true);
    expect(o.rythmeTenu).not.toBeNull();
    expect(o.objectifSemaine).toBeGreaterThan(0);
  });

  it('ne juge pas le rythme avec moins de 14 jours de relevés', () => {
    const o = calculerObjectif({ serie: serie([1480, 1490, 1500, 1510]), cible: 6300, dateCible: '2027-12-31', aujourdHui: '2026-12-17' });
    expect(o.verdict).toBe('a_completer');
    expect(o.enRetard).toBeNull();
  });

  it('considère l’objectif tenu quand le rythme suffit', () => {
    const valeurs = [1000];
    for (let i = 1; i <= 30; i++) valeurs.push(valeurs[i - 1]! + 20);
    const o = calculerObjectif({ serie: serie(valeurs), cible: 1700, dateCible: '2027-12-31', aujourdHui: '2026-12-17' });
    expect(o.enRetard).toBe(false);
  });

  it('ne fabrique pas de valeur quand la cible ou la date manquent', () => {
    const o = calculerObjectif({ serie: serie([1480, 1490]), cible: null, dateCible: null, aujourdHui: '2026-12-17' });
    expect(o.restant).toBeNull();
    expect(o.enRetard).toBeNull();
    expect(o.rythmeRequis).toBeNull();
  });
});

describe('Engagement', () => {
  it('ne calcule pas de score quand réactions ou commentaires sont inconnus', () => {
    expect(scoreEngagement({ reactions: 4, commentaires: null })).toBeNull();
    expect(scoreEngagement({ reactions: 4, commentaires: 2 })).toBe(6);
  });
});

describe('Analyse complète', () => {
  it('classe les formats par médiane (8 publications au moins), signale le meilleur et garde « À compléter » hors classement', () => {
    const pubs: Publication[] = [];
    for (let i = 0; i < 8; i++) pubs.push(pub({ id: `v${i}`, format: 'vidéo', reactions: 40, commentaires: 5, jour: ajouterJours('2026-12-01', i) }));
    for (let i = 0; i < 8; i++) pubs.push(pub({ id: `p${i}`, format: 'photo', reactions: 4, commentaires: 0, jour: ajouterJours('2026-12-01', i) }));
    pubs.push(pub({ id: 'z', format: null, reactions: 3, commentaires: 0 }));
    const r = analyserPage({ serie: serie([1480, 1490]), cible: 6300, dateCible: '2027-12-31', aujourdHui: '2026-12-17', publications: pubs });
    expect(r.formats.map((f) => f.format)).toEqual(['vidéo', 'photo']);
    expect(r.insights.some((i) => i.titre.includes('« vidéo » rapporte le plus'))).toBe(true);
    expect(r.top[0]?.publication.format).toBe('vidéo');
    expect(r.qualite.videos).toBe(8);
    expect(r.qualite.videosAvecVues).toBe(0);
  });

  it('produit une percée avec la publication la plus engageante du jour', () => {
    const valeurs = [1000];
    for (let i = 1; i <= 20; i++) valeurs.push(valeurs[i - 1]! + (i === 10 ? 300 : 2));
    const s = serie(valeurs, '2026-11-17');
    const jourPic = s[10]!.jour;
    const pubs = [pub({ id: 'big', jour: jourPic, heure: 18, format: 'vidéo', reactions: 120, commentaires: 30 })];
    const r = analyserPage({ serie: s, cible: 6000, dateCible: '2027-12-31', aujourdHui: '2026-12-17', publications: pubs });
    const percee = r.insights.find((i) => i.niveau === 'percee');
    expect(percee?.titre).toContain(jourPic.split("-").reverse().join("/"));
    expect(percee?.detail).toContain('Corrélation à vérifier');
  });

  it('compte les jours sans publication sur les 14 derniers', () => {
    const r = analyserPage({ serie: serie([1, 2]), cible: null, dateCible: null, aujourdHui: '2026-12-17', publications: [pub({ jour: '2026-12-17' })] });
    expect(r.insights.some((i) => i.titre.startsWith('13 jours sans publication'))).toBe(true);
  });

  it('explique le top avec des raisons vérifiables', () => {
    const pubs = [pub({ id: 'a', reactions: 50, commentaires: 10, texte: 'Quel est votre avis ?' }), pub({ id: 'b', reactions: 2, commentaires: 0 })];
    const r = analyserPage({ serie: serie([1, 2]), cible: null, dateCible: null, aujourdHui: '2026-12-01', publications: pubs });
    expect(r.top[0]?.raisons).toContain('Pose une question au public');
  });
});
