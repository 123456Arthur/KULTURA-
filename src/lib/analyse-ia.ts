// Analyse IA d’une image (optionnelle). Elle ne tourne qu’à la demande, jamais automatiquement : chaque appel est payant.
// Sans clé ANTHROPIC_API_KEY (variable Render), aucun appel réseau n’est fait et le résultat est « À compléter ».
// La clé n’apparaît jamais dans un message renvoyé ni dans un journal.
export const URL_API_IA = 'https://api.anthropic.com/v1/messages';
const VERSION_API = '2023-06-01';
const DELAI_MS = 25_000;
const MODELE_PAR_DEFAUT = 'claude-haiku-5-5';
const TYPES_ACCEPTES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export type ResultatAnalyseIA =
  | { statut: 'ok'; texte: string; modele: string }
  | { statut: 'a_completer'; raison: string };

export interface ParametresAnalyseIA {
  octets: Buffer;
  mime: string;
  /** Texte de la publication, format et résultat : aide le modèle, sans donnée personnelle. */
  contexte: string;
}

type Environnement = Record<string, string | undefined>;

export function consigneAnalyseIA(contexte: string): string {
  return [
    'Tu es un expert en réseaux sociaux et en photographie pour Facebook, consulté depuis un téléphone.',
    `Contexte de la publication : ${contexte}`,
    'Réponds en français, en au plus six puces courtes :',
    '- ce qui attire le regard dans l’image (sujet, composition, couleurs) ;',
    '- la lisibilité du texte éventuel sur l’image ;',
    '- ce qui freine (flou, encombrement, cadrage, lumière) ;',
    '- deux améliorations concrètes pour la prochaine publication.',
    'N’invente aucun chiffre ni aucune statistique. Si l’image ne permet pas d’en juger, dis-le.',
  ].join('\n');
}

/** Envoie l’image à l’API et renvoie le commentaire. Toute panne donne un « À compléter » explicite, jamais une erreur brute. */
export async function analyserImageIA(
  params: ParametresAnalyseIA,
  env: Environnement = process.env,
  fetchFn: typeof fetch = fetch,
): Promise<ResultatAnalyseIA> {
  const cle = env.ANTHROPIC_API_KEY?.trim();
  if (!cle) {
    return {
      statut: 'a_completer',
      raison: 'Clé IA non configurée. Ajoutez ANTHROPIC_API_KEY dans les variables d’environnement Render pour activer l’analyse IA. L’analyse par règles reste disponible.',
    };
  }
  if (!TYPES_ACCEPTES.has(params.mime)) {
    return { statut: 'a_completer', raison: 'Format d’image non pris en charge par l’analyse IA (JPEG, PNG, WebP ou GIF).' };
  }
  const modele = env.ANALYSE_IA_MODELE?.trim() || MODELE_PAR_DEFAUT;
  const corps = {
    model: modele,
    max_tokens: 600,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: params.mime, data: params.octets.toString('base64') } },
          { type: 'text', text: consigneAnalyseIA(params.contexte) },
        ],
      },
    ],
  };

  let reponse: Response;
  try {
    reponse = await fetchFn(URL_API_IA, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': cle, 'anthropic-version': VERSION_API },
      body: JSON.stringify(corps),
      signal: AbortSignal.timeout(DELAI_MS),
    });
  } catch {
    return { statut: 'a_completer', raison: 'L’analyse IA n’a pas répondu. Réessayez dans quelques minutes.' };
  }
  if (!reponse.ok) {
    return {
      statut: 'a_completer',
      raison: `L’analyse IA a refusé la demande (code ${reponse.status}). Vérifiez la clé et le nom du modèle dans Render.`,
    };
  }
  const json = (await reponse.json().catch(() => null)) as { content?: { type?: string; text?: string }[] } | null;
  const texte = (json?.content ?? [])
    .filter((c) => c.type === 'text')
    .map((c) => c.text ?? '')
    .join('\n')
    .trim();
  if (texte === '') return { statut: 'a_completer', raison: 'L’analyse IA a répondu sans texte exploitable.' };
  return { statut: 'ok', texte, modele };
}
