// Tests du coach de publication et des agents IA : règles de notation, plan de la semaine,
// et absence de donnée (jamais remplacée par 0).
import { describe, expect, it } from 'vitest';
import { contientAppelAction, evaluerBrouillon, libelleCreneau, planDeLaSemaine, type DonneesPlan } from '../web/src/lib/coach';
import { construireAgents, type DonneesAgents } from '../web/src/lib/agents';

const TEXTE_PARFAIT = [
  'Nouvelle session de formation ce samedi à Antananarivo.',
  '',
  'Nous parlerons de la gestion du temps, de la prise de décision et de la manière de tenir un engagement sur la durée.',
  'Les places sont limitées : réservez dès maintenant.',
  'Et vous, quelle habitude vous aide le plus à tenir vos objectifs ?',
  'Dites-le-nous en commentaire.',
].join('\n');

const PLAN_VIDE: DonneesPlan = {
  objectif: { actuel: null, restant: null, rythmeRequis: null, rythmeHorsPic: null, enRetard: null, dateCible: null },
  meilleursCreneaux: [],
  formats: [],
  publicationsParJour: [],
};

const AGENTS_VIDES: DonneesAgents = {
  objectif: {
    actuel: null,
    cible: null,
    restant: null,
    progression: null,
    rythmeRequis: null,
    rythmeHorsPic: null,
    dateCible: null,
    dateAtteinteHorsPic: null,
    enRetard: null,
  },
  qualite: { publications: 0, impressionsConnues: 0, videos: 0, videosAvecVues: 0 },
  formats: [],
  top: [],
  creneaux: { meilleurs: [] },
};

describe('coach : notation d’un brouillon', () => {
  it('ne donne aucune note tant que le texte est vide', () => {
    expect(evaluerBrouillon({ texte: '   ' }).note).toBeNull();
  });

  it('donne 100 à un brouillon complet', () => {
    expect(evaluerBrouillon({ texte: TEXTE_PARFAIT }).note).toBe(100);
  });

  it('note un texte long, sans structure, à 14 sur 100', () => {
    expect(evaluerBrouillon({ texte: 'a'.repeat(700) }).note).toBe(14);
  });

  it('ne compte le format que s’il est connu de la page', () => {
    const sansContexte = evaluerBrouillon({ texte: TEXTE_PARFAIT, format: 'photo' });
    expect(sansContexte.criteres.some((c) => c.id === 'format')).toBe(false);

    const avecContexte = evaluerBrouillon({ texte: TEXTE_PARFAIT, format: 'photo' }, { formats: ['photo', 'video'] });
    expect(avecContexte.criteres.find((c) => c.id === 'format')?.obtenu).toBe(15);
    expect(avecContexte.note).toBe(100);

    // Deux formats à moins de 20 % l'un de l'autre : les deux comptent comme le meilleur.
    const serres = evaluerBrouillon({ texte: TEXTE_PARFAIT, format: 'video' }, { formats: ['photo', 'video'], formatsEnTete: ['photo', 'video'] });
    expect(serres.criteres.find((c) => c.id === 'format')?.obtenu).toBe(15);
    const distance = evaluerBrouillon({ texte: TEXTE_PARFAIT, format: 'video' }, { formats: ['photo', 'video'], formatsEnTete: ['photo'] });
    expect(distance.criteres.find((c) => c.id === 'format')?.obtenu).toBe(8);
  });

  it('valorise le créneau seulement s’il figure parmi les meilleurs', () => {
    const contexte = { meilleursCreneaux: [{ jour: 'lundi', heure: 19 }] };
    const dedans = evaluerBrouillon({ texte: TEXTE_PARFAIT, creneau: { jour: 'lundi', heure: 19 } }, contexte);
    expect(dedans.criteres.find((c) => c.id === 'creneau')?.obtenu).toBe(15);

    const dehors = evaluerBrouillon({ texte: TEXTE_PARFAIT, creneau: { jour: 'mardi', heure: 8 } }, contexte);
    expect(dehors.criteres.find((c) => c.id === 'creneau')?.obtenu).toBe(0);
  });

  it('reconnaît les appels à l’action', () => {
    expect(contientAppelAction('Dites-le-nous en commentaire.')).toBe(true);
    expect(contientAppelAction('Bonjour à tous.')).toBe(false);
  });

  it('écrit les créneaux en français', () => {
    expect(libelleCreneau({ jour: 'lundi', heure: 19 })).toBe('Lundi 19 h');
  });
});

