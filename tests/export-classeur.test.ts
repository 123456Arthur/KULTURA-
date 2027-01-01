import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import {
  aujourdhuiMadagascar, bornesPeriode, classerPublications, type DonneesExport, type PublicationExport, type ReleveExport,
} from '../src/lib/export-donnees';
import { construireClasseurPilotage, creneauDe, semaineIso, versTamponExcel } from '../src/lib/export-classeur';
import { versPng } from '../src/lib/export-graphiques';

const pub = (surcharge: Partial<PublicationExport>): PublicationExport => ({
  id: '00000000-0000-0000-0000-000000000001',
  page: 'Natiora Kely',
  codePage: 'natiora-kely',
  publieeUtc: new Date('2026-12-09T16:30:00Z'),
  lien: 'https://www.facebook.com/natiora/posts/1',
  texte: 'Découvrez notre nouvelle exposition ! Partagez-la.',
  format: 'photo',
  statutCapture: 'capturee',
  echeance: null,
  likes: 40,
  commentaires: 5,
  partages: 3,
  vues: null,
  portee: null,
  taux: 0.021,
  baseTaux: 'abonnés',
  abonnesCapture: 1500,
  indisponibles: ['vues', 'portee'],
  aPhoto: true,
  ...surcharge,
});

const publications: PublicationExport[] = [
  pub({ id: 'a', publieeUtc: new Date('2026-11-20T09:00:00Z'), likes: 10, commentaires: 1, partages: 0, taux: 0.006, format: 'video', texte: 'Question ?' }),
  pub({ id: 'b', publieeUtc: new Date('2026-12-09T16:30:00Z') }),
  pub({
    id: 'c', publieeUtc: new Date('2026-12-20T12:00:00Z'), likes: null, commentaires: null, partages: null,
    taux: null, baseTaux: null, format: null, texte: null, statutCapture: 'capturee', indisponibles: ['likes', 'engagement_rate'], aPhoto: false, abonnesCapture: null,
  }),
];

const donnees: DonneesExport = {
  periode: { du: '2026-11-01', au: '2026-12-25', page: null },
  genereLe: new Date('2026-12-25T08:44:00Z'),
  pages: [{
    code: 'natiora-kely', nom: 'Natiora Kely', statut: 'actif', cible: 6300, abonnes: 1500, progression: 23.8,
    statutObjectif: 'dans_les_temps', publications: 3, likes: 50, commentaires: 6, partages: 3, tauxMoyen: 0.0135,
    score: 62, scorePartiel: true,
  }],
  publications,
  abonnes: [{
    code: 'natiora-kely', nom: 'Natiora Kely',
    points: [
      { date: new Date('2026-11-02T00:00:00Z'), abonnes: 1400 },
      { date: new Date('2026-12-24T00:00:00Z'), abonnes: 1500 },
    ],
  }],
  alertes: [{
    date: new Date('2026-12-09T12:00:00Z'), type: 'publication_forte', page: 'Natiora Kely',
    message: 'Publication forte : 2,1 % contre 0,6 % en moyenne.', statut: 'ouverte', resolueLe: null,
  }],
  miniatures: new Map(),
  profil: null,
};

async function relire(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(versTamponExcel(buffer));
  return wb;
}

function valeurFormule(cellule: ExcelJS.Cell): { formule: string; resultat: unknown } | null {
  const v = cellule.value;
  if (v && typeof v === 'object' && 'formula' in v) {
    return { formule: String(v.formula), resultat: (v as { result?: unknown }).result };
  }
  return null;
}

