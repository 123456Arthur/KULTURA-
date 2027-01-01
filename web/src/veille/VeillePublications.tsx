// Veille concurrentielle : publications saisies à la main depuis Facebook, taux calculé et analyse « pourquoi ça a percé ».
import { useState, type FormEvent } from 'react';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import { A_COMPLETER, api, dateLocale, nombre, tauxEng } from '../api';
import { Erreur, useDonnees } from '../ui';
import { ResultatAnalyse, type Analyse } from '../AnalysePublication';

export type PublicationConcurrente = {
  id: string;
  url: string | null;
  publie_le: string | null;
  format: string | null;
  accroche: string | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  abonnes_au_moment: number | null;
  notes: string | null;
  followers: number | null;
  taux: number | null;
};

export const FORMATS_VEILLE = ['photo', 'vidéo', 'carrousel', 'lien', 'texte'];

/** Chiffre saisi à la main : absent = « À compléter », jamais un zéro inventé. */
const chiffre = (v: number | null | undefined) => (v === null || v === undefined ? A_COMPLETER : nombre(v));

type ReponseAnalyseConcurrent = {
  publication: { id: string; concurrent: string; url: string | null; publie_le: string; taux: number | null };
  analyse: Analyse;
  reference: { nombre: number };
};

/** « Pourquoi ça a percé » pour une publication concurrente. Même méthode que pour les publications de la page. */
export function AnalyseConcurrent({ publicationId }: { publicationId: string }) {
  const { donnees, erreur, recharger } = useDonnees<ReponseAnalyseConcurrent>(
    `/competitor-publications/${encodeURIComponent(publicationId)}/analyse`,
  );
  if (!donnees && erreur) {
    return (
      <div className="analyse-concurrent">
        <p className="discret">L’analyse n’a pas pu être chargée ({erreur}).</p>
        <button type="button" className="secondaire" onClick={recharger}>Réessayer</button>
      </div>
    );
  }
  if (!donnees || donnees.publication.id !== publicationId) {
    return <div className="analyse-concurrent"><p className="discret">Analyse en cours…</p></div>;
  }
  const { analyse, publication, reference } = donnees;
  const base = publication.taux === null
    ? `Taux d’engagement : ${A_COMPLETER}. Il manque des réactions, commentaires, partages ou le nombre d’abonnés.`
    : `Comparée à ${reference.nombre} autres publications suivies de ${publication.concurrent}. Taux d’engagement : ${tauxEng(publication.taux)}.`;
  return (
    <div className="analyse-concurrent">
      <ResultatAnalyse analyse={analyse} base={base} />
    </div>
  );
}

