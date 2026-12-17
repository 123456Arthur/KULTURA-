-- Migration 003 : photos mises en cache (profil et couverture des pages, images des publications).
-- Les URL Facebook sont temporaires : chaque image est téléchargée puis stockée ici.

ALTER TABLE pages ADD COLUMN IF NOT EXISTS photo_maj_at timestamptz;

CREATE TABLE IF NOT EXISTS medias (
  id          bigserial PRIMARY KEY,
  page_id     uuid REFERENCES pages(id) ON DELETE CASCADE,
  post_id     uuid REFERENCES posts(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('profil', 'couverture', 'publication')),
  mime        text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif')),
  contenu     bytea NOT NULL,
  recupere_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT media_une_cible CHECK ((page_id IS NULL) <> (post_id IS NULL)),
  CONSTRAINT media_kind_coherent CHECK ((kind = 'publication') = (post_id IS NOT NULL)),
  CONSTRAINT media_page_kind_unique UNIQUE (page_id, kind),
  CONSTRAINT media_post_unique UNIQUE (post_id)
);
