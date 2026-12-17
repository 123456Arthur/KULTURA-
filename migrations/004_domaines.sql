-- Migration 004 : domaine d'activité de chaque page (communiqué par l'utilisateur).
-- Idempotente : relancer la migration ne change rien.
UPDATE pages SET domaine = 'Travail et gestion'          WHERE code = 'tetik-asako';
UPDATE pages SET domaine = 'Entrepreneuriat'             WHERE code = 'fanilon-mpandraharaha';
UPDATE pages SET domaine = 'Leadership'                  WHERE code = 'leadership-training-institute';
UPDATE pages SET domaine = 'Art malagasy et étranger'    WHERE code = 'tanana-art-gallery';
UPDATE pages SET domaine = 'Nouvelles malgaches'         WHERE code = 'tsidika';
UPDATE pages SET domaine = 'Nouvelles à l’étranger'      WHERE code = 'tatitra';
UPDATE pages SET domaine = 'Nature'                      WHERE code = 'natiora-kely';