describe('classeur Excel de l’export', () => {
  it('contient les dix feuilles, dans l’ordre', async () => {
    const wb = await relire(await construireClasseurPilotage(donnees));
    expect(wb.worksheets.map((ws) => ws.name)).toEqual([
      'Tableau de bord', 'Publications', 'Évolution', 'Classement', 'Semaines', 'Mois', 'Jours et heures', 'Abonnés', 'Alertes', 'Notes',
    ]);
  });

  it('ajoute Cap 2027, Leviers et Programme après le tableau de bord, avec l’état réel de la page', async () => {
    const avecCap: DonneesExport = {
      ...donnees,
      cap: [{
        code: 'natiora-kely', nom: 'Natiora Kely', actuel: 1992, cible: 6300, dateCible: '2027-12-31', requis: 0.101, observe: 0.131,
        verdict: 'en_avance', projection: 8646, paliers: [{ jour: '2027-03-31', abonnes: 2640 }, { jour: '2027-12-31', abonnes: 6300 }],
        leviers: [{ niveau: 'alerte', titre: 'Pas assez de Reels', constat: '12 % de vidéos.', action: 'Visez 2 Reels par semaine.', repere: 'Socialinsider 2026.' }],
      }],
      programmes: [{
        code: 'natiora-kely', nom: 'Natiora Kely', lundi: '2027-01-04', dimanche: '2027-01-10', abonnesSemaine: 83, total: 1, reels: 1, albums: 0, photos: 0,
        creneaux: [{ jour: '2027-01-04', heure: 13, horaire: 'fixe', format: 'reel', sujet: 'Reel qui refait « 𝗧𝗢𝗠𝗕𝗔𝗡 »', pourquoi: 'Entre 12 h et 15 h.' }],
      }],
    };
    const wb = await relire(await construireClasseurPilotage(avecCap));
    expect(wb.worksheets.map((ws) => ws.name).slice(0, 4)).toEqual(['Tableau de bord', 'Cap 2027', 'Leviers', 'Programme']);
    const cap = wb.getWorksheet('Cap 2027');
    expect(cap?.getCell(6, 1).value).toBe('Natiora Kely');
    expect(cap?.getCell(6, 7).value).toBe('En avance');
    expect(Number(cap?.getCell(6, 6).value)).toBeCloseTo(0.131 / 0.101, 5);
    expect(wb.getWorksheet('Leviers')?.getCell(6, 5).value).toBe('Visez 2 Reels par semaine.');
    const prog = wb.getWorksheet('Programme');
    expect(String(prog?.getCell(6, 1).value)).toContain('+83 abonnés');
    expect(prog?.getCell(7, 3).value).toBe('13 h');
    expect(prog?.getCell(7, 5).value).toBe('Reel qui refait « TOMBAN »');
    // Le tableau de bord prend l'état Cap 2027, pas l'ancien statut.
    const tb = wb.getWorksheet('Tableau de bord');
    const valeurs: unknown[] = [];
    tb?.eachRow((ligne) => ligne.eachCell((c) => valeurs.push(c.value)));
    expect(valeurs).toContain('En avance');
    expect(valeurs).not.toContain('Dans les temps');
  });

  it('ajoute la feuille Évolution : un relevé par ligne, « Donnée indisponible » quand Meta ne fournit pas la valeur', async () => {
    const releves: ReleveExport[] = [
      {
        publicationId: '00000000-0000-0000-0000-000000000001', page: 'Natiora Kely',
        publieeUtc: new Date('2026-12-09T16:30:00Z'), mesureUtc: new Date('2026-12-11T04:30:00Z'), ageJours: 1.5,
        origine: 'capture_36h', likes: 40, commentaires: 5, partages: 3, vues: null, portee: null,
        abonnesCapture: 1500, taux: 0.0263,
      },
      {
        publicationId: '00000000-0000-0000-0000-000000000001', page: 'Natiora Kely',
        publieeUtc: new Date('2026-12-09T16:30:00Z'), mesureUtc: new Date('2026-12-15T16:30:00Z'), ageJours: 6,
        origine: 'actualisation', likes: null, commentaires: null, partages: null, vues: null, portee: null,
        abonnesCapture: 1500, taux: null,
      },
    ];
    const wb = await relire(await construireClasseurPilotage({ ...donnees, releves }));
    const ws = wb.getWorksheet('Évolution');
    expect(ws?.getCell('A6').value).toBe('Natiora Kely');
    expect(ws?.getCell('D6').value).toBe(1.5);
    expect(ws?.getCell('E6').value).toBe('Capture à 36 h');
    expect(ws?.getCell('F6').value).toBe(40);
    expect(ws?.getCell('L6').value).toBeCloseTo(0.0263, 4);
    expect(ws?.getCell('E7').value).toBe('Actualisation automatique');
    expect(ws?.getCell('F7').value).toBe('Donnée indisponible');
    expect(ws?.getCell('L7').value).toBe('Donnée indisponible');
  });

  it('affiche « Donnée indisponible » pour une mesure absente, jamais 0', async () => {
    const wb = await relire(await construireClasseurPilotage(donnees));
    const ws = wb.getWorksheet('Publications');
    // Ligne 8 : la publication du 20 décembre n’a pas de J’aime mesuré
    expect(ws?.getCell('L8').value).toBe('Donnée indisponible');
    expect(ws?.getCell('Q8').value).toBe('Donnée indisponible');
    expect(ws?.getCell('L7').value).toBe(40);
  });

  it('reste lisible : libellés absents en petit texte sur deux lignes, hauteur fixe, colonne technique masquée', async () => {
    const wb = await relire(await construireClasseurPilotage(donnees));
    const ws = wb.getWorksheet('Publications');
    const absente = ws?.getCell('L8');
    expect(absente?.font?.size).toBe(9);
    expect(absente?.font?.italic).toBe(true);
    expect(absente?.alignment?.wrapText).toBe(true);
    expect(ws?.getRow(8).height).toBe(40);
    // « Heure (h) » reste dans le fichier (les formules de « Jours et heures » la lisent), mais elle est masquée
    expect(ws?.getColumn(5).hidden).toBe(true);
    expect(ws?.getCell('E7').value).toBeDefined();
  });

  it('écrit des formules Excel avec leur valeur déjà calculée', async () => {
    const wb = await relire(await construireClasseurPilotage(donnees));
    const tb = wb.getWorksheet('Tableau de bord');
    const comptage = valeurFormule(tb!.getCell('H12'));
    expect(comptage?.formule).toContain('COUNTIFS');
    expect(comptage?.resultat).toBe(3);
    const progression = valeurFormule(tb!.getCell('F12'));
    expect(progression?.formule).toContain('IF(AND(ISNUMBER(D12),E12>0)');
    expect(valeurFormule(wb.getWorksheet('Publications')!.getCell('S7'))?.formule).toContain('AVERAGE');
  });

  it('calcule l’heure de Madagascar (UTC+3) pour le créneau', async () => {
    const wb = await relire(await construireClasseurPilotage(donnees));
    const ws = wb.getWorksheet('Publications');
    // 16 h 30 UTC = 19 h 30 à Madagascar : créneau du soir
    expect(ws?.getCell('E7').value).toBe(19);
    expect(ws?.getCell('F7').value).toBe('Soir (18 h–22 h)');
    // 09 h 00 UTC = 12 h 00 à Madagascar : créneau de midi
    expect(ws?.getCell('E6').value).toBe(12);
    expect(ws?.getCell('F6').value).toBe('Midi (11 h–14 h)');
  });

  it('fige les en-têtes, active les filtres et intègre les graphiques', async () => {
    const wb = await relire(await construireClasseurPilotage(donnees));
    const ws = wb.getWorksheet('Publications');
    const vue = ws?.views[0] as { state?: string; ySplit?: number } | undefined;
    expect(vue?.state).toBe('frozen');
    expect(vue?.ySplit).toBe(5);
    expect(ws?.autoFilter).toBeTruthy();
    const images = wb.getWorksheet('Tableau de bord')?.getImages() ?? [];
    expect(images.length).toBeGreaterThanOrEqual(2);
  });

  it('nomme chaque type d’alerte, sans afficher le code technique', async () => {
    const types = [
      'capture_tardive', 'erreur_permission', 'collecte_echouee', 'collecte_en_retry', 'donnee_indisponible',
      'collecte_arretee', 'base_expiration', 'page_silencieuse', 'objectif_en_retard', 'publication_forte',
    ];
    const alertesTest = types.map((type, i) => ({
      date: new Date(Date.UTC(2026, 11, i + 1)), type, page: 'Natiora Kely', message: 'Test', statut: 'ouverte', resolueLe: null,
    }));
    const wb = await relire(await construireClasseurPilotage({ ...donnees, alertes: alertesTest }));
    const ws = wb.getWorksheet('Alertes');
    const libelles: unknown[] = [];
    ws?.eachRow((ligne, numero) => {
      if (numero >= 5) libelles.push(ligne.getCell(2).value);
    });
    expect(libelles.length).toBe(types.length);
    expect(libelles.some((v) => types.includes(String(v)))).toBe(false);
  });

  it('reste valide sans aucune publication', async () => {
    const vide: DonneesExport = { ...donnees, publications: [], pages: [], abonnes: [], alertes: [] };
    const wb = await relire(await construireClasseurPilotage(vide));
    expect(wb.worksheets.length).toBe(10);
    expect(wb.getWorksheet('Alertes')?.getCell('A5').value).toBe('Aucune alerte sur la période.');
  });
});

