import { describe, expect, it } from 'vitest';
import {
  analyserPublication, calculerObjectifPlan, gainMensuelObserve, gainMensuelRequis,
  estAppat, estReprise, leviersDeCroissance, paliersTrimestriels, partenaireCollaboration, verdictRythme,
  type PublicationPlan,
} from '../src/lib/plan-croissance';
import { ajouterJours, type PointAbonnes } from '../src/lib/analyse';

const AUJ = '2027-01-01';

/** Relevés quotidiens sur n jours, avec un gain régulier donné (abonnés nets par mois). */
function serie(depart: number, jours: number, parMois: number): PointAbonnes[] {
  return Array.from({ length: jours + 1 }, (_, i) => ({
    jour: ajouterJours(AUJ, i - jours),
    abonnes: Math.round(depart + (parMois * i) / 30.4375),
  }));
}

function pub(jour: string, heure: number, over: Partial<PublicationPlan> = {}): PublicationPlan {
  return { jour, heure, format: 'photo', texte: 'Une photo de la semaine.', partages: 1, ...over };
}

describe('rythme vers l’objectif', () => {
  it('tripler en un an demande le même gain chaque mois : (cible − actuel) / mois restants', () => {
    // 364 jours = 11,96 mois : 4 200 abonnés à gagner, environ 351 par mois, le même chaque mois.
    expect(gainMensuelRequis(2100, 6300, 364)).toBeCloseTo((4200 * 30.4375) / 364, 6);
    expect(gainMensuelRequis(51000, 76500, 364)).toBeCloseTo((25500 * 30.4375) / 364, 6);
    expect(gainMensuelRequis(7000, 6300, 364)).toBe(0);
    expect(gainMensuelRequis(null, 6300, 364)).toBeNull();
    expect(gainMensuelRequis(2100, 6300, 0)).toBeNull(); // échéance passée
  });

  it('retrouve le gain mensuel observé sur 30 jours, et refuse moins de 14 jours', () => {
    expect(gainMensuelObserve(serie(2000, 30, 300)).gain).toBeCloseTo(300, -1);
    expect(gainMensuelObserve(serie(2000, 10, 300)).gain).toBeNull();
    expect(gainMensuelObserve(serie(2000, 30, -60)).gain).toBeLessThan(0); // une page qui perd des abonnés
  });

  it('classe le rythme par rapport au cap', () => {
    expect(verdictRythme(350, 400)).toBe('en_avance');
    expect(verdictRythme(350, 330)).toBe('dans_le_rythme');
    expect(verdictRythme(350, 200)).toBe('a_accelerer');
    expect(verdictRythme(350, 30)).toBe('en_retard');
    expect(verdictRythme(0, 30)).toBe('atteint');
    expect(verdictRythme(350, null)).toBe('a_completer');
  });

  it('donne un palier par fin de trimestre jusqu’à la date cible, sur un chemin régulier', () => {
    const requis = gainMensuelRequis(2100, 6300, 364) as number;
    const p = paliersTrimestriels(2100, requis, AUJ, '2027-12-31');
    expect(p.map((x) => x.jour)).toEqual(['2027-03-31', '2027-06-30', '2027-09-30', '2027-12-31']);
    expect(p[3]?.abonnes).toBe(6300);
    // Chemin régulier : les trois premiers trimestres ne repoussent pas l'effort à la fin.
    expect((p[1]?.abonnes ?? 0) - 2100).toBeGreaterThan(2000);
  });

  it('projette l’échéance au rythme observé, en ligne droite, sans inventer quand le rythme manque', () => {
    const o = calculerObjectifPlan(serie(2000, 30, 60), 6300, '2027-12-31', AUJ);
    expect(o.verdict).toBe('en_retard');
    // 2 060 aujourd'hui + 60 par mois pendant ~12 mois
    expect(o.projection).toBeGreaterThan(2700);
    expect(o.projection).toBeLessThan(2850);
    expect(o.rythmeTenu).toBeCloseTo(60 / (o.requis as number), 1);
    const sans = calculerObjectifPlan([], 6300, '2027-12-31', AUJ);
    expect(sans.actuel).toBeNull();
    expect(sans.verdict).toBe('a_completer');
    expect(sans.paliers).toEqual([]);
  });

  it('juge en retard une échéance passée sans cible atteinte', () => {
    const o = calculerObjectifPlan(serie(2000, 30, 300), 6300, '2026-12-01', AUJ);
    expect(o.verdict).toBe('en_retard');
    expect(o.requis).toBeNull();
  });
});

