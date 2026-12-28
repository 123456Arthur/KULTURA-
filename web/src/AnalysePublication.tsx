// « Pourquoi ça a percé » : verdict, constats et conseils. Le calcul est fait par le serveur (src/lib/pourquoi-percee.ts).
import { AlertTriangle, CheckCircle2, CircleDashed, RefreshCw } from 'lucide-react';
import { A_COMPLETER, tauxEng } from './api';
import { dateHeure } from './lib/mesure';
import { libelleAge } from './lib/age';
import { useDonnees } from './ui';
import './analyse-publication.css';

type StatutFacteur = 'atout' | 'point_faible' | 'neutre' | 'a_completer';
type Verdict = 'percee' | 'au_niveau' | 'sous_la_moyenne' | 'a_completer';

type Facteur = { cle: string; nom: string; statut: StatutFacteur; constat: string; conseil: string | null };

export type ReponseAnalyse = {
  publication: {
    id: string;
    base: 'portee' | 'abonnes' | null;
    mesure_le: string | null;
    taux: number | null;
  };
  analyse: {
    verdict: Verdict;
    resume: string;
    facteurs: Facteur[];
    reference: { tauxMedian: number | null; nombre: number };
  };
  comparaison?: { age_heures: number | null; tolerance_heures: number | null };
};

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

function Entete({ verdict }: { verdict?: Verdict }) {
  return (
    <div className="analyse-entete">
      <span className="eyebrow">Pourquoi ça a percé</span>
      {verdict && <span className={`analyse-verdict ${verdict}`}>{LIBELLE_VERDICT[verdict]}</span>}
    </div>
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

export function AnalysePublication({ id }: { id: string }) {
  const { donnees, erreur, recharger } = useDonnees<ReponseAnalyse>(`/posts/${encodeURIComponent(id)}/analyse`);
  // L'analyse d'une autre publication ne doit jamais rester affichée pendant le chargement.
  const pret = donnees && donnees.publication.id === id ? donnees : null;

  if (!pret && erreur) {
    return (
      <section className="analyse" aria-live="polite">
        <Entete />
        <p className="discret">L’analyse n’a pas pu être chargée ({erreur}).</p>
        <button type="button" className="secondaire" onClick={recharger}><RefreshCw /> Réessayer</button>
      </section>
    );
  }
  if (!pret) {
    return (
      <section className="analyse" aria-live="polite">
        <Entete />
        <p className="discret">Analyse en cours…</p>
      </section>
    );
  }

  const { analyse, publication } = pret;
  return (
    <section className="analyse" aria-label="Pourquoi cette publication a performé">
      <Entete verdict={analyse.verdict} />
      <p className="analyse-resume">{analyse.resume}</p>
      <p className="discret analyse-base">
        {texteComparaison(pret)}{' '}
        {publication.mesure_le
          ? `Dernière mesure : ${dateHeure(new Date(publication.mesure_le))}.`
          : `Dernière mesure : ${A_COMPLETER}.`}
      </p>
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
      <p className="discret analyse-note">
        Chaque constat compare le taux d’engagement à celui de la page, jamais les chiffres bruts. Les appels à l’action sont reconnus en français.
      </p>
    </section>
  );
}
