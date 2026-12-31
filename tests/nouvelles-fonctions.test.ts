import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { publicationForte, solutionAlerte, MIN_AUTRES, SEUIL_FORTE, JOURS_ALERTE_FORTE } from '../src/lib/alertes';
import { facteursImage, FACTEUR_IMAGE_ABSENTE, type StatsImage } from '../src/lib/image-facteurs';
import { mesurerImage } from '../src/lib/image-stats';
import { analyserPublication, construireReference, type LignePourReference } from '../src/lib/pourquoi-percee';
import { analyserImageIA, consigneAnalyseIA, URL_API_IA } from '../src/lib/analyse-ia';
import { validerConcurrent, validerPublicationConcurrente, tauxConcurrent } from '../src/lib/veille';
import { titreIdeePercee, descriptionIdeePercee, objectifIdeePercee, ideesPercees, ideeFormat, MAX_IDEES_PAR_PAGE, type SourcePercee } from '../src/lib/idees-auto';
import { joursDepuis, recommandationsRapport, type EntreeRapport } from '../src/lib/rapport';
import { analyserPage } from '../src/lib/analyse';

const net: StatsImage = { largeur: 1080, hauteur: 1350, ratio: 0.8, luminosite: 0.5, contraste: 0.3, nettete: 400 };
const trouve = <T extends { cle: string }>(liste: T[], cle: string): T | undefined => liste.find((f) => f.cle === cle);

describe('alertes : règle « publication forte » recalibrée', () => {
  it('exige 3 fois la moyenne et au moins 10 autres publications', () => {
    expect(SEUIL_FORTE).toBe(3);
    expect(MIN_AUTRES).toBe(10);
    const autres = Array.from({ length: 10 }, () => 0.02);
    expect(publicationForte(0.06, autres)).toBe(true);
    expect(publicationForte(0.05, autres)).toBe(false);
    expect(publicationForte(0.2, Array.from({ length: 9 }, () => 0.02))).toBe(false);
  });

  it('fixe une durée d’alerte de 7 jours', () => {
    expect(JOURS_ALERTE_FORTE).toBe(7);
  });

  it('donne une solution concrète pour chaque type connu, jamais vide', () => {
    for (const type of ['collecte_arretee', 'base_expiration', 'page_silencieuse', 'objectif_en_retard', 'publication_forte', 'capture_tardive', 'donnee_indisponible']) {
      const texte = solutionAlerte(type);
      expect(texte.length).toBeGreaterThan(40);
      expect(texte).not.toContain('undefined');
    }
    expect(solutionAlerte('type_inconnu')).toContain('Ouvrez le détail');
  });
});

describe('image : règles de cadrage, lumière et netteté', () => {
  it('reconnaît le portrait 4:5 comme un atout de cadrage', () => {
    const f = trouve(facteursImage(net, 'meta'), 'image-cadrage');
    expect(f?.statut).toBe('atout');
  });

  it('signale une capture trop petite, mais jamais une miniature Meta', () => {
    const petite = { ...net, largeur: 600, ratio: 0.8 };
    expect(trouve(facteursImage(petite, 'capture'), 'image-cadrage')?.statut).toBe('point_faible');
    expect(trouve(facteursImage(petite, 'meta'), 'image-cadrage')?.statut).toBe('atout');
  });

  it('signale une image sombre, une image très claire et un contraste faible', () => {
    expect(trouve(facteursImage({ ...net, luminosite: 0.1 }, 'meta'), 'image-lumiere')?.statut).toBe('point_faible');
    expect(trouve(facteursImage({ ...net, luminosite: 0.95 }, 'meta'), 'image-lumiere')?.statut).toBe('point_faible');
    expect(trouve(facteursImage({ ...net, contraste: 0.05 }, 'meta'), 'image-nettete')?.statut).toBe('point_faible');
  });

  it('ne renvoie jamais un constat neutre', () => {
    const neutre = facteursImage({ ...net, ratio: 1.91, luminosite: 0.5, contraste: 0.14, nettete: 120 }, 'meta');
    expect(neutre.every((f) => f.statut !== 'neutre')).toBe(true);
  });

  it('garde « À compléter » quand aucune image n’existe', () => {
    expect(FACTEUR_IMAGE_ABSENTE.statut).toBe('a_completer');
  });

  it('mesure réellement une image JPEG 4:5 générée', async () => {
    const octets = await sharp({ create: { width: 1080, height: 1350, channels: 3, background: { r: 128, g: 128, b: 128 } } }).jpeg().toBuffer();
    const stats = await mesurerImage(octets);
    expect(stats.largeur).toBe(1080);
    expect(stats.hauteur).toBe(1350);
    expect(stats.ratio).toBeCloseTo(0.8, 2);
    expect(stats.luminosite).toBeGreaterThan(0.45);
    expect(stats.luminosite).toBeLessThan(0.55);
    expect(stats.contraste).toBeLessThan(0.05);
  });

  it('détecte le contraste et les contours d’une image tramée', async () => {
    const largeur = 400;
    const hauteur = 500;
    const pixels = Buffer.alloc(largeur * hauteur);
    for (let y = 0; y < hauteur; y += 1) for (let x = 0; x < largeur; x += 1) pixels[y * largeur + x] = (x + y) % 2 === 0 ? 0 : 255;
    const octets = await sharp(pixels, { raw: { width: largeur, height: hauteur, channels: 1 } }).png().toBuffer();
    const stats = await mesurerImage(octets);
    expect(stats.contraste).toBeGreaterThan(0.9);
    expect(stats.nettete).toBeGreaterThan(250);
  });

  it('ajoute les constats image à l’analyse d’une publication, sans changer l’analyse sans image', () => {
    const ref = construireReference(Array.from({ length: 8 }, (_, i): LignePourReference => ({ publieLe: new Date(`2026-12-0${(i % 6) + 1}T10:00:00Z`), format: 'photo', taux: 0.02 })));
    const base = { format: 'photo', legende: 'Découvrez-vous ?', publieLe: new Date('2026-12-02T10:00:00Z'), likes: 10, comments: 2, shares: 1, taux: 0.08 };
    const sans = analyserPublication(base, ref);
    expect(trouve(sans.facteurs, 'image')?.statut).toBe('a_completer');
    const avec = analyserPublication(base, ref, { stats: { ...net, luminosite: 0.1 }, origine: 'capture' });
    expect(trouve(avec.facteurs, 'image')).toBeUndefined();
    expect(trouve(avec.facteurs, 'image-lumiere')?.statut).toBe('point_faible');
  });
});

