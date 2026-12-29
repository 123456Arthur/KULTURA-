-- Photos qui ne peuvent pas être copiées (hôte refusé, image trop lourde, jeton manquant) :
-- le compteur évite de les réessayer à chaque passe et de bloquer la file des nouvelles publications.
ALTER TABLE posts ADD COLUMN IF NOT EXISTS photo_echecs integer NOT NULL DEFAULT 0;
