// Tableau de bord global : totaux et comparaisons des pages sur une période.
// Partagé par l'écran (/api/dashboard/global) et par l'export Excel : les chiffres sont identiques partout.
import { db } from './db';
import { progressionAbonnes, scorePage, scoreRelatif } from './calculs';

export async function calculerTableauGlobal(debut: Date, fin: Date) {
  const { rows } = await db().query(
    `SELECT pg.code, pg.nom, pg.followers_cibles,
            (SELECT followers FROM page_follower_snapshots s WHERE s.page_id = pg.id ORDER BY captured_at DESC LIMIT 1) AS followers_actuels,
            COUNT(p.id) AS publications,
            COUNT(m.id) AS captures,
            SUM(m.likes) AS likes, SUM(m.comments) AS comments, SUM(m.shares) AS shares,
            SUM(m.reach) AS reach, AVG(m.engagement_rate) AS engagement_moyen
       FROM pages pg
       LEFT JOIN posts p ON p.page_id = pg.id AND p.published_at BETWEEN $1 AND $2
       LEFT JOIN metric_snapshots m ON m.post_id = p.id AND m.type_capture IN ('J+36h', 'import')
      WHERE lower(pg.code) <> 'btc'
      GROUP BY pg.id, pg.code, pg.nom, pg.followers_cibles
      ORDER BY pg.nom`,
    [debut, fin],
  );

  const comparaisons = rows.map((r) => {
    const progression = progressionAbonnes(r.followers_actuels, r.followers_cibles);
    const engagement = r.engagement_moyen === null ? null : Number(r.engagement_moyen);
    return { ...r, progression, engagement };
  });

  const meilleurEng = Math.max(0, ...comparaisons.map((c) => c.engagement ?? 0)) || null;
  const reachMoyenDe = (c: any) => (c.reach !== null && Number(c.captures) > 0 ? Number(c.reach) / Number(c.captures) : null);
  const meilleurReach = Math.max(0, ...comparaisons.map((c) => reachMoyenDe(c) ?? 0)) || null;

  const pages = comparaisons.map((c) => {
    const reachMoyen = reachMoyenDe(c);
    const score = scorePage([
      { nom: 'Progression abonnés', max: 30, valeur: c.progression === null ? null : Math.min(c.progression, 100) / 100 * 30 },
      { nom: 'Engagement moyen', max: 25, valeur: scoreRelatif(c.engagement, meilleurEng, 25) },
      { nom: 'Portée moyenne', max: 20, valeur: scoreRelatif(reachMoyen, meilleurReach, 20) },
    ]);
    return { ...c, reach_moyen: reachMoyen, score: score.score, score_partiel: score.partiel };
  });

  const somme = (cle: 'likes' | 'comments' | 'shares' | 'reach') => {
    const valeurs = rows.map((r) => r[cle]).filter((v) => v !== null);
    return valeurs.length === 0 ? null : valeurs.reduce((s, v) => s + Number(v), 0);
  };

  return {
    totaux: {
      pages: rows.length,
      abonnes: rows.some((r) => r.followers_actuels !== null)
        ? rows.reduce((s, r) => s + Number(r.followers_actuels ?? 0), 0) : null,
      publications: rows.reduce((s, r) => s + Number(r.publications), 0),
      likes: somme('likes'),
      comments: somme('comments'),
      shares: somme('shares'),
      reach: somme('reach'),
    },
    pages,
  };
}
