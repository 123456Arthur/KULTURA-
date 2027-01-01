import { useState, type FormEvent } from 'react';
import { ExternalLink, Pencil, Plus, Trash2, Trophy } from 'lucide-react';
import { A_COMPLETER, api, dateLocale, nombre, tauxEng } from '../api';
import { Entete, Erreur, Vide, useDonnees } from '../ui';
import { PanneauAnalyseConcurrent, type ReponseAnalyseConcurrent } from '../veille/PanneauAnalyseConcurrent';
import type { PageCarte } from '../CartePage';
import {
  AnalyseConcurrent,
  FormulairePublication,
  ListePublications,
  type PublicationConcurrente,
} from '../veille/VeillePublications';

type Concurrent = {
  id: string;
  nom: string;
  url: string | null;
  domaine: string;
  followers: number | null;
  notes: string | null;
  derniere_maj: string | null;
  publications: number;
};

type Groupes = Record<string, Concurrent[]>;
type Saisie = { nom: string; domaine: string; url: string; followers: string; notes: string };

const VIDE: Saisie = { nom: '', domaine: '', url: '', followers: '', notes: '' };

export default function Concurrents({ role }: { role: string }) {
  const concurrents = useDonnees<Groupes>('/competitors');
  const pages = useDonnees<PageCarte[]>('/pages');
  const peutEcrire = role !== 'lecteur';

  const [edition, setEdition] = useState<{ id: string | null; valeurs: Saisie } | null>(null);
  const [enregistrement, setEnregistrement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const groupes = concurrents.donnees;
  // Les domaines viennent des pages : un concurrent ne peut être rangé que dans un domaine existant.
  const domaines = Array.from(new Set([
    ...(pages.donnees ?? []).map((p) => p.domaine ?? ''),
    ...Object.keys(groupes ?? {}),
  ])).filter(Boolean);
  const totalConcurrents = Object.values(groupes ?? {}).reduce((somme, liste) => somme + liste.length, 0);

  function ouvrirAjout() {
    setErreur(null);
    setEdition({ id: null, valeurs: { ...VIDE, domaine: domaines[0] ?? '' } });
  }

  function ouvrirEdition(c: Concurrent) {
    setErreur(null);
    setEdition({
      id: c.id,
      valeurs: {
        nom: c.nom,
        domaine: c.domaine,
        url: c.url ?? '',
        followers: c.followers === null ? '' : String(c.followers),
        notes: c.notes ?? '',
      },
    });
  }

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    if (!edition) return;
    const v = edition.valeurs;
    setEnregistrement(true);
    setErreur(null);
    try {
      const corps = JSON.stringify({
        nom: v.nom,
        domaine: v.domaine,
        url: v.url || undefined,
        followers: v.followers.trim() === '' ? undefined : Number(v.followers),
        notes: v.notes || undefined,
      });
      if (edition.id === null) {
        await api('/competitors', { method: 'POST', body: corps });
      } else {
        await api(`/competitors/${encodeURIComponent(edition.id)}`, { method: 'PUT', body: corps });
      }
      setEdition(null);
      concurrents.recharger();
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setEnregistrement(false);
    }
  }

  async function supprimer(c: Concurrent) {
    if (!window.confirm(`Supprimer « ${c.nom} » et toutes ses publications suivies ?`)) return;
    setErreur(null);
    try {
      await api(`/competitors/${encodeURIComponent(c.id)}`, { method: 'DELETE' });
      concurrents.recharger();
    } catch (err) {
      setErreur((err as Error).message);
    }
  }

  return (
    <>
      <Entete
        eyebrow="Veille concurrentielle"
        titre="Concurrents par domaine"
        sous="Les comptes suivis dans le domaine de chaque page. Les publications sont saisies depuis Facebook : l’analyse explique pourquoi elles ont percé."
      >
        {peutEcrire && domaines.length > 0 && (
          <button type="button" onClick={ouvrirAjout}><Plus /> Ajouter un concurrent</button>
        )}
      </Entete>

      {erreur && <Erreur texte={erreur} />}

      {edition && peutEcrire && (
        <form className="carte formulaire" onSubmit={enregistrer} style={{ marginBottom: 26 }}>
          <h2 style={{ margin: 0 }}>{edition.id === null ? 'Nouveau concurrent' : 'Modifier le concurrent'}</h2>
          <div className="deux">
            <label className="champ">
              Nom
              <input required minLength={2} maxLength={120} value={edition.valeurs.nom}
                onChange={(e) => setEdition({ ...edition, valeurs: { ...edition.valeurs, nom: e.target.value } })} />
            </label>
            <label className="champ">
              Domaine
              <select required value={edition.valeurs.domaine}
                onChange={(e) => setEdition({ ...edition, valeurs: { ...edition.valeurs, domaine: e.target.value } })}>
                {domaines.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
          </div>
          <div className="deux">
            <label className="champ">
              Lien de la page Facebook ou du site
              <input type="url" value={edition.valeurs.url} placeholder="https://…"
                onChange={(e) => setEdition({ ...edition, valeurs: { ...edition.valeurs, url: e.target.value } })} />
            </label>
            <label className="champ">
              Abonnés
              <input type="number" min={0} inputMode="numeric" value={edition.valeurs.followers} placeholder={A_COMPLETER}
                onChange={(e) => setEdition({ ...edition, valeurs: { ...edition.valeurs, followers: e.target.value } })} />
            </label>
          </div>
          <label className="champ">
            Notes
            <textarea maxLength={2000} value={edition.valeurs.notes}
              onChange={(e) => setEdition({ ...edition, valeurs: { ...edition.valeurs, notes: e.target.value } })} />
          </label>
          <div className="ligne-action">
            <button type="submit" disabled={enregistrement} aria-busy={enregistrement}>
              {enregistrement ? 'Enregistrement…' : 'Enregistrer'}
            </button>
            <button type="button" className="secondaire" onClick={() => setEdition(null)}>Annuler</button>
          </div>
        </form>
      )}

      {concurrents.erreur && <Erreur texte={concurrents.erreur} />}
      {groupes && totalConcurrents === 0 && (
        <Vide titre="Aucun concurrent suivi pour le moment">
          Les concurrents apparaîtront ici, rangés par domaine, dès qu’ils sont ajoutés.
        </Vide>
      )}

      {Object.entries(groupes ?? {}).map(([domaine, items]) => (
        <section className="section" key={domaine}>
          <div className="domaine-titre">
            <span className="point" />
            <h2 style={{ margin: 0 }}>{domaine}</h2>
            <span className="discret">{items.length} concurrent{items.length > 1 ? 's' : ''}</span>
          </div>
          <div className="grille">
            {items.map((c) => (
              <CarteConcurrent
                key={c.id}
                c={c}
                peutEcrire={peutEcrire}
                onModifier={() => ouvrirEdition(c)}
                onSupprimer={() => supprimer(c)}
              />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function CarteConcurrent({ c, peutEcrire, onModifier, onSupprimer }: {
  c: Concurrent;
  peutEcrire: boolean;
  onModifier: () => void;
  onSupprimer: () => void;
}) {
  const publications = useDonnees<PublicationConcurrente[]>(`/competitors/${encodeURIComponent(c.id)}/publications`);
  const [panneauOuvert, setPanneauOuvert] = useState(false);
  const [ajoutOuvert, setAjoutOuvert] = useState(false);
  const [analyseMeilleureOuverte, setAnalyseMeilleureOuverte] = useState(false);
  const [analyseOuverte, setAnalyseOuverte] = useState(false);
  const analyse = useDonnees<ReponseAnalyseConcurrent>(
    analyseOuverte ? `/competitors/${encodeURIComponent(c.id)}/analyse` : null,
  );

  // Après un ajout, une modification ou une suppression : la liste et l’analyse se rechargent ensemble.
  const rechargerTout = () => {
    publications.recharger();
    analyse.recharger();
  };

  const liste = publications.donnees;
  // La meilleure publication suivie : la plus forte en taux d’engagement, quand le taux est calculable.
  const meilleure = liste
    ?.filter((p) => p.taux !== null)
    .sort((a, b) => (b.taux ?? 0) - (a.taux ?? 0))[0];

  return (
    <article className="carte carte-concurrent">
      <div className="carte-concurrent-entete">
        <h3>{c.nom}</h3>
        {peutEcrire && (
          <div className="actions-discretes">
            <button type="button" className="secondaire" onClick={onModifier} aria-label={`Modifier ${c.nom}`}>
              <Pencil size={15} aria-hidden="true" />
            </button>
            <button type="button" className="secondaire" onClick={onSupprimer} aria-label={`Supprimer ${c.nom}`}>
              <Trash2 size={15} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      <p className="discret">Abonnés : {c.followers === null ? A_COMPLETER : nombre(c.followers)}</p>
      <p className="discret">
        Publications suivies : {liste ? liste.length : A_COMPLETER}
        {c.derniere_maj && <> · mis à jour le {dateLocale(c.derniere_maj)}</>}
      </p>
      {c.notes && <p className="concurrent-notes">{c.notes}</p>}

      <div className="concurrent-meilleure">
        <span className="eyebrow"><Trophy size={14} aria-hidden="true" /> Meilleure publication suivie</span>
        {publications.erreur && <p className="discret">{publications.erreur}</p>}
        {!publications.erreur && !liste && <p className="discret">Chargement…</p>}
        {liste && !meilleure && (
          <p className="discret">{A_COMPLETER}. Ajoute ses publications avec leurs réactions, commentaires et abonnés.</p>
        )}
        {meilleure && (
          <>
            <p>
              <strong>{tauxEng(meilleure.taux)}</strong> d’engagement · {meilleure.format ?? A_COMPLETER} ·{' '}
              {meilleure.publie_le ? dateLocale(meilleure.publie_le) : A_COMPLETER}
            </p>
            <p className="discret">{meilleure.accroche?.trim() ? meilleure.accroche : A_COMPLETER}</p>
            <button type="button" className="secondaire" aria-expanded={analyseMeilleureOuverte}
              onClick={() => setAnalyseMeilleureOuverte((v) => !v)}>
              {analyseMeilleureOuverte ? 'Masquer l’analyse' : 'Pourquoi elle a percé'}
            </button>
            {analyseMeilleureOuverte && <AnalyseConcurrent publicationId={meilleure.id} />}
          </>
        )}
      </div>

      <div className="ligne-action">
        <button type="button" className="secondaire" aria-expanded={analyseOuverte} onClick={() => setAnalyseOuverte((v) => !v)}>
          {analyseOuverte ? 'Masquer l’analyse et les pistes' : 'Analyse et pistes'}
        </button>
        <button type="button" className="secondaire" aria-expanded={panneauOuvert} onClick={() => setPanneauOuvert((v) => !v)}>
          {panneauOuvert ? 'Masquer les publications' : 'Gérer les publications'}
        </button>
        {c.url && (
          <a className="lien-discret" href={c.url} target="_blank" rel="noreferrer">
            <ExternalLink size={14} aria-hidden="true" /> Voir la page
          </a>
        )}
      </div>

      {analyseOuverte && <PanneauAnalyseConcurrent reponse={analyse.donnees} erreur={analyse.erreur} />}

      {panneauOuvert && liste && (
        <div className="concurrent-panneau">
          <ListePublications publications={liste} recharger={rechargerTout} peutEcrire={peutEcrire} />
          {peutEcrire && !ajoutOuvert && (
            <button type="button" onClick={() => setAjoutOuvert(true)}><Plus size={16} aria-hidden="true" /> Ajouter une publication</button>
          )}
          {peutEcrire && ajoutOuvert && (
            <FormulairePublication
              concurrentId={c.id}
              surAjout={() => { setAjoutOuvert(false); rechargerTout(); }}
              annuler={() => setAjoutOuvert(false)}
            />
          )}
        </div>
      )}
    </article>
  );
}
