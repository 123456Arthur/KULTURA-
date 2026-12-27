-- Meta omet le champ « shares » quand une publication n'a aucun partage. Une lecture réussie (J’aime et
-- commentaires présents) sans ce champ vaut donc 0 partage : on enregistre 0 et on recalcule le taux.
-- Les valeurs d'origine sont gardées dans correctif_partages_absents pour pouvoir revenir en arrière.

CREATE TABLE correctif_partages_absents AS
  SELECT post_id, type_capture,
         engagement_rate AS taux_avant,
         denominateur_type AS denominateur_avant,
         donnees_indisponibles AS indisponibles_avant
    FROM metric_snapshots
   WHERE shares IS NULL AND likes IS NOT NULL AND comments IS NOT NULL;

-- Même règle que tauxEngagement (src/lib/calculs.ts) : portée si elle existe, sinon abonnés à la capture.
UPDATE metric_snapshots m
   SET shares = 0,
       engagement_rate = CASE
         WHEN m.reach > 0 THEN (m.likes + m.comments)::numeric / m.reach
         WHEN m.followers_at_capture > 0 THEN (m.likes + m.comments)::numeric / m.followers_at_capture
       END,
       denominateur_type = CASE
         WHEN m.reach > 0 THEN 'portee'
         WHEN m.followers_at_capture > 0 THEN 'abonnes'
       END
  FROM correctif_partages_absents c
 WHERE c.post_id = m.post_id AND c.type_capture = m.type_capture;

-- Une métrique qui a une valeur n'est jamais listée comme indisponible (partages corrigés, taux calculé…).
UPDATE metric_snapshots m
   SET donnees_indisponibles = ARRAY(
         SELECT c FROM unnest(m.donnees_indisponibles) AS c
          WHERE NOT (
                (c = 'likes' AND m.likes IS NOT NULL)
             OR (c = 'comments' AND m.comments IS NOT NULL)
             OR (c = 'shares' AND m.shares IS NOT NULL)
             OR (c = 'views' AND m.views IS NOT NULL)
             OR (c = 'reach' AND m.reach IS NOT NULL)
             OR (c = 'impressions' AND m.impressions IS NOT NULL)
             OR (c = 'engagement_rate' AND m.engagement_rate IS NOT NULL)
             OR (c = 'followers_at_capture' AND m.followers_at_capture IS NOT NULL)))
 WHERE cardinality(m.donnees_indisponibles) > 0;