describe('analyse IA : optionnelle et sans fuite de clé', () => {
  const image = { octets: Buffer.from('jpeg'), mime: 'image/jpeg', contexte: 'page test' };

  it('ne fait aucun appel réseau sans clé', async () => {
    const espion = vi.fn();
    const r = await analyserImageIA(image, {}, espion as unknown as typeof fetch);
    expect(espion).not.toHaveBeenCalled();
    expect(r.statut).toBe('a_completer');
  });

  it('envoie la clé dans l’en-tête, jamais dans le résultat', async () => {
    const cle = 'cle-de-test-000000000000';
    const faux = vi.fn(async () => new Response(JSON.stringify({ content: [{ type: 'text', text: '• Cadrage net.' }] }), { status: 200 }));
    const r = await analyserImageIA(image, { ANTHROPIC_API_KEY: cle }, faux as unknown as typeof fetch);
    expect(r).toEqual({ statut: 'ok', texte: '• Cadrage net.', modele: 'claude-haiku-5-5' });
    const [url, init] = faux.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(URL_API_IA);
    expect((init.headers as Record<string, string>)['x-api-key']).toBe(cle);
    expect(JSON.stringify(r)).not.toContain(cle);
  });

  it('traduit une panne en message clair', async () => {
    const panne = vi.fn(async () => new Response('erreur', { status: 500 }));
    const r = await analyserImageIA(image, { ANTHROPIC_API_KEY: 'x' }, panne as unknown as typeof fetch);
    expect(r.statut).toBe('a_completer');
    if (r.statut === 'a_completer') expect(r.raison).toContain('code 500');
    const coupure = vi.fn(async () => { throw new Error('réseau'); });
    const r2 = await analyserImageIA(image, { ANTHROPIC_API_KEY: 'x' }, coupure as unknown as typeof fetch);
    expect(r2.statut).toBe('a_completer');
  });

  it('refuse un format non pris en charge sans appel', async () => {
    const espion = vi.fn();
    const r = await analyserImageIA({ ...image, mime: 'image/tiff' }, { ANTHROPIC_API_KEY: 'x' }, espion as unknown as typeof fetch);
    expect(espion).not.toHaveBeenCalled();
    expect(r.statut).toBe('a_completer');
  });

  it('demande des conseils sans chiffres inventés', () => {
    expect(consigneAnalyseIA('x')).toContain('N’invente aucun chiffre');
  });
});

describe('veille concurrentielle : saisie et taux', () => {
  const domaines = ['Nature', 'Nouvelles malgaches'];

  it('accepte un concurrent dans un domaine connu', () => {
    const r = validerConcurrent({ nom: 'WWF Madagascar', domaine: 'Nature', url: 'https://wwf.panda.org/wwf_offices/madagascar' }, domaines);
    expect(r.ok).toBe(true);
  });

  it('refuse un domaine inconnu, une adresse non http et un nom trop court', () => {
    expect(validerConcurrent({ nom: 'Test', domaine: 'Inconnu' }, domaines).ok).toBe(false);
    expect(validerConcurrent({ nom: 'Test', domaine: 'Nature', url: 'ftp://exemple.mg' }, domaines).ok).toBe(false);
    expect(validerConcurrent({ nom: 'a', domaine: 'Nature' }, domaines).ok).toBe(false);
  });

  it('exige une date pour une publication concurrente et un format connu', () => {
    expect(validerPublicationConcurrente({ likes: 3 }).ok).toBe(false);
    expect(validerPublicationConcurrente({ publie_le: '2026-12-28T19:30+03:00', format: 'film' }).ok).toBe(false);
    const ok = validerPublicationConcurrente({ publie_le: '2026-12-28T19:30+03:00', format: 'photo', likes: '12', comments: 3, shares: null });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.valeur.likes).toBe(12);
  });

  it('ne donne jamais de taux sans toutes les données', () => {
    expect(tauxConcurrent({ likes: 10, comments: 2, shares: null, abonnes: 1000 })).toBeNull();
    expect(tauxConcurrent({ likes: 10, comments: 2, shares: 3, abonnes: 1000 })).toBeCloseTo(0.015, 5);
    expect(tauxConcurrent({ likes: 1, comments: 1, shares: 1, abonnes: 0 })).toBeNull();
  });
});

