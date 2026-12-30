-- Agent d’idées : une idée peut être saisie à la main (manuelle) ou générée par l’agent à partir d’une publication percée.
ALTER TABLE ideas ADD COLUMN IF NOT EXISTS origine text NOT NULL DEFAULT 'manuelle' CHECK (origine IN ('manuelle', 'agent'));
ALTER TABLE ideas ADD COLUMN IF NOT EXISTS source_post_id uuid REFERENCES posts(id) ON DELETE SET NULL;
-- Une publication ne génère jamais deux fois la même idée, même après relance de l’agent.
CREATE UNIQUE INDEX IF NOT EXISTS ideas_source_post_unique ON ideas (source_post_id) WHERE source_post_id IS NOT NULL;

-- Veille concurrentielle : une même entreprise n’est pas saisie deux fois dans un domaine.
CREATE UNIQUE INDEX IF NOT EXISTS competitors_domaine_nom_unique ON competitors (domaine, lower(nom));

-- Publications des concurrents, saisies à la main (Meta ne donne pas accès aux publications d’autres pages).
CREATE TABLE IF NOT EXISTS competitor_posts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competitor_id     uuid NOT NULL REFERENCES competitors(id) ON DELETE CASCADE,
  url               text,
  publie_le         timestamptz,
  format            text,
  accroche          text,
  likes             integer,
  comments          integer,
  shares            integer,
  abonnes_au_moment integer,
  notes             text,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS competitor_posts_competitor_idx ON competitor_posts (competitor_id, publie_le DESC);

-- Concurrents principaux par domaine, identifiés par recherche web (30/12/2026).
-- Seules les sources trouvées sont indiquées. Les pages Facebook non vérifiées restent « à compléter ».
INSERT INTO competitors (nom, url, domaine, notes) VALUES
  ('Programme Fihariana', 'https://fr.allafrica.com/stories/202408020153.html', 'Entrepreneuriat', 'Programme d’appui aux porteurs de projet : 26 000 porteurs appuyés selon l’article allAfrica d’août 2024. Page Facebook : à compléter.'),
  ('HUB AKAO', 'https://fr.allafrica.com/stories/202602180551.html', 'Entrepreneuriat', 'Pôle dédié à l’entrepreneuriat inauguré à Fort-Dauphin (allAfrica, février 2026). Page Facebook : à compléter.'),
  ('Stanford Seed Madagascar (SSTN)', 'https://fr.allafrica.com/stories/202602160381.html', 'Entrepreneuriat', 'Chapitre SSTN installé à Madagascar (allAfrica, février 2026). Page Facebook : à compléter.'),
  ('FES Madagascar', 'https://madagascar.fes.de/thematiques/jeune-leadership.html', 'Leadership', 'Programmes « jeune leadership » de la Fondation Friedrich-Ebert à Madagascar. Page Facebook : à compléter.'),
  ('CRESKER', 'https://fr.allafrica.com/stories/202603020444.html', 'Leadership', 'Premier Club des dirigeants lancé à Antananarivo (allAfrica, mars 2026). Page Facebook : à compléter.'),
  ('PNUD Madagascar (femmes leaders)', 'https://www.undp.org/fr/madagascar/actualites/formation-des-formatrices-les-femmes-leaders-au-coeur-dune-gouvernance-inclusive-et-dune-paix-durable', 'Leadership', 'Formations de femmes leaders menées par le PNUD. Page Facebook : à compléter.'),
  ('Is’Art Galerie', 'https://www.lexpress.mg/2025/11/exposition-isart-galerie-renait.html', 'Art malagasy et étranger', 'Galerie d’Antananarivo qui organise des expositions de peinture (L’Express de Madagascar, novembre 2025). Page Facebook : à compléter.'),
  ('Galerie Subervie', 'https://newsmada.com/?p=115998', 'Art malagasy et étranger', 'Nouvel espace d’exposition consacré à la culture malgache (Newsmada). Page Facebook : à compléter.'),
  ('Hakanto Contemporary', 'https://artnewspaper.fr/2022/03/04/avec-hakanto-contemporary-madagascar-se-dote-de-son-premier-centre-dart-contemporain', 'Art malagasy et étranger', 'Premier centre d’art contemporain de Madagascar (The Art Newspaper, mars 2022). Page Facebook : à compléter.'),
  ('Midi Madagasikara', NULL, 'Nouvelles malgaches', 'Quotidien d’Antananarivo. Site et page Facebook : à compléter (non vérifiés lors de la recherche).'),
  ('L’Express de Madagascar', 'https://www.lexpress.mg', 'Nouvelles malgaches', 'Quotidien malgache. Page Facebook : à compléter.'),
  ('Newsmada', 'https://newsmada.com', 'Nouvelles malgaches', 'Site d’information malgache. Page Facebook : à compléter.'),
  ('allAfrica', 'https://fr.allafrica.com', 'Nouvelles à l’étranger', 'Agrégateur d’articles africains, dont une rubrique Madagascar. Page Facebook : à compléter.'),
  ('Jeune Afrique', NULL, 'Nouvelles à l’étranger', 'Magazine panafricain. Site et page Facebook : à compléter (non vérifiés lors de la recherche).'),
  ('RFI Afrique', NULL, 'Nouvelles à l’étranger', 'Information internationale sur l’Afrique. Site et page Facebook : à compléter (non vérifiés lors de la recherche).'),
  ('Asako.mg', 'https://www.asako.mg', 'Travail et gestion', 'Portail d’annonces d’emploi à Madagascar. Page Facebook : à compléter.'),
  ('Indeed Madagascar', 'https://fr.indeed.com/Emplois-Madagascar', 'Travail et gestion', 'Annonces d’emploi au Madagascar. Page Facebook : à compléter.'),
  ('WWF Madagascar', 'https://wwf.panda.org/wwf_offices/madagascar', 'Nature', 'Bureau de Madagascar du WWF (protection de la nature). Page Facebook : à compléter.')
ON CONFLICT (domaine, lower(nom)) DO NOTHING;
