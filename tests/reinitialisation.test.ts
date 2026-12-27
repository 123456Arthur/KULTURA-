// Réinitialisation du mot de passe : jetons, liens, messages et envoi. Ces tests n'utilisent pas de base de données.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import { courrielConfigure, envoyerCourriel, variablesSmtpManquantes, type TransportCourriel } from '../src/lib/courriel';
import {
  ADRESSE_PUBLIQUE_PAR_DEFAUT, DUREE_LIEN_MINUTES, empreinteJeton, genererJeton, lienReinitialisation,
  messageAdresseModifiee, messageReinitialisation, messageTest,
} from '../src/lib/reinitialisation';

const VARIABLES_SMTP = ['SMTP_HOTE', 'SMTP_PORT', 'SMTP_UTILISATEUR', 'SMTP_MOT_DE_PASSE', 'SMTP_EXPEDITEUR'];
const MOT_DE_PASSE_SMTP = 'mot-de-passe-smtp-test-42';
const MESSAGE = { a: 'destinataire@exemple.test', sujet: 'Sujet', texte: 'Texte', html: '<p>Html</p>' };
let avant: Record<string, string | undefined> = {};

beforeEach(() => {
  avant = {};
  for (const nom of ['APP_URL', ...VARIABLES_SMTP]) {
    avant[nom] = process.env[nom];
    delete process.env[nom];
  }
});

afterEach(() => {
  for (const [nom, valeur] of Object.entries(avant)) {
    if (valeur === undefined) delete process.env[nom];
    else process.env[nom] = valeur;
  }
});

function configurerSmtp(): void {
  process.env.SMTP_HOTE = 'smtp.exemple.test';
  process.env.SMTP_PORT = '465';
  process.env.SMTP_UTILISATEUR = 'compte@exemple.test';
  process.env.SMTP_MOT_DE_PASSE = MOT_DE_PASSE_SMTP;
  process.env.SMTP_EXPEDITEUR = 'Pilotage des réseaux <compte@exemple.test>';
}

/** Faux transport : enregistre ce qui serait envoyé, ou échoue avec l'erreur donnée. */
function fauxTransport(capture: Array<Record<string, unknown>>, echec?: Error): TransportCourriel {
  return {
    sendMail: async (options) => {
      capture.push({ ...options });
      if (echec) throw echec;
      return { messageId: 'test' };
    },
  };
}

describe('Jetons de réinitialisation', () => {
  it('produit un jeton de 43 caractères base64url, différent à chaque fois', () => {
    const premier = genererJeton();
    const second = genererJeton();
    expect(premier.jeton).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(premier.jeton).not.toBe(second.jeton);
  });

  it('ne garde que l’empreinte SHA-256 : le jeton ne se retrouve jamais tel quel', () => {
    const { jeton, empreinte } = genererJeton();
    expect(empreinte).toBe(createHash('sha256').update(jeton).digest('hex'));
    expect(empreinte).toBe(empreinteJeton(jeton));
    expect(empreinte).toMatch(/^[0-9a-f]{64}$/);
    expect(empreinte).not.toContain(jeton);
  });

  it('dure 60 minutes', () => {
    expect(DUREE_LIEN_MINUTES).toBe(60);
  });
});

describe('Lien de réinitialisation', () => {
  it('utilise l’adresse publique du site quand APP_URL n’est pas défini', () => {
    expect(lienReinitialisation('abc')).toBe(`${ADRESSE_PUBLIQUE_PAR_DEFAUT}/reinitialiser?jeton=abc`);
  });

  it('utilise APP_URL, sans barre oblique finale en double', () => {
    process.env.APP_URL = 'https://exemple.test/';
    expect(lienReinitialisation('abc')).toBe('https://exemple.test/reinitialiser?jeton=abc');
  });

  it('encode le jeton', () => {
    expect(lienReinitialisation('a b&c')).toBe(`${ADRESSE_PUBLIQUE_PAR_DEFAUT}/reinitialiser?jeton=a%20b%26c`);
  });
});

