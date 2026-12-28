-- Migration 012 : historique des mesures d’une publication.
-- Chaque passage (capture à 36 h, import, actualisation automatique ou manuelle) ajoute une ligne.
-- Une mesure n’écrase jamais une autre : l’évolution d’une publication reste lisible dans le temps.
-- metric_snapshots reste inchangée : elle sert toujours au classement à 36 h.

CREATE TABLE IF NOT EXISTS mesures_publication (
  id                    bigserial PRIMARY KEY,
  post_id               uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  mesure_le             timestamptz NOT NULL,
  age_heures            numeric(9,2) NOT NULL CHECK (age_heures >= 0),
  origine               text NOT NULL CHECK (origine IN ('capture_36h', 'import', 'actualisation', 'manuelle')),
  likes                 integer,                       -- NULL = non fourni, jamais 0 par défaut
  comments              integer,
  shares                integer,
  views                 integer,
  reach                 integer,
  followers_at_capture  integer,
  engagement_rate       numeric(7,4),
  denominateur_type     text CHECK (denominateur_type IN ('portee', 'abonnes')),
  donnees_indisponibles text[] NOT NULL DEFAULT '{}',
  CONSTRAINT mesures_publication_unique UNIQUE (post_id, mesure_le)
);

CREATE INDEX IF NOT EXISTS mesures_publication_post_idx ON mesures_publication (post_id, mesure_le DESC);
CREATE INDEX IF NOT EXISTS mesures_publication_origine_idx ON mesures_publication (origine, mesure_le DESC);

-- Reprise de l’existant : une ligne par mesure déjà enregistrée dans metric_snapshots.
INSERT INTO mesures_publication
  (post_id, mesure_le, age_heures, origine, likes, comments, shares, views, reach, followers_at_capture,
   engagement_rate, denominateur_type, donnees_indisponibles)
SELECT ms.post_id,
       ms.captured_at,
       GREATEST(0, round((EXTRACT(EPOCH FROM (ms.captured_at - p.published_at)) / 3600)::numeric, 2)),
       CASE WHEN ms.type_capture = 'import' THEN 'import' ELSE 'capture_36h' END,
       ms.likes, ms.comments, ms.shares, ms.views, ms.reach, ms.followers_at_capture,
       ms.engagement_rate, ms.denominateur_type, ms.donnees_indisponibles
  FROM metric_snapshots ms
  JOIN posts p ON p.id = ms.post_id
ON CONFLICT (post_id, mesure_le) DO NOTHING;
