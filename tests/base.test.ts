// Choix de la base active et options de connexion : fonctions pures, sans base de données.
import { describe, it, expect } from 'vitest';
import { baseActive, baseOrigine, optionsConnexion } from '../src/lib/base';
import { ordreDeCopie } from '../src/lib/bascule-base';

const NEON = 'postgres://pilotage:secret@ep-test.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require';

describe('Choix de la base active', () => {
  it('reste sur la base d’origine tant que NOUVELLE_BASE_URL est absente ou vide', () => {
    const env = { DATABASE_URL: 'postgres://u:p@dpg-test/pilotage', DATABASE_SSL: 'false' };
    expect(baseActive(env)).toEqual({ url: env.DATABASE_URL, tls: false, cible: 'origine' });
    expect(baseActive({ ...env, NOUVELLE_BASE_URL: '   ' }).cible).toBe('origine');
  });

  it('bascule vers la nouvelle base dès que NOUVELLE_BASE_URL est renseignée, avec TLS', () => {
    const env = { DATABASE_URL: 'postgres://u:p@dpg-test/pilotage', NOUVELLE_BASE_URL: NEON };
    expect(baseActive(env)).toEqual({ url: NEON, tls: true, cible: 'nouvelle' });
    expect(baseOrigine(env).url).toBe(env.DATABASE_URL);
  });

  it('refuse de démarrer sans aucune URL de base', () => {
    expect(() => baseActive({})).toThrow('DATABASE_URL est requis.');
  });
});

describe('Options de connexion', () => {
  it('retire sslmode et channel_binding, et vérifie le certificat quand TLS est demandé', () => {
    const options = optionsConnexion({ url: NEON, tls: true, cible: 'nouvelle' });
    expect(options.connectionString).not.toContain('sslmode');
    expect(options.connectionString).not.toContain('channel_binding');
    expect(options.connectionString).toContain('ep-test.eu-central-1.aws.neon.tech');
    expect(options.ssl).toEqual({ rejectUnauthorized: true });
  });

  it('garde l’URL telle quelle sans TLS (réseau interne de Render)', () => {
    const url = 'postgres://u:p@dpg-test/pilotage';
    expect(optionsConnexion({ url, tls: false, cible: 'origine' })).toEqual({ connectionString: url });
  });
});

describe('Ordre de copie des tables', () => {
  it('copie chaque table après celles dont elle dépend', () => {
    const ordre = ordreDeCopie(['posts', 'pages', 'medias'], [['posts', 'pages'], ['medias', 'posts']]);
    expect(ordre).toEqual(['pages', 'posts', 'medias']);
  });

  it('ignore les références à soi-même et les dépendances vers une table absente', () => {
    expect(ordreDeCopie(['a', 'b'], [['a', 'a'], ['b', 'inconnue']])).toEqual(['a', 'b']);
  });

  it('refuse les dépendances circulaires au lieu de copier dans le mauvais ordre', () => {
    expect(() => ordreDeCopie(['a', 'b'], [['a', 'b'], ['b', 'a']])).toThrow('circulaires');
  });
});
