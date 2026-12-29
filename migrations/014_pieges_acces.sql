-- Pièges d'accès : chemins que cherchent les robots de copie et les scanners (fichiers cachés, archives, code).
-- Journal de sécurité uniquement, visible par l'administrateur. Conservation : 30 jours, 20 000 lignes au plus.
CREATE TABLE IF NOT EXISTS pieges_acces (
  id bigserial PRIMARY KEY,
  chemin text NOT NULL,
  ip text,
  user_agent text,
  cree_le timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pieges_acces_cree_le_idx ON pieges_acces (cree_le DESC);
