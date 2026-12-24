-- Repères de santé de l'application : dernière passe de collecte réussie (alerte « collecte arrêtée »).
CREATE TABLE IF NOT EXISTS sante (
  cle     text PRIMARY KEY,
  valeur  text NOT NULL,
  maj_le  timestamptz NOT NULL DEFAULT now()
);