describe('plan de la semaine', () => {
  it('reste à compléter sans données, dans l’ordre des quatre points', () => {
    const plan = planDeLaSemaine(PLAN_VIDE);
    expect(plan.map((e) => e.id)).toEqual(['abonnes', 'regularite', 'creneaux', 'format']);
    expect(plan.every((e) => e.etat === 'a_completer')).toBe(true);
  });

  it('chiffre l’objectif de la semaine quand l’objectif est en retard (le même que le Programme)', () => {
    const plan = planDeLaSemaine({
      ...PLAN_VIDE,
      objectif: {
        actuel: 100, restant: 900, rythmeRequis: 10, rythmeHorsPic: 5, enRetard: true, dateCible: '2027-01-31',
        requisParMois: 300, observeParMois: 75, rythmeTenu: 0.25, objectifSemaine: 70,
      },
    });
    expect(plan[0]?.titre).toContain('+70');
    expect(plan[0]?.detail).toContain('25 % du rythme requis');
    expect(plan[0]?.etat).toBe('a_faire');
  });

  it('dit « À compléter » quand l’objectif de la semaine n’est pas calculable', () => {
    const plan = planDeLaSemaine({
      ...PLAN_VIDE,
      objectif: { actuel: 100, restant: 900, rythmeRequis: 10, rythmeHorsPic: null, enRetard: null, dateCible: '2027-01-31', objectifSemaine: null },
    });
    expect(plan[0]?.titre).toBe('Objectif de la semaine : À compléter');
  });
});

describe('agents IA', () => {
  it('restent indisponibles sans données', () => {
    const agents = construireAgents(AGENTS_VIDES);
    expect(agents.every((a) => a.etat === 'indisponible')).toBe(true);
  });

  it('signalent une alerte et une action chiffrée quand l’objectif est en retard', () => {
    const agents = construireAgents({
      ...AGENTS_VIDES,
      objectif: {
        actuel: 100,
        cible: 1000,
        restant: 900,
        progression: 10,
        rythmeRequis: 10,
        rythmeHorsPic: 5,
        dateCible: '2027-01-31',
        dateAtteinteHorsPic: '2027-06-01',
        enRetard: true,
        requisParMois: 300,
        observeParMois: 75,
        rythmeTenu: 0.25,
        dateAtteinteRythme: '2027-09-01',
        objectifSemaine: 70,
      },
    });
    const abonnes = agents.find((a) => a.id === 'abonnes');
    expect(abonnes?.etat).toBe('alerte');
    expect(abonnes?.action).toContain('+70');
    expect(abonnes?.constat).toContain('01/09/2027');
  });

  it('jugent un format sur sa médiane, avec au moins 8 publications, et citent le mélange du Programme', () => {
    const agents = construireAgents({
      ...AGENTS_VIDES,
      formats: [
        { format: 'photo', publications: 12, scoreMoyen: 30, scoreMedian: 24 },
        { format: 'video', publications: 9, scoreMoyen: 40, scoreMedian: 10 },
      ],
      programme: { total: 21, reels: 2, albums: 2, photos: 17, heures: [10, 13, 16], abonnesSemaine: 80 },
    });
    const engagement = agents.find((a) => a.id === 'engagement');
    expect(engagement?.etat).toBe('succes');
    expect(engagement?.constat).toContain('« photo » mène');
    expect(engagement?.action).toContain('2 Reel(s)');
    const planning = agents.find((a) => a.id === 'planning');
    expect(planning?.constat).toContain('10 h, 13 h, 16 h');
  });

  it('ne tranchent pas sur moins de 8 publications mesurées par format', () => {
    const agents = construireAgents({
      ...AGENTS_VIDES,
      formats: [
        { format: 'photo', publications: 6, scoreMoyen: 30, scoreMedian: 30 },
        { format: 'video', publications: 6, scoreMoyen: 10, scoreMedian: 10 },
      ],
    });
    expect(agents.find((a) => a.id === 'engagement')?.etat).toBe('indisponible');
  });

  it('demandent un appel à l’action quand les légendes n’en contiennent pas', () => {
    const agents = construireAgents({
      ...AGENTS_VIDES,
      top: [
        { publication: { texte: 'Bonjour à tous.', format: 'photo' } },
        { publication: { texte: 'Qu’en pensez-vous ?', format: 'photo' } },
      ],
    });
    expect(agents.find((a) => a.id === 'legendes')?.etat).toBe('attention');
  });
});