describe('règles de l’export', () => {
  it('classe par taux d’engagement, en excluant les publications sans taux', () => {
    const classement = classerPublications(publications);
    expect(classement.map((p) => p.id)).toEqual(['b', 'a']);
  });

  it('calcule la semaine ISO, y compris au changement d’année', () => {
    expect(semaineIso(new Date('2026-11-02T00:00:00Z')).libelle).toBe('2026-S45');
    expect(semaineIso(new Date('2026-12-25T00:00:00Z')).libelle).toBe('2026-S52');
    expect(semaineIso(new Date('2026-12-28T00:00:00Z')).libelle).toBe('2026-S53');
    expect(semaineIso(new Date('2027-01-01T00:00:00Z')).libelle).toBe('2026-S53');
  });

  it('classe les heures en créneaux', () => {
    expect(creneauDe(2)).toBe('Nuit (22 h–6 h)');
    expect(creneauDe(6)).toBe('Matin (6 h–11 h)');
    expect(creneauDe(13)).toBe('Midi (11 h–14 h)');
    expect(creneauDe(17)).toBe('Après-midi (14 h–18 h)');
    expect(creneauDe(19)).toBe('Soir (18 h–22 h)');
    expect(creneauDe(23)).toBe('Nuit (22 h–6 h)');
  });

  it('calcule la date du jour à Madagascar', () => {
    expect(aujourdhuiMadagascar(new Date('2026-12-24T22:30:00Z'))).toBe('2026-12-25');
    expect(aujourdhuiMadagascar(new Date('2026-12-24T20:30:00Z'))).toBe('2026-12-24');
  });

  it('ouvre la période à minuit, heure de Madagascar', () => {
    const { debut, fin } = bornesPeriode({ du: '2026-11-01', au: '2026-11-01' });
    expect(debut.toISOString()).toBe('2026-10-31T21:00:00.000Z');
    expect(fin.toISOString()).toBe('2026-11-01T20:59:59.999Z');
  });

  it('rend les graphiques en PNG valide', async () => {
    const png = await versPng('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#1F5C46"/></svg>');
    expect(png).not.toBeNull();
    expect(png?.subarray(0, 4).toString('hex')).toBe('89504e47');
  });
});
