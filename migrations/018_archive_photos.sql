-- Photos de publication de plus de 6 mois ramenées en vignette d'archive (360 px), une seule fois.
ALTER TABLE medias ADD COLUMN IF NOT EXISTS archivee boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS medias_a_archiver ON medias (id) WHERE NOT archivee AND kind = 'publication';
