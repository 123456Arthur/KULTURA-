// Envoi des e-mails par SMTP (réinitialisation du mot de passe, test de configuration).
// Configuration uniquement par variables d'environnement : SMTP_HOTE, SMTP_PORT, SMTP_UTILISATEUR,
// SMTP_MOT_DE_PASSE, SMTP_EXPEDITEUR. Le port 465 ouvre une connexion chiffrée dès le départ ; les autres ports
// passent par STARTTLS, exigé pour que le mot de passe SMTP ne circule jamais en clair.
// Aucune valeur secrète n'est écrite dans les messages d'erreur : seuls les noms des variables et le code d'erreur.
import nodemailer from 'nodemailer';

export interface MessageCourriel {
  a: string;
  sujet: string;
  texte: string;
  html: string;
}

/** Ce qu'un transport doit savoir faire ici. Un faux transport peut le remplacer dans les tests. */
export interface TransportCourriel {
  sendMail(options: { from: string; to: string; subject: string; text: string; html: string }): Promise<unknown>;
}

interface ConfigurationSmtp {
  hote: string;
  port: number;
  utilisateur: string;
  motDePasse: string;
  expediteur: string;
}

type Lecture = { ok: true; configuration: ConfigurationSmtp } | { ok: false; manquantes: string[] };

function lireConfiguration(env: NodeJS.ProcessEnv): Lecture {
  const lire = (nom: string): string => (env[nom] ?? '').trim();
  const hote = lire('SMTP_HOTE');
  const portBrut = lire('SMTP_PORT');
  const utilisateur = lire('SMTP_UTILISATEUR');
  // Les mots de passe d'application Google sont affichés par groupes de quatre lettres : les espaces sont retirés.
  const motDePasse = lire('SMTP_MOT_DE_PASSE').replace(/\s+/g, '');
  const expediteur = lire('SMTP_EXPEDITEUR');
  const port = Number(portBrut);
  const portValide = /^\d+$/.test(portBrut) && port >= 1 && port <= 65535;

  const manquantes: string[] = [];
  if (hote === '') manquantes.push('SMTP_HOTE');
  if (!portValide) manquantes.push('SMTP_PORT');
  if (utilisateur === '') manquantes.push('SMTP_UTILISATEUR');
  if (motDePasse === '') manquantes.push('SMTP_MOT_DE_PASSE');
  if (expediteur === '') manquantes.push('SMTP_EXPEDITEUR');
  if (manquantes.length > 0) return { ok: false, manquantes };

  return { ok: true, configuration: { hote, port, utilisateur, motDePasse, expediteur } };
}

/** Noms des variables absentes ou invalides. Aucune valeur n'est renvoyée. */
export function variablesSmtpManquantes(env: NodeJS.ProcessEnv = process.env): string[] {
  const lecture = lireConfiguration(env);
  return lecture.ok ? [] : lecture.manquantes;
}

/** Vrai si toutes les variables SMTP sont présentes et valides. */
export function courrielConfigure(env: NodeJS.ProcessEnv = process.env): boolean {
  return variablesSmtpManquantes(env).length === 0;
}

function creerTransport(c: ConfigurationSmtp): TransportCourriel {
  return nodemailer.createTransport({
    host: c.hote,
    port: c.port,
    // Port 465 : TLS dès la connexion. Autres ports : STARTTLS obligatoire, sinon l'envoi est refusé.
    secure: c.port === 465,
    requireTLS: c.port !== 465,
    auth: { user: c.utilisateur, pass: c.motDePasse },
    connectionTimeout: 15_000,
    socketTimeout: 30_000,
  });
}

/** Causes fréquentes, expliquées sans jamais citer une valeur. */
const AIDES: Record<string, string> = {
  EAUTH: 'identifiants refusés : vérifie SMTP_UTILISATEUR et SMTP_MOT_DE_PASSE (pour Gmail, un mot de passe d’application)',
  ECONNECTION: 'connexion impossible : vérifie SMTP_HOTE et SMTP_PORT',
  ESOCKET: 'connexion interrompue : vérifie SMTP_HOTE et SMTP_PORT',
  ETIMEDOUT: 'délai dépassé : vérifie SMTP_HOTE et SMTP_PORT',
};

function erreurEnvoi(err: unknown): Error {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  if (typeof code !== 'string') return new Error('Envoi SMTP refusé.');
  return new Error(`Envoi SMTP refusé (${code}) : ${AIDES[code] ?? 'réponse inattendue du serveur d’envoi'}.`);
}

/**
 * Envoie un message. Refuse sans rien tenter si la configuration est incomplète.
 * Le transport peut être remplacé (tests) ; sans lui, le transport SMTP configuré est utilisé.
 */
export async function envoyerCourriel(message: MessageCourriel, transport?: TransportCourriel): Promise<void> {
  const lecture = lireConfiguration(process.env);
  if (!lecture.ok) {
    throw new Error(`Envoi refusé : variables SMTP manquantes ou invalides (${lecture.manquantes.join(', ')}).`);
  }
  const c = lecture.configuration;
  const envoyeur = transport ?? creerTransport(c);
  try {
    await envoyeur.sendMail({
      from: c.expediteur,
      to: message.a,
      subject: message.sujet,
      text: message.texte,
      html: message.html,
    });
  } catch (err) {
    throw erreurEnvoi(err);
  }
}
