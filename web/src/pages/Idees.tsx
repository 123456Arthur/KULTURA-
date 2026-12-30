import { useState, type FormEvent } from 'react';
import { ExternalLink, Lightbulb, Plus, Sparkles } from 'lucide-react';
import { A_COMPLETER, api, dateLocale } from '../api';
import { Entete, Erreur, useDonnees } from '../ui';
import type { PageCarte } from '../CartePage';

type Idee = {
  id: string;
  titre: string;
  description: string | null;
  format: string | null;
  objectif: string | null;
  statut: string;
  page_code: string | null;
  /** « agent » : créée à partir d’une publication qui a percé. « manuelle » : saisie à la main. */
  origine: 'manuelle' | 'agent';
  source_lien: string | null;
  source_publiee_le: string | null;
};

type BilanAgent = { creees: number };

const STATUTS: [string, string][] = [
  ['idee', 'Idées'],
  ['en_preparation', 'En préparation'],
  ['publiee', 'Publiées'],
  ['abandonnee', 'Abandonnées'],
];
const FORMATS = ['photo', 'vidéo', 'carrousel', 'lien', 'texte'];

export default function Idees({ role }: { role: string }) {
  const idees = useDonnees<Idee[]>('/ideas');
  const pages = useDonnees<PageCarte[]>('/pages');
  const peutEcrire = role !== 'lecteur';

  const [ouvert, setOuvert] = useState(false);
  const [titre, setTitre] = useState('');
  const [description, setDescription] = useState('');
  const [page, setPage] = useState('');
  const [format, setFormat] = useState('');
  const [objectif, setObjectif] = useState('');
  const [statut, setStatut] = useState('idee');
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [agentEnCours, setAgentEnCours] = useState(false);
  const [bilan, setBilan] = useState<string | null>(null);
  const [erreurAgent, setErreurAgent] = useState<string | null>(null);

  const nomDePage = (code: string | null) =>
    (pages.donnees ?? []).find((p) => p.code === code)?.nom ?? A_COMPLETER;

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    setEnCours(true);
    setErreur(null);
    try {
      await api('/ideas', {
        method: 'POST',
        body: JSON.stringify({
          titre,
          description: description || undefined,
          page: page || undefined,
          format: format || undefined,
          objectif: objectif || undefined,
          statut,
        }),
      });
      setTitre(''); setDescription(''); setPage(''); setFormat(''); setObjectif(''); setStatut('idee');
      setOuvert(false);
      idees.recharger();
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setEnCours(false);
    }
  }

  async function lancerAgent() {
    setAgentEnCours(true);
    setErreurAgent(null);
    setBilan(null);
    try {
      const r = await api<BilanAgent>('/ideas/agent', { method: 'POST' });
      setBilan(
        r.creees > 0
          ? `${r.creees} nouvelle${r.creees > 1 ? 's' : ''} idée${r.creees > 1 ? 's' : ''} créée${r.creees > 1 ? 's' : ''} à partir des publications qui ont percé.`
          : 'Aucune nouvelle idée : aucune publication récente n’a dépassé le seuil, ou les idées de l’agent sont déjà là.',
      );
      idees.recharger();
    } catch (err) {
      setErreurAgent((err as Error).message);
    } finally {
      setAgentEnCours(false);
    }
  }

  return (
    <>
      <Entete
        eyebrow="Création"
        titre="Boîte à idées"
        sous="Les idées de publications, par statut, avec la page visée. L’agent propose celles qui viennent des publications qui ont percé."
      >
        {peutEcrire && (
          <div className="ligne-action">
            <button type="button" className="secondaire" onClick={lancerAgent} disabled={agentEnCours} aria-busy={agentEnCours}>
              <Sparkles /> {agentEnCours ? 'Analyse en cours…' : 'Générer des idées'}
            </button>
            <button type="button" onClick={() => setOuvert((v) => !v)}>
              <Plus /> Nouvelle idée
            </button>
          </div>
        )}
      </Entete>

      {bilan && <p className="bilan-agent" role="status">{bilan}</p>}
      {erreurAgent && <Erreur texte={erreurAgent} />}

      {ouvert && peutEcrire && (
        <form className="carte formulaire" onSubmit={enregistrer} style={{ marginBottom: 26 }}>
          <label className="champ">
            Titre
            <input required minLength={2} maxLength={200} value={titre} onChange={(e) => setTitre(e.target.value)} placeholder="Ex. Témoignage d’un ancien étudiant" />
          </label>
          <div className="deux">
            <label className="champ">
              Page concernée
              <select value={page} onChange={(e) => setPage(e.target.value)}>
                <option value="">{A_COMPLETER}</option>
                {(pages.donnees ?? []).map((p) => <option key={p.code} value={p.code}>{p.nom}</option>)}
              </select>
            </label>
            <label className="champ">
              Format
              <select value={format} onChange={(e) => setFormat(e.target.value)}>
                <option value="">{A_COMPLETER}</option>
                {FORMATS.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </label>
          </div>
          <div className="deux">
            <label className="champ">
              Objectif
              <input value={objectif} onChange={(e) => setObjectif(e.target.value)} placeholder="Ex. faire réagir, susciter des inscriptions" />
            </label>
            <label className="champ">
              Statut
              <select value={statut} onChange={(e) => setStatut(e.target.value)}>
                {STATUTS.map(([cle, libelle]) => <option key={cle} value={cle}>{libelle}</option>)}
              </select>
            </label>
          </div>
          <label className="champ">
            Description
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          {erreur && <p className="erreur">{erreur}</p>}
          <div className="ligne-action">
            <button type="submit" disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer l’idée'}</button>
            <button type="button" className="secondaire" onClick={() => setOuvert(false)}>Annuler</button>
          </div>
        </form>
      )}

      {idees.erreur && <Erreur texte={idees.erreur} />}
      <div className="colonnes">
        {STATUTS.map(([cle, libelle]) => {
          const items = (idees.donnees ?? []).filter((i) => i.statut === cle);
          return (
            <section key={cle} className="colonne">
              <h2>
                <span>{libelle}</span>
                <span className="compte">{items.length}</span>
              </h2>
              {items.length === 0 && <p className="discret" style={{ padding: '8px 4px' }}>Rien ici pour l’instant.</p>}
              {items.map((i) => (
                <article key={i.id} className="idee">
                  <span className={`origine ${i.origine}`}>{i.origine === 'agent' ? 'Proposée par l’agent' : 'Ajoutée à la main'}</span>
                  <h3>{i.titre}</h3>
                  {i.description && <p className="idee-description">{i.description}</p>}
                  {i.objectif && <p className="discret">Objectif : {i.objectif}</p>}
                  {i.source_lien && (
                    <a className="lien-discret idee-source" href={i.source_lien} target="_blank" rel="noreferrer">
                      <ExternalLink size={14} aria-hidden="true" /> Publication source{i.source_publiee_le ? ` du ${dateLocale(i.source_publiee_le)}` : ''}
                    </a>
                  )}
                  <div className="chiffres-duo" style={{ gap: 8 }}>
                    <span className="tag"><Lightbulb size={12} style={{ marginRight: 5 }} />{nomDePage(i.page_code)}</span>
                    <span className="tag">{i.format ?? A_COMPLETER}</span>
                  </div>
                </article>
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}
