-- Identifiant Facebook de Natiora Kely : celui que Meta renvoie pour le token de la Page (me/accounts).
-- L'identifiant issu du lien (100063752211696) ne correspond pas à la Page que le token administre.
UPDATE pages
   SET facebook_page_id = '112531623951993'
 WHERE code = 'natiora-kely'
   AND facebook_page_id = '100063752211696';
