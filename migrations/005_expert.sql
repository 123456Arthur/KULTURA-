-- Migration 005 : import de l'historique, impressions, photo ajoutée par capture, date cible.
-- Les données importées ont type_capture = 'import' : elles ne sont jamais présentées comme une capture à 36 h.
ALTER TYPE statut_capture ADD VALUE IF NOT EXISTS 'importee';
ALTER TABLE metric_snapshots DROP CONSTRAINT IF EXISTS metric_snapshots_type_capture_check;
ALTER TABLE metric_snapshots ADD CONSTRAINT metric_snapshots_type_capture_check CHECK (type_capture IN ('J+36h', 'import'));
ALTER TABLE metric_snapshots ADD COLUMN IF NOT EXISTS impressions integer;
ALTER TABLE medias ADD COLUMN IF NOT EXISTS origine text NOT NULL DEFAULT 'meta' CHECK (origine IN ('meta', 'capture'));
ALTER TABLE pages ADD COLUMN IF NOT EXISTS date_cible date;
UPDATE pages SET date_cible = '2027-12-31' WHERE code = 'natiora-kely';
