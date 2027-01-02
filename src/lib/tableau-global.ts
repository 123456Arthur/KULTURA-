// Tableau de bord global : totaux et comparaisons des pages sur une période.
// Partagé par l'écran (/api/dashboard/global) et par l'export Excel : les chiffres sont identiques partout.
import { db } from './db';
import { progressionAbonnes, scorePage, scoreRelatif } from './calculs';

/** rythmes : part du rythme requis tenue ces 30 derniers jours, par code de page (la même que Cap 2027). */
export async function calculerTableauGlobal(debut: Date, fin: Date, rythmes: Map<string, number | null> = new Map()) {
  const { rows } = await db().query(
    `-- Une mesure par publication : la mesure à 36 h l’emporte sur l’import, une publication n’est jamais comptée deux fois.
     WITH mesure AS (
       SELECT DISTINCT ON (m.post_id) m.post_id, m.likes, m.comments, m.shares, m.reach, m.engagement_rate
         FROM metric_snapshots m
        WHERE m.type_capture IN ('J+36h', 'import')
        ORDER BY m.post_id, CASE WHEN m.type_capture = 'J+36h' THEN 0 ELSE 1 END
     )
     SELECT pg.code, pg.nom, pg.followers_cibles, pg.followers_initiaux,
            (SELECT followers FROM page_follower_snapshots s WHERE s.page_id = pg.id ORDER BY captured_at DESC LIMIT 1) AS followers_actuels,
            COUNT(p.id) AS publications,
            COUNT(mesure.post_id) AS captures,
            COUNT(mesure.reach) AS captures_portee,
            SUM(mesure.likes) AS likes, SUM(mesure.comments) AS comments, SUM(mesure.shares) AS shares,
            SUM(mesure.reach) AS reach, AVG(mesure.engagement_rate) AS engagement_moyen
       FROM pages pg
       LEFT JOIN posts p ON p.page_id = pg.id AND p.published_at BETWEEN $1 AND $2
       LEFT JOIN mesure ON mesure.post_id = p.id
      WHERE lower(pg.code) <> 'btc'
      GROUP BY pg.id, pg.code, pg.nom, pg.followers_cibles, pg.followers_initiaux
      ORDER BY pg.nom`,
    [debut, fin],
  );

  const comparaisons = rows.map((r) => {
    const progression = progressionAbonnes(r.followers_actuels, r.followers_cibles);
    // Depuis le départ du suivi : abonnés gagnés / abonnés à gagner. Tsidika (51 000 → 76 500) n'a pas fait 67 %
    // du chemin parce qu'elle a 51 531 abonnés : elle en a fait 2 %. C'est ce chiffre qui compte dans la note.
    const depart = r.followers_initiaux === null || r.followers_initiaux === undefined ? null : Number(r.followers_initiaux);
    const actuels = r.followers_actuels === null ? null : Number(r.followers_actuels);
    const progressionDepart = depart !== null && actuels !== null && Number(r.followers_cibles) > depart
      ? Math.max(0, (actuels - depart) / (Number(r.followers_cibles) - depart)) * 100 : null;
    const engagement = r.engagement_moyen === null ? null : Number(r.engagement_moyen);
    return { ...r, progression, progression_depart: progressionDepart, engagement };
  });

  const meilleurEng = Math.max(0, ...comparaisons.map((c) => c.engagement ?? 0)) || null;
  // Moyenne sur les seules mesures qui ont une portée : une mesure sans portée ne compte pas comme 0.
  const reachMoyenDe = (c: any) => (c.reach !== null && Number(c.captures_portee) > 0 ? Number(c.reach) / Number(c.captures_portee) : null);
  // Pour la note, la portée est rapportée aux abonnés : une grande page n'a pas une meilleure note juste parce qu'elle est grande.
  const porteeRelativeDe = (c: any) => {
    const r = reachMoyenDe(c);
    return r === null || c.followers_actuels === null || Number(c.followers_actuels) <= 0 ? null : r / Number(c.followers_actuels);
  };
  const meilleurePortee = Math.max(0, ...comparaisons.map((c) => porteeRelativeDe(c) ?? 0)) || null;

  const rythmeDe = (code: string): number | null => {
    const r = rythmes.get(code);
    return r === null || r === undefined ? null : Math.max(0, Math.min(1, r)) * 30;
  };
  const pages = comparaisons.map((c) => {
    const reachMoyen = reachMoyenDe(c);
    const score = scorePage([
      // Progression vers l'objectif : le rythme tenu de Cap 2027 (100 % = la cible arrive à temps), pas les abonnés bruts.
      { nom: 'Rythme vers la cible', max: 30, valeur: rythmeDe(c.code) },
      { nom: 'Engagement moyen', max: 25, valeur: scoreRelatif(c.engagement, meilleurEng, 25) },
      { nom: 'Portée rapportée aux abonnés', max: 20, valeur: scoreRelatif(porteeRelativeDe(c), meilleurePortee, 20) },
    ]);
    return { ...c, reach_moyen: reachMoyen, score: score.score, score_partiel: score.partiel, score_forts: score.forts, score_faibles: score.faibles };
  });

  const somme = (cle: 'likes' | 'comments' | 'shares' | 'reach') => {
    const valeurs = rows.map((r) => r[cle]).filter((v) => v !== null);
    return valeurs.length === 0 ? null : valeurs.reduce((s, v) => s + Number(v), 0);
  };

  return {
    totaux: {
      pages: rows.length,
      pagesAvecAbonnes: rows.filter((r) => r.followers_actuels !== null).length,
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