const source = (over: Partial<SourcePercee>): SourcePercee => ({
  postId: '00000000-0000-4000-8000-000000000001', pageId: 'p1', pageNom: 'Page', publieLe: new Date('2026-12-20T16:00:00Z'),
  format: 'photo', accroche: 'Quel métier rêvez-vous de faire ?', taux: 0.09, mediane: 0.03, atouts: ['Accroche lisible'], ...over,
});

describe('agent d’idées', () => {
  it('reprend l’accroche, ou le format si le texte manque', () => {
    expect(titreIdeePercee(source({}))).toBe('Reprendre « Quel métier rêvez-vous de faire ? »');
    expect(titreIdeePercee(source({ accroche: '' }))).toContain('format « photo »');
    const long = titreIdeePercee(source({ accroche: 'a'.repeat(120) }));
    const extrait = long.slice('Reprendre « '.length, -' »'.length);
    expect(extrait.length).toBeLessThanOrEqual(60);
    expect(extrait.endsWith('…')).toBe(true);
  });

  it('explique le pourquoi chiffré et donne un objectif', () => {
    const d = descriptionIdeePercee(source({}));
    expect(d).toContain('3,0 fois la médiane');
    expect(d).toContain('Accroche lisible');
    expect(objectifIdeePercee(source({}))).toContain('9,0 %');
  });

  it('limite le nombre d’idées par page', () => {
    const sources = Array.from({ length: 6 }, (_, i) => source({ postId: `00000000-0000-4000-8000-00000000000${i}`, taux: 0.05 + i * 0.01 }));
    expect(ideesPercees(sources).length).toBe(MAX_IDEES_PAR_PAGE);
  });

  it('propose un format seulement s’il dépasse la médiane de 20 % sur au moins 3 publications', () => {
    const base = { pageId: 'p1', pageNom: 'Page', format: 'vidéo', medianePage: 0.02 };
    expect(ideeFormat({ ...base, nombre: 2, mediane: 0.08 })).toBeNull();
    expect(ideeFormat({ ...base, nombre: 4, mediane: 0.02 })).toBeNull();
    const idee = ideeFormat({ ...base, nombre: 4, mediane: 0.05 });
    expect(idee?.titre).toContain('vidéo');
    expect(idee?.postId).toBeNull();
  });
});

describe('rapport : recommandations explicables', () => {
  const analyse = analyserPage({ serie: [], cible: 1000, dateCible: '2027-06-30', aujourdHui: '2026-12-30', publications: [] });
  const base: EntreeRapport = {
    genereLe: new Date('2026-12-30T08:00:00Z'), nomPage: 'Page test', code: 'test', domaine: 'Nature', statut: 'actif',
    analyse, cible: 1000, dateCible: '2027-06-30', note: null, periode: { debut: '2026-11-01', fin: '2026-12-30' },
    derniereLe: new Date('2026-12-20T10:00:00Z'), publicationsMesurees: 0, alertes: [], idees: [], concurrents: [],
  };

  it('compte les jours de silence à Madagascar', () => {
    expect(joursDepuis(new Date('2026-12-20T10:00:00Z'), new Date('2026-12-30T08:00:00Z'))).toBe(10);
    expect(joursDepuis(new Date('2026-12-30T01:00:00Z'), new Date('2026-12-30T08:00:00Z'))).toBe(0);
  });

  it('signale le silence, puis la veille insuffisante, sans inventer de donnée', () => {
    const reco = recommandationsRapport(base);
    expect(reco.some((r) => r.titre === 'Reprendre le rythme de publication' && r.priorite === 'haute')).toBe(true);
    expect(reco.some((r) => r.titre === 'Veille à renforcer')).toBe(true);
    expect(reco.every((r) => !r.action.includes('undefined'))).toBe(true);
  });

  it('classe les recommandations par priorité', () => {
    const ordre = { haute: 0, moyenne: 1, basse: 2 };
    const reco = recommandationsRapport(base);
    for (let i = 1; i < reco.length; i += 1) expect(ordre[reco[i - 1]!.priorite]).toBeLessThanOrEqual(ordre[reco[i]!.priorite]);
  });
});
