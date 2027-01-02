// Programme de la semaine fixé : le premier calcul d'une semaine fait foi jusqu'au dimanche.
// Sur une base locale uniquement : le test crée sa propre page de test, puis la supprime.
import { afterAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { db, fermer } from '../src/lib/db';
import { fixerProgramme, lireProgrammeFixe, mettreAJourProgramme } from '../src/lib/programme-fixe';
import { lundiDuProgramme } from '../src/api/objectifs';

const BASE_LOCALE = Boolean(process.env.DATABASE_URL)
  && ['127.0.0.1', 'localhost'].includes(new URL(process.env.DATABASE_URL as string).hostname);
const suffixe = randomBytes(4).toString('hex');
const idsPages: string[] = [];

afterAll(async () => {
  if (BASE_LOCALE) await db().query(`DELETE FROM pages WHERE id = ANY($1::uuid[])`, [idsPages]);
  await fermer();
});

describe('semaine du programme', () => {
  it('courante, prochaine et à programmer', () => {
    // Mercredi 6 janvier 2027
    expect(lundiDuProgramme('2027-01-06', 'courante')).toBe('2027-01-04');
    expect(lundiDuProgramme('2027-01-06', 'prochaine')).toBe('2027-01-11');
    expect(lundiDuProgramme('2027-01-06', 'a_programmer')).toBe('2027-01-11');
    // Le lundi, la semaine à programmer est celle qui commence
    expect(lundiDuProgramme('2027-01-04', 'a_programmer')).toBe('2027-01-04');
    expect(lundiDuProgramme('2027-01-04', 'prochaine')).toBe('2027-01-11');
    // Le dimanche, la semaine prochaine commence demain
    expect(lundiDuProgramme('2027-01-10', 'courante')).toBe('2027-01-04');
    expect(lundiDuProgramme('2027-01-10', 'prochaine')).toBe('2027-01-11');
  });
});

describe.skipIf(!BASE_LOCALE)('programme fixé', () => {
  it('garde le premier calcul de la semaine, même quand le calcul change, et sépare les semaines', async () => {
    const { rows } = await db().query<{ id: string }>(
      `INSERT INTO pages (code, nom, facebook_page_id, followers_cibles, statut)
       VALUES ($1, $2, $3, 1000, 'actif') RETURNING id`,
      [`test-prog-${suffixe}`, `Test programme ${suffixe}`, `8${suffixe}${Math.floor(Math.random() * 1e6)}`],
    );
    const pageId = rows[0]?.id as string;
    idsPages.push(pageId);

    expect(await lireProgrammeFixe(pageId, '2027-01-04', 1)).toBeNull();
    const premier = await fixerProgramme(pageId, '2027-01-04', { total: 14, abonnesSemaine: null, creneaux: [{ heure: 7 }] }, 1);
    expect(premier.contenu).toEqual({ total: 14, abonnesSemaine: null, creneaux: [{ heure: 7 }] });

    // Un second calcul de la même semaine, même version : le premier fait foi.
    const second = await fixerProgramme(pageId, '2027-01-04', { total: 21, abonnesSemaine: 40, creneaux: [] }, 1);
    expect(second.contenu).toEqual(premier.contenu);
    expect(second.calculeLe).toBe(premier.calculeLe);
    expect((await lireProgrammeFixe(pageId, '2027-01-04', 1))?.contenu).toEqual(premier.contenu);

    // Une nouvelle version du calcul ne change pas une semaine déjà fixée : le plan copié le lundi reste vrai.
    expect((await lireProgrammeFixe(pageId, '2027-01-04', 2))?.contenu).toEqual(premier.contenu);
    const nouvelle = await fixerProgramme(pageId, '2027-01-04', { total: 10 }, 2);
    expect(nouvelle.contenu).toEqual(premier.contenu);

    // La semaine suivante a son propre programme.
    expect(await lireProgrammeFixe(pageId, '2027-01-11', 2)).toBeNull();
    const suivante = await fixerProgramme(pageId, '2027-01-11', { total: 7 }, 2);
    expect(suivante.contenu).toEqual({ total: 7 });

    // Une version plus ancienne du calcul ne lit pas un programme fixé par une version plus récente…
    expect(await lireProgrammeFixe(pageId, '2027-01-11', 1)).toBeNull();
    // … mais, après un retour en arrière du code, la fixation renvoie celui qui existe au lieu d'échouer.
    const retour = await fixerProgramme(pageId, '2027-01-11', { total: 99 }, 1);
    expect(retour.contenu).toEqual({ total: 7 });
    expect(retour.version).toBe(2);

    // Nouvelle version du calcul en cours de semaine : la mise à jour ne remplace qu'une version plus ancienne.
    const maj = await mettreAJourProgramme(pageId, '2027-01-11', { total: 8 }, 3);
    expect(maj?.contenu).toEqual({ total: 8 });
    expect(await mettreAJourProgramme(pageId, '2027-01-11', { total: 9 }, 3)).toBeNull();
    expect((await lireProgrammeFixe(pageId, '2027-01-11', 3))?.contenu).toEqual({ total: 8 });

    // La suppression de la page efface ses programmes.
    await db().query(`DELETE FROM pages WHERE id = $1`, [pageId]);
    expect(await lireProgrammeFixe(pageId, '2027-01-04', 2)).toBeNull();
  });
});