describe('analyse de la publication', () => {
  it('compte les rafales, les jours sans publication et les formats', () => {
    const pubs = [
      ...Array.from({ length: 4 }, () => pub(AUJ, 9)), // rafale de 4 dans la même heure
      pub(AUJ, 14, { format: 'vidéo' }),
      pub(ajouterJours(AUJ, -1), 10, { format: 'carrousel' }),
      pub(ajouterJours(AUJ, -40), 10), // hors des 28 jours
    ];
    const a = analyserPublication(pubs, AUJ);
    expect(a.total).toBe(6);
    expect(a.heuresRafale).toBe(1);
    expect(a.partEnRafale).toBeCloseTo(4 / 6, 5);
    expect(a.joursSans).toBe(26);
    expect(a.nbVideo).toBe(1);
    expect(a.nbAlbum).toBe(1);
  });

  it('repère les contenus repris et les appâts à engagement', () => {
    expect(estReprise('Magnifique lémurien 📷 wallmika')).toBe(true);
    expect(estReprise('Crédit photo : Rivo')).toBe(true);
    expect(estReprise('Notre sortie en forêt ce matin.')).toBe(false);
    expect(estAppat('Likez si vous aimez Madagascar')).toBe(true);
    expect(estAppat('Identifiez un ami qui adore la nature')).toBe(true);
    expect(estAppat('Quel est votre parc préféré ? Racontez-nous.')).toBe(false);
  });
});

describe('leviers de croissance', () => {
  it('signale en premier le volume excessif, le manque de Reels et les reprises d’une petite page en retard', () => {
    const pubs: PublicationPlan[] = [];
    for (let j = 0; j < 28; j += 1) {
      for (let k = 0; k < 10; k += 1) pubs.push(pub(ajouterJours(AUJ, -j), 8 + (k % 3), { texte: k === 0 ? 'Belle vue 📷 autrecompte' : 'Texte' }));
    }
    const o = calculerObjectifPlan(serie(2000, 30, 0.01), 6300, '2027-12-31', AUJ);
    const p = analyserPublication(pubs, AUJ);
    const leviers = leviersDeCroissance({ code: 'natiora-kely', nom: 'Natiora Kely', objectif: o, pub: p, pagePourCollaborer: 'Tsidika' });
    const ids = leviers.map((l) => l.id);
    expect(ids).toContain('rythme');
    expect(ids).toContain('volume');
    expect(ids).toContain('video');
    expect(ids).toContain('originalite');
    expect(leviers[0]?.niveau).toBe('alerte');
    expect(leviers.find((l) => l.id === 'rythme')?.action).toContain('Tsidika');
    expect(leviers.find((l) => l.id === 'volume')?.constat).toContain('10');
  });

  it('ne pousse pas une page en avance à couper son volume d’un coup', () => {
    const pubs: PublicationPlan[] = [];
    for (let j = 0; j < 28; j += 1) for (let k = 0; k < 10; k += 1) pubs.push(pub(ajouterJours(AUJ, -j), 8 + k, { format: k < 3 ? 'vidéo' : 'carrousel' }));
    const o = calculerObjectifPlan(serie(1770, 30, 500), 6300, '2027-12-31', AUJ); // +500 par mois, pour ~378 requis
    const volume = leviersDeCroissance({ code: 'natiora-kely', nom: 'Natiora Kely', objectif: o, pub: analyserPublication(pubs, AUJ), pagePourCollaborer: null })
      .find((l) => l.id === 'volume');
    expect(o.verdict).toBe('en_avance');
    expect(volume?.niveau).toBe('attention');
    expect(volume?.action).toContain('Testez 2 semaines');
  });

  it('laisse une page d’actualité publier plus souvent', () => {
    const pubs = Array.from({ length: 28 * 4 }, (_, i) => pub(ajouterJours(AUJ, -Math.floor(i / 4)), 6 + (i % 4) * 3, { format: i % 4 === 0 ? 'vidéo' : 'photo' }));
    const o = calculerObjectifPlan(serie(51000, 30, 2400), 76500, '2027-12-31', AUJ); // +2 400 par mois, pour ~2 130 requis
    const leviers = leviersDeCroissance({ code: 'tsidika', nom: 'Tsidika', objectif: o, pub: analyserPublication(pubs, AUJ), pagePourCollaborer: null });
    expect(leviers.map((l) => l.id)).not.toContain('volume');
    expect(leviers[0]?.niveau).toBe('succes');
  });

  it('propose comme partenaire la plus grande page, nettement plus grande', () => {
    const pages = [
      { code: 'natiora-kely', nom: 'Natiora Kely', actuel: 2000 },
      { code: 'tsidika', nom: 'Tsidika', actuel: 51000 },
      { code: 'tatitra', nom: 'Tatitra', actuel: 28000 },
    ];
    expect(partenaireCollaboration('natiora-kely', pages)).toBe('Tsidika');
    expect(partenaireCollaboration('tsidika', pages)).toBeNull();
  });
});
