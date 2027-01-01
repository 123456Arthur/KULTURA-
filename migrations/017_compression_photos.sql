-- Photos compressées avant stockage (base gratuite limitée à 1 Go).
-- Les photos déjà en base sont recompressées peu à peu par les passes de collecte.
-- Les captures ajoutées à la main ne sont jamais recompressées.
ALTER TABLE medias ADD COLUMN IF NOT EXISTS compressee boolean NOT NULL DEFAULT false;
UPDATE medias SET compressee = true WHERE origine = 'capture' AND NOT compressee;
CREATE INDEX IF NOT EXISTS medias_a_compresser ON medias (id) WHERE NOT compressee;
