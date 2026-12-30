// « Pourquoi ça a percé » : verdict, constats, image analysée et lecture par l’IA.
// Le calcul est fait par le serveur (src/lib/pourquoi-percee.ts). L’IA ne fait que lire l’image, sans chiffre inventé.
import { useState, type ReactNode } from 'react';
import { AlertTriangle, Camera, CheckCircle2, CircleDashed, RefreshCw, Sparkles } from 'lucide-react';
import { A_COMPLETER, api, tauxEng, type SessionUtilisateur } from './api';
import { dateHeure } from './lib/mesure';
import { libelleAge } from './lib/age';
import { useDonnees } from './ui';
import './analyse-publication.css';

type StatutFacteur = 'atout' | 'point_faible' | 'neutre' | 'a_completer';
export type Verdict = 'percee' | 'au_niveau' | 'sous_la_moyenne' | 'a_completer';

export type Facteur = { cle: string; nom: string; statut: StatutFacteur; constat: string; conseil: string | null };

export type Analyse = {
  verdict: Verdict;
  resume: string;
  facteurs: Facteur[];
  reference: { tauxMedian: number | null; nombre: number };
};

export type ImageAnalysee = { largeur: number; hauteur: number; origine: 'meta' | 'capture' } | null;

export type ReponseAnalyse = {
  publication: {
    id: string;
    base: 'portee' | 'abonnes' | null;
    mesure_le: string | null;
    taux: number | null;
  };
  analyse: Analyse;
  comparaison?: { age_heures: number | null; tolerance_heures: number | null };
  image?: ImageAnalysee;
};

type ReponseIA = { statut: 'ok'; texte: string; modele: string } | { statut: 'a_completer'; raison: string };

const LIBELLE_VERDICT: Record<Verdict, string> = {
  percee: 'Publication percée',
  au_niveau: 'Dans la moyenne',
  sous_la_moyenne: 'Sous la moyenne',
  a_completer: 'Pas encore comparable',
};

const GROUPES: { statut: StatutFacteur; titre: string; icone: typeof CheckCircle2 }[] = [
  { statut: 'atout', titre: 'Atouts', icone: CheckCircle2 },
  { statut: 'point_faible', titre: 'À travailler', icone: AlertTriangle },
  { statut: 'a_completer', titre: 'À compléter', icone: CircleDashed },
];

function EnteteAnalyse({ verdict }: { verdict?: Verdict }) {
  return (
    <div className="analyse-entete">
      <span className="eyebrow">Pourquoi ça a percé</span>
      {verdict && <span className={`analyse-verdict ${verdict}`}>{LIBELLE_VERDICT[verdict]}</span>}
    </div>
  );
}