/** Liste des publications suivies d’un concurrent, avec l’analyse de chacune et le retrait. */
export function ListePublications({ publications, recharger, peutEcrire }: {
  publications: PublicationConcurrente[];
  recharger: () => void;
  peutEcrire: boolean;
}) {
  const [analyseOuverte, setAnalyseOuverte] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  async function retirer(id: string) {
    if (!window.confirm('Retirer cette publication du suivi ?')) return;
    setErreur(null);
    try {
      await api(`/competitor-publications/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (analyseOuverte === id) setAnalyseOuverte(null);
      recharger();
    } catch (err) {
      setErreur((err as Error).message);
    }
  }

  if (publications.length === 0) {
    return (
      <p className="discret">
        Aucune publication suivie. Ajoute celles qui ont le plus d’engagement : l’analyse expliquera pourquoi elles ont marché.
      </p>
    );
  }

  return (
    <div className="pubs-concurrentes">
      {erreur && <Erreur texte={erreur} />}
      {publications.map((p) => (
        <div key={p.id} className="pub-concurrente">
          <div className="pub-concurrente-meta">
            <span className="tag">{p.format ?? A_COMPLETER}</span>
            <span className="discret">{p.publie_le ? dateLocale(p.publie_le) : A_COMPLETER}</span>
          </div>
          <p className="pub-concurrente-accroche">{p.accroche?.trim() ? p.accroche : A_COMPLETER}</p>
          <div className="pub-concurrente-chiffres">
            <span>Engagement <strong>{p.taux === null ? A_COMPLETER : tauxEng(p.taux)}</strong></span>
            <span>Réactions {chiffre(p.likes)}</span>
            <span>Commentaires {chiffre(p.comments)}</span>
            <span>Partages {chiffre(p.shares)}</span>
          </div>
          <div className="ligne-action">
            <button
              type="button"
              className="secondaire"
              aria-expanded={analyseOuverte === p.id}
              onClick={() => setAnalyseOuverte(analyseOuverte === p.id ? null : p.id)}
            >
              {analyseOuverte === p.id ? 'Masquer l’analyse' : 'Pourquoi ça a percé'}
            </button>
            {p.url && (
              <a className="lien-discret" href={p.url} target="_blank" rel="noreferrer">
                <ExternalLink size={14} aria-hidden="true" /> Voir la publication
              </a>
            )}
            {peutEcrire && (
              <button type="button" className="secondaire" onClick={() => retirer(p.id)}>
                <Trash2 size={15} aria-hidden="true" /> Retirer
              </button>
            )}
          </div>
          {analyseOuverte === p.id && <AnalyseConcurrent publicationId={p.id} />}
        </div>
      ))}
    </div>
  );
}

/** Ajout d’une publication concurrente. L’heure est celle de Madagascar (UTC+3, sans heure d’été). */
export function FormulairePublication({ concurrentId, surAjout, annuler }: {
  concurrentId: string;
  surAjout: () => void;
  annuler: () => void;
}) {
  const [publieLe, setPublieLe] = useState('');
  const [format, setFormat] = useState('');
  const [accroche, setAccroche] = useState('');
  const [likes, setLikes] = useState('');
  const [comments, setComments] = useState('');
  const [shares, setShares] = useState('');
  const [abonnes, setAbonnes] = useState('');
  const [url, setUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const entier = (v: string) => (v.trim() === '' ? null : Number(v));

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    if (!publieLe) {
      setErreur('Indique la date et l’heure de publication.');
      return;
    }
    setEnCours(true);
    try {
      await api(`/competitors/${encodeURIComponent(concurrentId)}/publications`, {
        method: 'POST',
        body: JSON.stringify({
          url: url || undefined,
          publie_le: new Date(`${publieLe}:00+03:00`).toISOString(),
          format: format || undefined,
          accroche,
          likes: entier(likes),
          comments: entier(comments),
          shares: entier(shares),
          abonnes_au_moment: entier(abonnes),
          notes: notes || undefined,
        }),
      });
      surAjout();
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setEnCours(false);
    }
  }

  return (
    <form className="formulaire pub-formulaire" onSubmit={enregistrer}>
      <div className="deux">
        <label className="champ">
          Date et heure de publication
          <input type="datetime-local" required value={publieLe} onChange={(e) => setPublieLe(e.target.value)} />
        </label>
        <label className="champ">
          Format
          <select value={format} onChange={(e) => setFormat(e.target.value)}>
            <option value="">{A_COMPLETER}</option>
            {FORMATS_VEILLE.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
      </div>
      <label className="champ">
        Accroche ou légende
        <textarea value={accroche} onChange={(e) => setAccroche(e.target.value)} maxLength={2000} />
      </label>
      <div className="trois">
        <label className="champ">
          Réactions
          <input type="number" min={0} inputMode="numeric" value={likes} onChange={(e) => setLikes(e.target.value)} />
        </label>
        <label className="champ">
          Commentaires
          <input type="number" min={0} inputMode="numeric" value={comments} onChange={(e) => setComments(e.target.value)} />
        </label>
        <label className="champ">
          Partages
          <input type="number" min={0} inputMode="numeric" value={shares} placeholder="0 s’il n’y en a pas" onChange={(e) => setShares(e.target.value)} />
        </label>
      </div>
      <div className="deux">
        <label className="champ">
          Abonnés au moment de la publication
          <input type="number" min={0} inputMode="numeric" value={abonnes} onChange={(e) => setAbonnes(e.target.value)} placeholder={A_COMPLETER} />
        </label>
        <label className="champ">
          Lien de la publication
          <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
        </label>
      </div>
      <label className="champ">
        Notes
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
      </label>
      {erreur && <p className="erreur">{erreur}</p>}
      <div className="ligne-action">
        <button type="submit" disabled={enCours} aria-busy={enCours}>
          <Plus size={16} aria-hidden="true" /> {enCours ? 'Enregistrement…' : 'Ajouter au suivi'}
        </button>
        <button type="button" className="secondaire" onClick={annuler}>Annuler</button>
      </div>
    </form>
  );
}
