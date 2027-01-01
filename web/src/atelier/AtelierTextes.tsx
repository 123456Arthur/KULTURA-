// Atelier de texte : ce qui a fait réagir les publications d’une page, et une aide à la rédaction.
// Les repères viennent des publications mesurées de la page. Une comparaison trop petite reste « À compléter ».
// La rédaction IA est optionnelle : elle demande la clé ANTHROPIC_API_KEY côté serveur. Elle est réservée aux éditeurs.
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { A_COMPLETER, INDISPONIBLE, api, dateLocale, nombre, pourcentage } from '../api';
import { ChoixPage, useChoixPage } from '../expert/ChoixPage';
import { Chargement, Entete, Erreur, Kpi, Vide, useDonnees } from '../ui';
import './atelier.css';

// Types alignés sur GET /api/pages/:code/atelier (src/lib/atelier.ts) et POST …/redaction (src/lib/redaction-ia.ts).
type Publi = {
  id: string;
  publieeAt: string;
  format: string | null;
  lien: string | null;
  reactions: number | null;
  commentaires: number | null;
  partages: number | null;
  vues: number | null;
};
type AccrocheQuiMarche = Publi & { accroche: string; score: number };
type PhraseQuiFaitReagir = Publi & { phrase: string; partDesCommentaires: number };
type Comparaison = {
  libelle: string;
  nombreAvec: number;
  nombreSans: number;
  medianeAvec: number | null;
  medianeSans: number | null;
  ecartPourcent: number | null;
};
type VideoMeilleure = {
  id: string;
  accroche: string;
  score: number;
  vues: number | null;
  lien: string | null;
  publieeAt: string;
};
type AtelierDonnees = {
  base: { publications: number; mesurees: number; avecTexte: number; videos: number; minimum: number };
  accroches: { meilleures: AccrocheQuiMarche[]; reperes: Comparaison[] };
  legendes: { reperes: Comparaison[] };
  commentaires: { phrases: PhraseQuiFaitReagir[]; repere: Comparaison };
  videos: { nombre: number; scoreVideos: Comparaison; vues: Comparaison; meilleures: VideoMeilleure[] };
};
type AtelierReponse = { page: string; donnees: AtelierDonnees };
type Redaction = { accroches: string[]; legende: string; commentaire: string; scenario: string[] };
type ResultatRedaction =
  | { statut: 'ok'; redaction: Redaction; modele: string }
  | { statut: 'a_completer'; raison: string };

const FORMATS: [string, string][] = [
  ['photo', 'Photo'],
  ['vidéo', 'Vidéo'],
  ['carrousel', 'Carrousel'],
  ['texte', 'Texte seul'],
  ['lien', 'Lien'],
];

