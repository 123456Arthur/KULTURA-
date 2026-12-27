-- Migration 011 : réinitialisation du mot de passe par lien envoyé par e-mail.
-- Seule l'empreinte SHA-256 du jeton est stockée, jamais le jeton ni le lien.
-- Un lien expire après 60 minutes et ne sert qu'une fois ; une nouvelle demande invalide les liens précédents du compte.

CREATE TABLE IF NOT EXISTS reinitialisations_mot_de_passe (
  id           bigserial PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  jeton_hash   text NOT NULL UNIQUE,
  cree_le      timestamptz NOT NULL DEFAULT now(),
  expire_le    timestamptz NOT NULL,
  utilise_le   timestamptz
);

-- Compte des demandes récentes par compte.
CREATE INDEX IF NOT EXISTS reinitialisations_user_cree_idx ON reinitialisations_mot_de_passe (user_id, cree_le);
