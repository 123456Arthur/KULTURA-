-- Propriétaire du site : un seul compte, le seul qui peut ajouter des comptes, changer un rôle,
-- désactiver un accès ou réinitialiser un mot de passe. Les autres administrateurs consultent seulement.

ALTER TABLE users ADD COLUMN IF NOT EXISTS proprietaire boolean NOT NULL DEFAULT false;

-- Une seule ligne peut porter le drapeau : la contrainte est imposée par la base elle-même.
CREATE UNIQUE INDEX IF NOT EXISTS users_un_seul_proprietaire ON users (proprietaire) WHERE proprietaire;

-- Base existante sans propriétaire : le premier administrateur actif le devient.
UPDATE users
   SET proprietaire = true
 WHERE id = (
         SELECT id FROM users
          WHERE role = 'administrateur' AND actif
          ORDER BY created_at, email
          LIMIT 1)
   AND NOT EXISTS (SELECT 1 FROM users WHERE proprietaire);