/** Verdict, résumé et constats. Partagé entre les publications de la page et la veille concurrentielle. */
export function ResultatAnalyse({ analyse, base }: { analyse: Analyse; base?: ReactNode }) {
  return (
    <>
      <EnteteAnalyse verdict={analyse.verdict} />
      <p className="analyse-resume">{analyse.resume}</p>
      {base && <p className="discret analyse-base">{base}</p>}
      {GROUPES.map(({ statut, titre, icone: Icone }) => {
        const liste = analyse.facteurs.filter((f) => f.statut === statut);
        if (liste.length === 0) return null;
        return (
          <div className={`analyse-groupe ${statut}`} key={statut}>
            <h4><Icone aria-hidden="true" /> {titre} <span className="analyse-nombre">{liste.length}</span></h4>
            <ul>
              {liste.map((f) => (
                <li key={f.cle}>
                  <strong>{f.nom}</strong>
                  <span>{f.constat}</span>
                  {f.conseil && <em>Conseil : {f.conseil}</em>}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </>
  );
}

/** Phrase de comparaison : jamais de médiane affichée sans la base et le nombre de publications qui la fondent. */
function texteComparaison(r: ReponseAnalyse): string {
  const { analyse, publication } = r;
  if (publication.taux === null) {
    return `Taux d’engagement : ${A_COMPLETER}. La mesure n’est pas encore disponible.`;
  }
  if (analyse.verdict === 'a_completer') {
    return `Comparaison de la page : ${A_COMPLETER}. Il faut davantage de publications mesurées sur la même base.`;
  }
  const base = publication.base === 'portee' ? 'la portée' : 'les abonnés';
  const age = r.comparaison?.age_heures;
  // Comparaison au même âge : la publication et ses pairs sont lus à la même distance de leur publication.
  const quand = age === null || age === undefined ? '' : ` au même âge (environ ${libelleAge(age)})`;
  return `Comparée à ${analyse.reference.nombre} autres publications de la page${quand}, mesurées sur ${base}. Médiane de la page : ${tauxEng(analyse.reference.tauxMedian)}.`;
}

/** Ce que le serveur a réellement lu : dimensions et origine de l’image, ou « À compléter ». */
function InfoImage({ image }: { image: ImageAnalysee | undefined }) {
  if (!image) {
    return (
      <p className="discret analyse-base analyse-image">
        <Camera size={15} aria-hidden="true" />
        Image : {A_COMPLETER}. Ajoute une capture pour que le cadrage, la lumière et la netteté soient vérifiés.
      </p>
    );
  }
  const origine = image.origine === 'capture' ? 'capture ajoutée à la main' : 'image fournie par Meta';
  return (
    <p className="discret analyse-base analyse-image">
      <Camera size={15} aria-hidden="true" />
      Image analysée : {image.largeur} × {image.hauteur} px, {origine}.
    </p>
  );
}

/** Lecture de l’image par l’IA. Réservé aux éditeurs et administrateurs : le serveur refuse les autres. */
function AnalyseIA({ id }: { id: string }) {
  const session = useDonnees<SessionUtilisateur>('/me');
  const [enCours, setEnCours] = useState(false);
  const [reponse, setReponse] = useState<ReponseIA | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const role = session.donnees?.role;
  if (role !== 'editeur' && role !== 'administrateur') return null;

  async function lancer() {
    setEnCours(true);
    setErreur(null);
    try {
      setReponse(await api<ReponseIA>(`/posts/${encodeURIComponent(id)}/analyse-ia`, { method: 'POST' }));
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="analyse-ia" aria-live="polite">
      <div className="analyse-ia-entete">
        <span className="analyse-ia-titre"><Sparkles size={16} aria-hidden="true" /> Lecture de l’image par l’IA</span>
        <button type="button" className="secondaire" onClick={lancer} disabled={enCours} aria-busy={enCours}>
          {enCours ? 'Analyse en cours…' : reponse ? 'Relancer l’analyse' : 'Analyser l’image'}
        </button>
      </div>
      {erreur && <p className="erreur">{erreur}</p>}
      {reponse?.statut === 'ok' && (
        <>
          <p className="analyse-ia-texte">{reponse.texte}</p>
          <span className="discret">Modèle : {reponse.modele}</span>
        </>
      )}
      {reponse?.statut === 'a_completer' && <p className="discret">{reponse.raison}</p>}
      {!reponse && !enCours && !erreur && (
        <p className="discret">L’IA relit le cadrage, la lumière et l’accroche visuelle. Elle n’invente aucun chiffre.</p>
      )}
    </div>
  );
}

export function AnalysePublication({ id }: { id: string }) {
  const { donnees, erreur, recharger } = useDonnees<ReponseAnalyse>(`/posts/${encodeURIComponent(id)}/analyse`);
  // L’analyse d’une autre publication ne doit jamais rester affichée pendant le chargement.
  const pret = donnees && donnees.publication.id === id ? donnees : null;

  if (!pret && erreur) {
    return (
      <section className="analyse" aria-live="polite">
        <EnteteAnalyse />
        <p className="discret">L’analyse n’a pas pu être chargée ({erreur}).</p>
        <button type="button" className="secondaire" onClick={recharger}><RefreshCw /> Réessayer</button>
      </section>
    );
  }
  if (!pret) {
    return (
      <section className="analyse" aria-live="polite">
        <EnteteAnalyse />
        <p className="discret">Analyse en cours…</p>
      </section>
    );
  }

  const { publication } = pret;
  const mesure = publication.mesure_le
    ? `Dernière mesure : ${dateHeure(new Date(publication.mesure_le))}.`
    : `Dernière mesure : ${A_COMPLETER}.`;
  return (
    <section className="analyse" aria-label="Pourquoi cette publication a performé">
      <ResultatAnalyse analyse={pret.analyse} base={<>{texteComparaison(pret)} {mesure}</>} />
      <InfoImage image={pret.image} />
      <AnalyseIA id={id} />
      <p className="discret analyse-note">
        Chaque constat compare le taux d’engagement à celui de la page, jamais les chiffres bruts. Les appels à l’action sont reconnus en français.
      </p>
    </section>
  );
}
