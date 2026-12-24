-- Sécurité des comptes : sessions révocables stockées en base, limitation des tentatives de connexion,
-- changement de mot de passe obligatoire, comptes administrateurs multiples.

ALTER TABLE users ADD COLUMN IF NOT EXISTS doit_changer_mot_de_passe boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mot_de_passe_modifie_le timestamptz;

-- Le jeton de session n'est jamais stocké : seule son empreinte HMAC l'est.
CREATE TABLE IF NOT EXISTS sessions (
  id_jeton          text PRIMARY KEY,
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cree_le           timestamptz NOT NULL DEFAULT now(),
  derniere_activite timestamptz NOT NULL DEFAULT now(),
  expire_le         timestamptz NOT NULL,
  revoquee_le       timestamptz
);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expire_le_idx ON sessions (expire_le);

-- Compteur d'échecs par adresse e-mail (« courriel:… ») et par adresse IP (« ip:… »).
CREATE TABLE IF NOT EXISTS tentatives_connexion (
  cle           text PRIMARY KEY,
  echecs        integer NOT NULL DEFAULT 0,
  premier_echec timestamptz NOT NULL DEFAULT now(),
  bloque_jusqu  timestamptz
);

-- L'ancien mot de passe administrateur a été écrit dans une conversation :
-- chaque administrateur existant doit en choisir un nouveau à sa prochaine connexion.
UPDATE users SET doit_changer_mot_de_passe = true WHERE role = 'administrateur';
