-- Échéance des objectifs d'abonnés : fin 2027 pour les 7 pages (décision de l'utilisateur).
-- Seules les pages sans date cible reçoivent cette échéance ; une date déjà réglée n'est jamais remplacée.
UPDATE pages SET date_cible = DATE '2027-12-31' WHERE date_cible IS NULL AND lower(code) <> 'btc';
