// Rattrapage en tranches : les lots s'enchaînent jusqu'à épuisement ou jusqu'à l'échéance.
import { describe, it, expect } from 'vitest';
import { vidangerPhotos, vidangerReprises } from '../src/worker/drainage';

/** Horloge simulée : chaque appel de lot coûte 1 000 ms. */
function horloge() {
  let t = 0;
  return { maintenant: () => t, coute: (ms: number) => { t += ms; } };
}

const photos = (publications: number, pages = 0, erreurs = 0) => ({ pages, publications, erreurs });
const reprise = (examinees: number, completees = examinees, interrompue_par_meta = false) => ({
  examinees,
  completees,
  interrompue_par_meta,
});

describe('vidangerPhotos', () => {
  it('enchaîne les lots tant qu’ils copient des photos, puis s’arrête après deux lots vides', async () => {
    const h = horloge();
    const lots = [photos(40), photos(40), photos(5), photos(0), photos(0), photos(40)];
    let appels = 0;
    const lot = async () => {
      h.coute(1000);
      return lots[appels++] ?? photos(0);
    };
    const total = await vidangerPhotos(Infinity, lot, h.maintenant);
    expect(total.publications).toBe(85);
    expect(appels).toBe(5);
  });

  it('ne s’arrête pas sur un lot d’échecs isolé', async () => {
    const h = horloge();
    const lots = [photos(0, 0, 40), photos(40), photos(0), photos(0)];
    let appels = 0;
    const lot = async () => {
      h.coute(1000);
      return lots[appels++] ?? photos(0);
    };
    const total = await vidangerPhotos(Infinity, lot, h.maintenant);
    expect(total.publications).toBe(40);
    expect(total.erreurs).toBe(40);
    expect(appels).toBe(4);
  });

  it('s’arrête à l’échéance, même s’il reste des photos', async () => {
    const h = horloge();
    let appels = 0;
    const lot = async () => {
      h.coute(1000);
      appels++;
      return photos(40);
    };
    const total = await vidangerPhotos(3500, lot, h.maintenant);
    expect(appels).toBe(4);
    expect(total.publications).toBe(160);
  });
});

describe('vidangerReprises', () => {
  it('s’arrête quand il ne reste aucune mesure à reprendre', async () => {
    const h = horloge();
    const lots = [reprise(150), reprise(20), reprise(0)];
    let appels = 0;
    const lot = async () => {
      h.coute(1000);
      return lots[appels++] ?? reprise(0);
    };
    const total = await vidangerReprises(Infinity, lot, h.maintenant);
    expect(total.examinees).toBe(170);
    expect(total.completees).toBe(170);
    expect(total.interrompue_par_meta).toBe(false);
    expect(appels).toBe(3);
  });

  it('s’arrête tout de suite si Meta signale une limite', async () => {
    const h = horloge();
    const lots = [reprise(10, 3, true), reprise(150)];
    let appels = 0;
    const lot = async () => {
      h.coute(1000);
      return lots[appels++] ?? reprise(0);
    };
    const total = await vidangerReprises(Infinity, lot, h.maintenant);
    expect(total.examinees).toBe(10);
    expect(total.interrompue_par_meta).toBe(true);
    expect(appels).toBe(1);
  });

  it('s’arrête à l’échéance', async () => {
    const h = horloge();
    let appels = 0;
    const lot = async () => {
      h.coute(1000);
      appels++;
      return reprise(150);
    };
    const total = await vidangerReprises(2500, lot, h.maintenant);
    expect(appels).toBe(3);
    expect(total.examinees).toBe(450);
  });
});
