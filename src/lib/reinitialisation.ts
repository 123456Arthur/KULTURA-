// Réinitialisation du mot de passe par lien envoyé par e-mail : jetons, liens et messages.
// Le jeton n'est jamais stocké : seule son empreinte SHA-256 l'est. Une copie de la base ne permet donc
// d'utiliser aucun lien.
import { createHash, randomBytes } from 'node:crypto';
import type { MessageCourriel } from './courriel';

/** Durée de validité d'un lien, en minutes. */
export const DUREE_LIEN_MINUTES = 60;

/** Adresse publique du site, utilisée quand APP_URL n'est pas défini. */
export const ADRESSE_PUBLIQUE_PAR_DEFAUT = 'https://pilotage-reseaux-81vv.onrender.com';

export function genererJeton(): { jeton: string; empreinte: string } {
  const jeton = randomBytes(32).toString('base64url');
  return { jeton, empreinte: empreinteJeton(jeton) };
}

export function empreinteJeton(jeton: string): string {
  return createHash('sha256').update(jeton, 'utf8').digest('hex');
}

/**
 * Lien ouvert depuis l'e-mail. L'adresse vient de la configuration (APP_URL), jamais de l'en-tête Host
 * de la requête : un en-tête falsifié ne peut donc pas transformer le lien en piège.
 */
export function lienReinitialisation(jeton: string): string {
  const base = (process.env.APP_URL ?? '').trim() || ADRESSE_PUBLIQUE_PAR_DEFAUT;
  return `${base.replace(/\/+$/, '')}/reinitialiser?jeton=${encodeURIComponent(jeton)}`;
}

const ECHAPPEMENTS: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function echapper(texte: string): string {
  return texte.replace(/[&<>"']/g, (c) => ECHAPPEMENTS[c] ?? c);
}

/** Habillage commun des e-mails, dans les couleurs du site. */
function enveloppeHtml(titre: string, contenu: string): string {
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${echapper(titre)}</title>
</head>
<body style="margin:0;padding:0;background:#f6f1e7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f1e7;padding:32px 16px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:32px;font-family:Georgia,'Times New Roman',serif;color:#1d2a24;">
<tr><td>
<p style="margin:0 0 12px;font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#1f5c46;">Pilotage des réseaux</p>
${contenu}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

/** Message envoyé quand une réinitialisation est demandée. Le nom est échappé dans la version HTML. */
export function messageReinitialisation(destinataire: { a: string; nom: string }, lien: string): MessageCourriel {
  const nom = destinataire.nom.trim();
  const texte = [
    `Bonjour ${nom},`,
    '',
    'Tu as demandé à réinitialiser ton mot de passe sur Pilotage des réseaux.',
    'Ouvre ce lien pour choisir un nouveau mot de passe :',
    '',
    lien,
    '',
    `Le lien expire dans ${DUREE_LIEN_MINUTES} minutes et ne fonctionne qu’une fois.`,
    'Si tu n’es pas à l’origine de cette demande, ignore ce message : ton mot de passe ne change pas.',
    'Ne transmets ce lien à personne.',
  ].join('\n');

  const nomHtml = echapper(nom);
  const lienHtml = echapper(lien);
  const html = enveloppeHtml('Réinitialisation de ton mot de passe', `<h1 style="margin:0 0 16px;font-size:24px;font-weight:600;">Bonjour ${nomHtml},</h1>
<p style="margin:0 0 20px;font-size:16px;line-height:1.6;">Tu as demandé à réinitialiser ton mot de passe. Ouvre le lien ci-dessous pour en choisir un nouveau.</p>
<p style="margin:0 0 24px;"><a href="${lienHtml}" style="display:inline-block;background:#1f5c46;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:999px;font-family:Arial,Helvetica,sans-serif;font-size:15px;">Choisir un nouveau mot de passe</a></p>
<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#4a5a52;">Le lien expire dans ${DUREE_LIEN_MINUTES} minutes et ne fonctionne qu’une fois. Si le bouton ne s’ouvre pas, copie cette adresse dans ton navigateur :<br><span style="word-break:break-all;">${lienHtml}</span></p>
<p style="margin:0;font-size:14px;line-height:1.6;color:#4a5a52;">Si tu n’es pas à l’origine de cette demande, ignore ce message : ton mot de passe ne change pas.</p>`);

  return { a: destinataire.a, sujet: 'Réinitialisation de ton mot de passe', texte, html };
}

/** Message de test, envoyé depuis les réglages pour vérifier la configuration. */
export function messageTest(destinataire: { a: string; nom: string }): MessageCourriel {
  const nom = destinataire.nom.trim();
  const texte = [
    `Bonjour ${nom},`,
    '',
    'Si tu lis ce message, l’envoi des e-mails de Pilotage des réseaux fonctionne.',
    'Les liens « Mot de passe oublié » peuvent donc être envoyés.',
  ].join('\n');

  const html = enveloppeHtml('Test d’envoi des e-mails', `<h1 style="margin:0 0 16px;font-size:24px;font-weight:600;">Bonjour ${echapper(nom)},</h1>
<p style="margin:0;font-size:16px;line-height:1.6;">Si tu lis ce message, l’envoi des e-mails de Pilotage des réseaux fonctionne. Les liens « Mot de passe oublié » peuvent donc être envoyés.</p>`);

  return { a: destinataire.a, sujet: 'Test d’envoi des e-mails', texte, html };
}

/**
 * Avis envoyé à l'ancienne adresse quand l'adresse de connexion change. La nouvelle adresse n'y figure pas :
 * si le changement est frauduleux, l'avis ne doit pas en donner d'information utile.
 */
export function messageAdresseModifiee(destinataire: { a: string; nom: string }): MessageCourriel {
  const nom = destinataire.nom.trim();
  const texte = [
    `Bonjour ${nom},`,
    '',
    'L’adresse e-mail de ton compte Pilotage des réseaux vient d’être modifiée.',
    'Les liens de réinitialisation ne seront plus envoyés à cette adresse.',
    '',
    'Si tu n’es pas à l’origine de ce changement, préviens tout de suite le propriétaire du site.',
  ].join('\n');

  const html = enveloppeHtml('Adresse e-mail modifiée', `<h1 style="margin:0 0 16px;font-size:24px;font-weight:600;">Bonjour ${echapper(nom)},</h1>
<p style="margin:0 0 14px;font-size:16px;line-height:1.6;">L’adresse e-mail de ton compte Pilotage des réseaux vient d’être modifiée. Les liens de réinitialisation ne seront plus envoyés à cette adresse.</p>
<p style="margin:0;font-size:16px;line-height:1.6;">Si tu n’es pas à l’origine de ce changement, préviens tout de suite le propriétaire du site.</p>`);

  return { a: destinataire.a, sujet: 'Ton adresse e-mail a été modifiée', texte, html };
}
