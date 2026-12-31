// Défense contre la copie et contre l'abus de l'API.
// - Pièges : chemins qui ressemblent à des fichiers sensibles (secrets, code, sauvegardes, outils d'administration).
//   Aucune page ni aucune route de l'application ne les utilise. Une tentative reçoit une réponse « Introuvable »
//   après un délai, et elle est journalisée (heure, chemin, adresse) dans le journal de sécurité du propriétaire.
// - Limite de débit par adresse : elle ralentit l'aspiration automatique du site et de ses données.
// - En-tête X-Robots-Tag : aucun moteur de recherche n'indexe l'application.
// Une adresse n'est jamais bloquée automatiquement : sur un réseau mobile, plusieurs personnes partagent souvent la même.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { db } from '../lib/db';

type Exiger = (req: any, reply: any, minimum: 'lecteur' | 'editeur' | 'administrateur') => any;

/** Chemins qu'aucune page ni aucune route de l'application n'utilise. */
const MOTIFS_PIEGES: RegExp[] = [
  // Fichiers cachés et secrets (.env, .git, .aws, .htaccess…). .well-known reste accessible (RFC 8615).
  /^\/(?!\.well-known\/)\.[^/]/i,
  // Sauvegardes et archives à la racine : backup.zip, code.tar.gz, dump.sql…
  /^\/[^/]*\.(zip|tar|tgz|gz|rar|7z|sql|bak|old)$/i,
  // Interfaces d'administration et outils courants.
  /^\/(wp-admin|wp-login\.php|xmlrpc\.php|phpmyadmin|administrator|admin|cgi-bin|server-status|actuator)(\/|\.php|$)/i,
  // Dossiers du projet : le code n'est pas accessible.
  /^\/(src|scripts|migrations|tests|node_modules)(\/|$)/i,
  // Fichiers de configuration et de build.
  /^\/(package(-lock)?\.json|server\.js|render\.yaml|docker-compose\.yml|dockerfile|tsconfig\.json|vite\.config\.ts)$/i,
  // Routes d'API inexistantes, mais souvent recherchées.
  /^\/api\/(v1|debug|dump|export-all|backup|admin|config|secrets?|users?)(\/|$)/i,
];

/** Vrai si le chemin demandé est un piège. Le chemin est décodé : l'encodage ne permet pas de le contourner. */
export function estPiege(url: string): boolean {
  const brut = url.split('?')[0] ?? '/';
  let chemin: string;
  try {
    chemin = decodeURIComponent(brut);
  } catch {
    return true;
  }
  return MOTIFS_PIEGES.some((motif) => motif.test(chemin));
}

/**
 * Vrai si la requête compte dans la limite de débit. Un piège compte toujours, même en lecture : sinon une rafale
 * de « GET /.env » ne serait jamais ralentie. Les lectures des fichiers du site et des photos ne comptent pas, pour
 * qu’une page chargée de visuels ne soit pas bloquée ; les autres appels à l’API comptent.
 */
export function doitLimiter(methode: string, url: string): boolean {
  const lecture = methode === 'GET' || methode === 'HEAD';
  if (!lecture || estPiege(url)) return true;
  const chemin = url.split('?')[0] ?? '/';
  return chemin.startsWith('/api/') && !chemin.startsWith('/api/medias/');
}

/** Délai imposé à une tentative sur un piège : elle devient lente, sans rien révéler. */
function delaiPiegeMs(): number {
  const valeur = Number(process.env.DELAI_PIEGE_MS ?? 1500);
  return Number.isFinite(valeur) && valeur >= 0 ? Math.min(valeur, 10_000) : 1500;
}

/** Limite de débit par adresse : au plus `max` requêtes dans une fenêtre glissante de `fenetreMs`. */
export class LimiteDebit {
  private readonly max: number;
  private readonly fenetreMs: number;
  private readonly passages = new Map<string, number[]>();
  private dernierePurge = 0;

  constructor(max: number, fenetreMs: number) {
    this.max = max;
    this.fenetreMs = fenetreMs;
  }