describe('Messages', () => {
  it('échappe le nom dans la version HTML, sans toucher à la version texte', () => {
    const lien = 'https://exemple.test/reinitialiser?jeton=abc';
    const message = messageReinitialisation({ a: 'x@exemple.test', nom: '<img src=x onerror=alert(1)>' }, lien);
    expect(message.html).not.toContain('<img src=x');
    expect(message.html).toContain('&lt;img src=x');
    expect(message.texte).toContain('<img src=x');
  });

  it('contient le lien dans les deux versions et annonce la durée de validité', () => {
    const lien = 'https://exemple.test/reinitialiser?jeton=abc';
    const message = messageReinitialisation({ a: 'x@exemple.test', nom: 'Arthur' }, lien);
    expect(message.a).toBe('x@exemple.test');
    expect(message.sujet.length).toBeGreaterThan(0);
    expect(message.texte).toContain(lien);
    expect(message.html).toContain(lien);
    expect(message.texte).toContain('60 minutes');
  });

  it('le message de test est adressé au bon destinataire', () => {
    const message = messageTest({ a: 'x@exemple.test', nom: 'Arthur' });
    expect(message.a).toBe('x@exemple.test');
    expect(message.texte).toContain('fonctionne');
  });

  it('avis à l’ancienne adresse : échappe le nom, sans lien ni mot de passe', () => {
    const message = messageAdresseModifiee({ a: 'ancienne@exemple.test', nom: '<b>Arthur</b>' });
    expect(message.a).toBe('ancienne@exemple.test');
    expect(message.texte).toContain('vient d’être modifiée');
    expect(message.texte).not.toMatch(/https?:\/\//);
    expect(message.html).not.toContain('<b>Arthur</b>');
    expect(message.html).toContain('&lt;b&gt;Arthur&lt;/b&gt;');
  });
});

describe('Configuration SMTP', () => {
  it('signale les variables manquantes par leur nom, sans jamais afficher de valeur', () => {
    configurerSmtp();
    delete process.env.SMTP_EXPEDITEUR;
    expect(courrielConfigure()).toBe(false);
    expect(variablesSmtpManquantes()).toEqual(['SMTP_EXPEDITEUR']);
  });

  it('est complète quand les cinq variables sont présentes', () => {
    configurerSmtp();
    expect(variablesSmtpManquantes()).toEqual([]);
    expect(courrielConfigure()).toBe(true);
  });

  it('refuse l’envoi sans rien tenter quand la configuration est incomplète', async () => {
    const appels: Array<Record<string, unknown>> = [];
    const erreur = await envoyerCourriel(MESSAGE, fauxTransport(appels)).catch((e: Error) => e);
    expect(erreur).toBeInstanceOf(Error);
    expect((erreur as Error).message).toContain('SMTP_HOTE');
    expect(appels).toHaveLength(0);
  });

  it('transmet l’expéditeur configuré et le contenu du message', async () => {
    configurerSmtp();
    const appels: Array<Record<string, unknown>> = [];
    await envoyerCourriel(MESSAGE, fauxTransport(appels));
    expect(appels).toEqual([
      {
        from: 'Pilotage des réseaux <compte@exemple.test>',
        to: MESSAGE.a,
        subject: MESSAGE.sujet,
        text: MESSAGE.texte,
        html: MESSAGE.html,
      },
    ]);
  });

  it('explique une erreur d’identifiants sans révéler l’adresse ni le mot de passe', async () => {
    configurerSmtp();
    const cause = Object.assign(new Error(`535 refusé pour ${MESSAGE.a} avec ${MOT_DE_PASSE_SMTP}`), { code: 'EAUTH' });
    const erreur = (await envoyerCourriel(MESSAGE, fauxTransport([], cause)).catch((e: Error) => e)) as Error;
    expect(erreur.message).toContain('EAUTH');
    expect(erreur.message).toContain('SMTP_MOT_DE_PASSE');
    expect(erreur.message).not.toContain(MOT_DE_PASSE_SMTP);
    expect(erreur.message).not.toContain(MESSAGE.a);
  });

  it('ne garde que le code d’une erreur inconnue', async () => {
    configurerSmtp();
    const cause = Object.assign(new Error(`détail avec ${MOT_DE_PASSE_SMTP}`), { code: 'EXOTIQUE' });
    const erreur = (await envoyerCourriel(MESSAGE, fauxTransport([], cause)).catch((e: Error) => e)) as Error;
    expect(erreur.message).toBe('Envoi SMTP refusé (EXOTIQUE) : réponse inattendue du serveur d’envoi.');
  });
});
