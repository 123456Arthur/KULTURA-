-- Programme de la semaine fixé : calculé une fois par page et par semaine commencée, il ne change plus jusqu'au dimanche.
-- Le lundi, ce qui a été copié ou préparé reste exact toute la semaine. Donnée dérivée : elle n'est pas sauvegardée.
-- « version » : version du calcul qui l'a produit. Un programme fixé ne change plus ; un nouveau calcul vaut dès le lundi suivant.
CREATE TABLE IF NOT EXISTS programmes_semaine (
  page_id uuid NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  lundi date NOT NULL,
  contenu jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1,
  calcule_le timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (page_id, lundi)
);
ALTER TABLE programmes_semaine ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