  autoriser(cle: string, maintenant: number = Date.now()): boolean {
    const debut = maintenant - this.fenetreMs;
    const recents = (this.passages.get(cle) ?? []).filter((t) => t > debut);
    const autorise = recents.length < this.max;
    if (autorise) recents.push(maintenant);
    this.passages.set(cle, recents);
    // Purge au plus une fois par minute : une attaque qui fait grossir la table ne ralentit pas chaque requête.
    if (this.passages.size > 50_000 && maintenant - this.dernierePurge >= 60_000) {
      this.dernierePurge = maintenant;
      this.nettoyer(debut);
    }
    return autorise;
  }

  private nettoyer(debut: number): void {
    for (const [cle, temps] of this.passages) {
      if (temps.every((t) => t <= debut)) this.passages.delete(cle);
    }
  }
}

const attendre = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// Plafonds d'écriture : une adresse ne journalise que 20 tentatives par heure, l'ensemble 300.
// Une attaque ne peut donc pas remplir la base qui contient les données.
const journalParAdresse = new LimiteDebit(20, 3_600_000);
const journalTotal = new LimiteDebit(300, 3_600_000);

/** Écrit la tentative en base. Une erreur ici ne change jamais la réponse donnée à l'intrus. */
async function journaliserPiege(req: FastifyRequest): Promise<void> {
  if (!journalParAdresse.autoriser(req.ip) || !journalTotal.autoriser('total')) return;
  try {
    const chemin = (req.url.split('?')[0] ?? '/').slice(0, 300);
    const agent = String(req.headers['user-agent'] ?? '').slice(0, 200);
    await db().query('INSERT INTO pieges_acces (chemin, ip, user_agent) VALUES ($1, $2, $3)', [
      chemin,
      req.ip.slice(0, 64),
      agent,
    ]);
    // Conservation de 30 jours et 20 000 lignes au plus : nettoyage occasionnel, sans tâche planifiée supplémentaire.
    if (Math.random() < 0.01) {
      await db().query(`DELETE FROM pieges_acces WHERE cree_le < now() - interval '30 days'`);
      await db().query(`DELETE FROM pieges_acces WHERE id <= (SELECT id FROM pieges_acces ORDER BY id DESC OFFSET 20000 LIMIT 1)`);
    }
  } catch (erreur) {
    req.log.warn({ erreur }, 'Tentative sur un piège non journalisée');
  }
}

export function enregistrerDefense(app: FastifyInstance): void {
  const limite = new LimiteDebit(600, 60_000);
  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    reply.header('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet, noimageindex');
    // Les lectures de fichiers ne comptent pas dans la limite, sinon une page chargée de visuels
    // ou de scripts serait bloquée à tort, et plusieurs personnes derrière une même adresse
    // se partageraient un quota absurde : les fichiers du site (hors /api/) et les photos
    // (protégées par session) sont exemptés. Les pièges et les appels à l’API restent contrôlés.
    if (doitLimiter(req.method, req.url) && !limite.autoriser(req.ip)) {
      reply.header('Retry-After', '60');
      return reply.code(429).send({ erreur: 'Trop de requêtes. Réessaie dans une minute.' });
    }
    if (estPiege(req.url)) {
      await journaliserPiege(req);
      await attendre(delaiPiegeMs());
      return reply.code(404).send({ erreur: 'Introuvable' });
    }
  });
}

/** Journal des tentatives, réservé à l'administrateur. */
export function enregistrerSecurite(app: FastifyInstance, exiger: Exiger): void {
  app.get('/api/securite/pieges', async (req, reply) => {
    if (!exiger(req, reply, 'administrateur')) return;
    const { rows: [semaine] } = await db().query<{ tentatives: number; adresses: number }>(
      `SELECT count(*)::int AS tentatives, count(DISTINCT ip)::int AS adresses
         FROM pieges_acces WHERE cree_le > now() - interval '7 days'`,
    );
    const { rows: derniers } = await db().query(
      'SELECT cree_le, chemin, ip, user_agent FROM pieges_acces ORDER BY cree_le DESC LIMIT 20',
    );
    return { semaine, derniers };
  });
}