/** Seul un lien https devient cliquable. */
const lienSur = (lien: string | null) => (lien && /^https:\/\//.test(lien) ? lien : null);
/** Arrondi à l’entier, sans « -0 ». */
const entier = (v: number) => Math.round(v) || 0;
const medianeTexte = (v: number | null) => (v === null ? INDISPONIBLE : nombre(entier(v)));

function Section({ titre, sous, children }: { titre: string; sous?: string; children: ReactNode }) {
  return (
    <section className="carte atelier-section">
      <header className="atelier-section-tete">
        <h2>{titre}</h2>
        {sous && <p className="discret">{sous}</p>}
      </header>
      {children}
    </section>
  );
}

function BoutonCopier({ texte, libelle = 'Copier' }: { texte: string; libelle?: string }) {
  const [etat, setEtat] = useState<'repos' | 'copie' | 'echec'>('repos');

  async function copier() {
    try {
      await navigator.clipboard.writeText(texte);
      setEtat('copie');
    } catch {
      setEtat('echec');
    }
    window.setTimeout(() => setEtat('repos'), 2200);
  }

  return (
    <button type="button" className="atelier-copier" onClick={copier}>
      {etat === 'copie' ? 'Copié' : etat === 'echec' ? 'Copie impossible' : libelle}
    </button>
  );
}

type CarteProps = {
  accroche: string;
  publieeAt: string;
  format: string | null;
  score: number;
  partages?: number | null;
  vues: number | null;
  lien: string | null;
};

/** Une publication : sa première ligne, ses chiffres et un accès direct. */
function CarteTexte({ accroche, publieeAt, format, score, partages, vues, lien }: CarteProps) {
  const url = lienSur(lien);
  return (
    <article className="atelier-carte">
      <div className="atelier-meta">
        {format ?? A_COMPLETER} · {dateLocale(publieeAt)}
      </div>
      <p className="atelier-citation">« {accroche} »</p>
      <div className="atelier-chiffres">
        <span>
          Réactions + commentaires <strong>{nombre(score)}</strong>
        </span>
        {partages !== undefined && (
          <span>
            Partages <strong>{nombre(partages)}</strong>
          </span>
        )}
        <span>
          Vues <strong>{nombre(vues)}</strong>
        </span>
      </div>
      <div className="atelier-actions">
        <BoutonCopier texte={accroche} libelle="Copier l’accroche" />
        {url && (
          <a className="atelier-lien" href={url} target="_blank" rel="noopener noreferrer">
            Voir sur Facebook
          </a>
        )}
      </div>
    </article>
  );
}

/** Une ligne de comparaison. Sans assez de publications, elle dit « À compléter » et ce qui manque. */
function Repere({ r, minimum }: { r: Comparaison; minimum: number }) {
  if (r.ecartPourcent === null) {
    // Deux causes possibles : trop peu de publications d’un côté, ou une médiane de référence à 0 (écart impossible).
    const insuffisant = r.nombreAvec < minimum || r.nombreSans < minimum;
    const raison = insuffisant
      ? `Il faut au moins ${minimum} publications de chaque côté.`
      : 'La médiane des publications de référence vaut 0 : un pourcentage d’écart n’a pas de sens ici.';
    return (
      <li className="atelier-repere attente">
        <span className="atelier-repere-libelle">{r.libelle}</span>
        <span className="atelier-repere-valeur">{A_COMPLETER}</span>
        <span className="atelier-repere-detail">
          {r.nombreAvec} avec · {r.nombreSans} sans. {raison}
        </span>
      </li>
    );
  }
  const ecart = entier(r.ecartPourcent);
  const hausse = ecart >= 0;
  return (
    <li className={`atelier-repere ${hausse ? 'hausse' : 'baisse'}`}>
      <span className="atelier-repere-libelle">{r.libelle}</span>
      <span className="atelier-repere-valeur">
        {hausse && ecart > 0 ? '+' : ''}
        {nombre(ecart)} %
      </span>
      <span className="atelier-barre" aria-hidden="true">
        <span style={{ width: `${Math.min(Math.abs(ecart), 100)}%` }} />
      </span>
      <span className="atelier-repere-detail">
        Médiane {medianeTexte(r.medianeAvec)} contre {medianeTexte(r.medianeSans)} · {r.nombreAvec} avec, {r.nombreSans} sans
      </span>
    </li>
  );
}

function ListeReperes({ reperes, minimum }: { reperes: Comparaison[]; minimum: number }) {
  return (
    <ul className="atelier-reperes">
      {reperes.map((r) => (
        <Repere key={r.libelle} r={r} minimum={minimum} />
      ))}
    </ul>
  );
}

function Contenu({ page, d }: { page: string; d: AtelierDonnees }) {
  const minimum = d.base.minimum;
  return (
    <>
      <div className="atelier-chiffres-base">
        <Kpi libelle="Publications" valeur={nombre(d.base.publications)} detail={page} />
        <Kpi libelle="Mesurées" valeur={nombre(d.base.mesurees)} detail="à 36 h ou importées" />
        <Kpi libelle="Avec un texte" valeur={nombre(d.base.avecTexte)} />
        <Kpi libelle="Vidéos" valeur={nombre(d.base.videos)} detail="mesurées" />
      </div>

      <Section
        titre="Accroches qui ont percé"
        sous="Les cinq premières lignes qui ont le plus fait réagir : réactions et commentaires ensemble."
      >
        {d.accroches.meilleures.length === 0 ? (
          <p className="discret">{A_COMPLETER} : aucune publication mesurée avec un texte pour l’instant.</p>
        ) : (
          <div className="atelier-cartes">
            {d.accroches.meilleures.map((p) => (
              <CarteTexte
                key={p.id}
                accroche={p.accroche}
                publieeAt={p.publieeAt}
                format={p.format}
                score={p.score}
                partages={p.partages}
                vues={p.vues}
                lien={p.lien}
              />
            ))}
          </div>
        )}
        <h3 className="atelier-sous-titre">Ce qui distingue vos accroches</h3>
        <ListeReperes reperes={d.accroches.reperes} minimum={minimum} />
      </Section>

      <Section
        titre="Légendes"
        sous="Médiane des réactions et commentaires : les légendes qui ont une caractéristique, comparées aux autres."
      >
        <ListeReperes reperes={d.legendes.reperes} minimum={minimum} />
      </Section>

      <Section
        titre="Commentaires à provoquer"
        sous="Les phrases d’invitation des publications qui ont fait le plus commenter. Reprenez la forme, jamais le sujet tel quel."
      >
        {d.commentaires.phrases.length === 0 ? (
          <p className="discret">
            {A_COMPLETER} : il faut une publication avec une question ou un appel à réagir, et au moins 10 interactions.
          </p>
        ) : (
          <ul className="atelier-phrases">
            {d.commentaires.phrases.map((p) => (
              <li key={p.id} className="atelier-carte">
                <p className="atelier-citation">« {p.phrase} »</p>
                <div className="atelier-chiffres">
                  <span>
                    Commentaires <strong>{nombre(p.commentaires)}</strong>
                  </span>
                  <span>
                    Réactions <strong>{nombre(p.reactions)}</strong>
                  </span>
                  <span>
                    <strong>{pourcentage(p.partDesCommentaires * 100, 0)}</strong> des interactions sont des commentaires
                  </span>
                </div>
                <div className="atelier-actions">
                  <BoutonCopier texte={p.phrase} libelle="Copier la phrase" />
                  {lienSur(p.lien) && (
                    <a className="atelier-lien" href={lienSur(p.lien) ?? undefined} target="_blank" rel="noopener noreferrer">
                      Voir sur Facebook
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        <ListeReperes reperes={[d.commentaires.repere]} minimum={minimum} />
      </Section>

      <Section
        titre="Vidéos"
        sous="Ce que les vidéos de cette page ont fait, comparé aux autres formats mesurés."
      >
        {d.videos.nombre === 0 ? (
          <p className="discret">{A_COMPLETER} : aucune vidéo mesurée sur cette page pour l’instant.</p>
        ) : (
          <>
            <ListeReperes reperes={[d.videos.scoreVideos, d.videos.vues]} minimum={minimum} />
            {d.videos.meilleures.length > 0 && (
              <div className="atelier-videos">
                {d.videos.meilleures.map((v) => (
                  <CarteTexte
                    key={v.id}
                    accroche={v.accroche}
                    publieeAt={v.publieeAt}
                    format="vidéo"
                    score={v.score}
                    vues={v.vues}
                    lien={v.lien}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </Section>
    </>
  );
}

function Propositions({ r, modele }: { r: Redaction; modele: string }) {
  return (
    <div className="atelier-propositions">
      <h3 className="atelier-sous-titre">Accroches proposées</h3>
      <ol className="atelier-liste">
        {r.accroches.map((a, i) => (
          <li key={i} className="atelier-bloc">
            <p className="atelier-citation">« {a} »</p>
            <BoutonCopier texte={a} libelle="Copier l’accroche" />
          </li>
        ))}
      </ol>

      <h3 className="atelier-sous-titre">Légende</h3>
      <div className="atelier-bloc">
        <p>{r.legende}</p>
        <BoutonCopier texte={r.legende} libelle="Copier la légende" />
      </div>

      {r.commentaire && (
        <>
          <h3 className="atelier-sous-titre">Premier commentaire</h3>
          <div className="atelier-bloc">
            <p>{r.commentaire}</p>
            <BoutonCopier texte={r.commentaire} libelle="Copier le commentaire" />
          </div>
        </>
      )}

      {r.scenario.length > 0 && (
        <>
          <h3 className="atelier-sous-titre">Scénario en trois plans</h3>
          <ol className="atelier-liste">
            {r.scenario.map((plan, i) => (
              <li key={i} className="atelier-bloc">
                <p>{plan}</p>
              </li>
            ))}
          </ol>
        </>
      )}

      <p className="discret atelier-fin">
        Proposition du modèle {modele}. Relisez chaque chiffre, chaque nom et chaque date avant de publier : elle peut se tromper.
      </p>
    </div>
  );
}

function RedactionIA({ code }: { code: string }) {
  const idSujet = useId();
  const [sujet, setSujet] = useState('');
  const [format, setFormat] = useState('photo');
  const [occupe, setOccupe] = useState(false);
  const [resultat, setResultat] = useState<ResultatRedaction | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  // Même règle que le serveur : les espaces répétés sont réduits avant de compter.
  const sujetNet = sujet.replace(/\s+/g, ' ').trim();
  const longueur = Array.from(sujetNet).length;
  const peutEnvoyer = longueur >= 5 && longueur <= 300 && !occupe;

  async function envoyer(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!peutEnvoyer) return;
    setOccupe(true);
    setErreur(null);
    setResultat(null);
    try {
      const reponse = await api<ResultatRedaction>(`/pages/${code}/redaction`, {
        method: 'POST',
        body: JSON.stringify({ sujet: sujetNet, format }),
      });
      setResultat(reponse);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : 'La rédaction a échoué. Réessayez.');
    } finally {
      setOccupe(false);
    }
  }

  return (
    <div className="atelier-redaction">
      <form className="atelier-form" onSubmit={envoyer}>
        <label className="champ-etiquette" htmlFor={idSujet}>
          Sujet de la publication
        </label>
        <textarea
          id={idSujet}
          rows={3}
          maxLength={300}
          value={sujet}
          onChange={(e) => setSujet(e.target.value)}
          placeholder="Ex. : l’annonce d’une formation, une recette de saison, un fait réel que vous avez vérifié"
        />
        <div className="atelier-form-ligne">
          <label className="atelier-format">
            Format
            <select value={format} onChange={(e) => setFormat(e.target.value)}>
              {FORMATS.map(([valeur, libelle]) => (
                <option key={valeur} value={valeur}>
                  {libelle}
                </option>
              ))}
            </select>
          </label>
          <span className="discret">{longueur} / 300</span>
          <button type="submit" disabled={!peutEnvoyer}>
            {occupe ? 'Rédaction en cours…' : 'Rédiger'}
          </button>
        </div>
      </form>

      {erreur && <Erreur texte={erreur} />}
      {resultat?.statut === 'a_completer' && (
        <div className="atelier-avertissement" role="status">
          <strong>{A_COMPLETER}</strong>
          <p>{resultat.raison}</p>
        </div>
      )}
      {resultat?.statut === 'ok' && <Propositions r={resultat.redaction} modele={resultat.modele} />}
    </div>
  );
}

/** Écran de l’atelier : le choix de la page, puis son contenu. Seuls les éditeurs voient la rédaction. */
export function AtelierTextes({ role = 'lecteur' }: { role?: string }) {
  const { pages, liste, code, choisir } = useChoixPage();

  return (
    <>
      <Entete
        eyebrow="Atelier de texte"
        titre="Ce qui a fait réagir, et comment l’écrire"
        sous="Repères calculés sur les publications mesurées de la page : accroches, légendes, phrases qui font commenter, vidéos. Une comparaison reste « À compléter » tant qu’il n’y a pas assez de publications de chaque côté."
      />
      {pages.erreur && <Erreur texte={pages.erreur} />}
      {pages.donnees && liste.length === 0 && (
        <Vide titre="Aucune page configurée">Ajoutez une page dans Réglages pour voir son atelier.</Vide>
      )}
      {liste.length > 0 && <ChoixPage liste={liste} code={code} onChoisir={choisir} />}
      {code && <AtelierDeLaPage key={code} code={code} peutRediger={role !== 'lecteur'} />}
    </>
  );
}

/** Une page à la fois : en changeant de page, l’écran repart de zéro, sans rien garder de l’ancienne page. */
function AtelierDeLaPage({ code, peutRediger }: { code: string; peutRediger: boolean }) {
  const atelier = useDonnees<AtelierReponse>(`/pages/${code}/atelier`);
  const reponse = atelier.donnees;
  const d = reponse?.donnees ?? null;

  return (
    <>
      {atelier.erreur && <Erreur texte={atelier.erreur} />}
      {!d && !atelier.erreur && <Chargement n={4} />}
      {reponse && d && d.base.mesurees === 0 && (
        <Vide titre="Pas encore de publication mesurée">
          L’atelier se remplit dès que des publications de {reponse.page} ont été mesurées 36 heures après leur publication.
        </Vide>
      )}
      {reponse && d && d.base.mesurees > 0 && <Contenu page={reponse.page} d={d} />}
      {peutRediger ? (
        <Section
          titre="Rédaction assistée"
          sous="Propositions à relire avant publication. Les exemples sont les accroches qui ont le mieux marché sur cette page. Le modèle est invité à n’inventer ni chiffre, ni nom, ni date : relisez chaque proposition avant de publier."
        >
          <RedactionIA code={code} />
        </Section>
      ) : (
        <Section titre="Rédaction assistée" sous="Réservée aux éditeurs et à l’administrateur.">
          <p className="discret">Demandez à un éditeur de rédiger une proposition pour cette page.</p>
        </Section>
      )}
    </>
  );
}
