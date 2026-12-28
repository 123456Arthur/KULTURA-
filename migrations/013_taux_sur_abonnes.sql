-- Taux d’engagement calculé sur les abonnés de la page au moment du relevé, et non plus sur la portée.
-- La portée lue par Meta (personnes uniques ayant vu le média) était souvent bien plus basse que les réactions :
-- les taux montaient de 40 % à 150 %. Seuls les taux et leur base sont recalculés : réactions, commentaires,
-- partages, vues, portée et abonnés restent exactement tels qu’ils ont été relevés.

UPDATE mesures_publication
   SET engagement_rate = ROUND((likes + comments + shares)::numeric / followers_at_capture, 4),
       denominateur_type = 'abonnes'
 WHERE likes IS NOT NULL AND comments IS NOT NULL AND shares IS NOT NULL
   AND followers_at_capture > 0;

UPDATE mesures_publication
   SET engagement_rate = NULL,
       denominateur_type = NULL
 WHERE denominateur_type = 'portee'
   AND (followers_at_capture IS NULL OR followers_at_capture <= 0
        OR likes IS NULL OR comments IS NULL OR shares IS NULL);

UPDATE metric_snapshots
   SET engagement_rate = ROUND((likes + comments + shares)::numeric / followers_at_capture, 4),
       denominateur_type = 'abonnes'
 WHERE likes IS NOT NULL AND comments IS NOT NULL AND shares IS NOT NULL
   AND followers_at_capture > 0;

UPDATE metric_snapshots
   SET engagement_rate = NULL,
       denominateur_type = NULL
 WHERE denominateur_type = 'portee'
   AND (followers_at_capture IS NULL OR followers_at_capture <= 0
        OR likes IS NULL OR comments IS NULL OR shares IS NULL);
