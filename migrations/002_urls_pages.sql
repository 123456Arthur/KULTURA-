-- Migration 002 : URL des pages (paramètres de suivi retirés) et identifiants connus.
-- facebook_page_id = NULL quand seul le nom d'utilisateur est connu : résolu ensuite via l'API.
UPDATE pages SET url = 'https://web.facebook.com/profile.php?id=100067532443440', facebook_page_id = '100067532443440' WHERE code = 'tetik-asako';
UPDATE pages SET url = 'https://web.facebook.com/FaniloMpandraharaha', facebook_page_id = NULL WHERE code = 'fanilon-mpandraharaha';
UPDATE pages SET url = 'https://web.facebook.com/profile.php?id=100068233783657', facebook_page_id = '100068233783657' WHERE code = 'leadership-training-institute';
UPDATE pages SET url = 'https://web.facebook.com/profile.php?id=100057105203790', facebook_page_id = '100057105203790' WHERE code = 'tanana-art-gallery';
UPDATE pages SET url = 'https://web.facebook.com/gazetytsidika', facebook_page_id = NULL WHERE code = 'tsidika';
UPDATE pages SET url = 'https://web.facebook.com/profile.php?id=100064197696129', facebook_page_id = '100064197696129' WHERE code = 'tatitra';
UPDATE pages SET url = 'https://web.facebook.com/profile.php?id=100063752211696', facebook_page_id = '100063752211696' WHERE code = 'natiora-kely';
