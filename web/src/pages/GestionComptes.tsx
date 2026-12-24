// Administrateurs et accès : création de comptes, rôles, activation, réinitialisation et journal de sécurité.
import { useState, type FormEvent } from 'react';
import { Copy, Key, Plus, UserCheck, UserX } from 'lucide-react';
import { api, dateLocale, type SessionUtilisateur } from '../api';
import { Chargement, Erreur, useDonnees, Vide } from '../ui';
import { ROLE_LIBELLE } from './MonCompte';

type Role = 'administrateur' | 'editeur' | 'lecteur';

type Compte = {
  id: string;
  email: string;
  nom: string;
  role: Role;
  actif: boolean;
  doit_changer_mot_de_passe: boolean;
  last_login_at: string | null;
  created_at: string;
};

type Entree = {
  id: number | string;
  action: string;
  cible: string | null;
  created_at: string;
  auteur: string | null;
};

type Temporaire = { titre: string; email: string; motDePasse: string };

const OPTIONS_ROLE: { valeur: Role; libelle: string }[] = [
  { valeur: 'lecteur', libelle: 'Lecteur : consulte les tableaux de bord et les publications' },
  { valeur: 'editeur', libelle: 'Éditeur : ajoute des idées, traite les alertes et ajoute des photos' },
  { valeur: 'administrateur', libelle: 'Administrateur : gère les accès Meta, les comptes et les sauvegardes' },
];

const LIBELLES_ACTION: Record<string, string> = {
  connexion: 'Connexion',
  connexion_echec: 'Échec de connexion',
  deconnexion: 'Déconnexion',
  mot_de_passe_modifie: 'Mot de passe modifié',
  mot_de_passe_reinitialise: 'Mot de passe réinitialisé',
  compte_cree: 'Compte créé',
  compte_modifie: 'Compte modifié',
  alerte_mise_a_jour: 'Alerte mise à jour',
};

/** Mot de passe temporaire : affiché une seule fois, avec un bouton de copie. */
function MotDePasseTemporaire({ temp, onFermer }: { temp: Temporaire; onFermer: () => void }) {
  const [copie, setCopie] = useState(false);

  async function copier() {
    try {
      await navigator.clipboard.writeText(temp.motDePasse);
      setCopie(true);
    } catch {
      setCopie(false);
    }
  }

  return (
    <div className="temporaire-bloc" role="status">
      <strong>{temp.titre}</strong>
      <p className="sous-titre-carte">
        Pour <strong>{temp.email}</strong>. Transmets ce mot de passe par un moyen sûr. Il n’est affiché qu’une seule fois
        et devra être remplacé à la première connexion.
      </p>
      <div className="temporaire">
        <span>{temp.motDePasse}</span>
        <button type="button" className="secondaire petit" onClick={copier}>
          <Copy /> {copie ? 'Copié' : 'Copier'}
        </button>
      </div>
      <div className="ligne-action">
        <button type="button" onClick={onFermer}>J’ai noté le mot de passe</button>
      </div>
    </div>
  );
}

function NouveauCompte({ onCree }: { onCree: (t: Temporaire) => void }) {
  const [email, setEmail] = useState('');
  const [nom, setNom] = useState('');
  const [role, setRole] = useState<Role>('lecteur');
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    setEnCours(true);
    setErreur(null);
    try {
      const cree = await api<{ id: string; email: string; motDePasseTemporaire: string }>('/comptes', {
        method: 'POST',
        body: JSON.stringify({ email, nom, role }),
      });
      setEmail('');
      setNom('');
      setRole('lecteur');
      onCree({ titre: 'Compte créé', email: cree.email, motDePasse: cree.motDePasseTemporaire });
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setEnCours(false);
    }
  }

  return (
    <form className="formulaire" onSubmit={envoyer}>
      <div className="deux">
        <label className="champ">
          Adresse e-mail
          <input type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="champ">
          Nom affiché
          <input value={nom} onChange={(e) => setNom(e.target.value)} minLength={2} maxLength={100} required />
        </label>
      </div>
      <label className="champ">
        Rôle
        <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {OPTIONS_ROLE.map((o) => <option key={o.valeur} value={o.valeur}>{o.libelle}</option>)}
        </select>
      </label>
      {erreur && <p className="erreur">{erreur}</p>}
      <div className="ligne-action">
        <button type="submit" disabled={enCours}>
          <Plus /> {enCours ? 'Création…' : 'Créer le compte'}
        </button>
      </div>
    </form>
  );
}

function LigneCompte({ compte, estMoi, onChange, onTemporaire }: {
  compte: Compte;
  estMoi: boolean;
  onChange: () => void;
  onTemporaire: (t: Temporaire) => void;
}) {
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function modifier(corps: Record<string, unknown>) {
    setEnCours(true);
    setErreur(null);
    try {
      await api(`/comptes/${compte.id}`, { method: 'PATCH', body: JSON.stringify(corps) });
      onChange();
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setEnCours(false);
    }
  }

  async function reinitialiser() {
    const confirme = window.confirm(
      `Réinitialiser le mot de passe de ${compte.email} ? L’ancien mot de passe ne fonctionnera plus et ses sessions seront fermées.`,
    );
    if (!confirme) return;
    setEnCours(true);
    setErreur(null);
    try {
      const reponse = await api<{ motDePasseTemporaire: string }>(`/comptes/${compte.id}/reinitialiser`, { method: 'POST' });
      onTemporaire({ titre: 'Mot de passe réinitialisé', email: compte.email, motDePasse: reponse.motDePasseTemporaire });
      onChange();
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setEnCours(false);
    }
  }

  return (
    <article className="compte-ligne">
      <div>
        <strong>{compte.nom}</strong>
        {estMoi && <span className="discret"> · c’est vous</span>}
        <p className="discret">{compte.email}</p>
        <p className="discret">
          Dernière connexion : {compte.last_login_at ? dateLocale(compte.last_login_at) : 'jamais'} · Créé le {dateLocale(compte.created_at)}
        </p>
        <div className="badges">
          <span className={`badge ${compte.actif ? 'collecte' : 'attente'}`}>{compte.actif ? 'Actif' : 'Désactivé'}</span>
          {compte.doit_changer_mot_de_passe && <span className="badge a_completer">Mot de passe à remplacer</span>}
        </div>
        {erreur && <p className="erreur">{erreur}</p>}
      </div>
      <div className="compte-actions">
        <select
          aria-label={`Rôle de ${compte.nom}`}
          value={compte.role}
          disabled={estMoi || enCours}
          onChange={(e) => modifier({ role: e.target.value })}
        >
          {Object.entries(ROLE_LIBELLE).map(([valeur, libelle]) => <option key={valeur} value={valeur}>{libelle}</option>)}
        </select>
        <button
          type="button"
          className="secondaire petit"
          disabled={estMoi || enCours}
          onClick={() => modifier({ actif: !compte.actif })}
        >
          {compte.actif ? <UserX /> : <UserCheck />} {compte.actif ? 'Désactiver' : 'Réactiver'}
        </button>
        <button type="button" className="secondaire petit" disabled={estMoi || enCours} onClick={reinitialiser}>
          <Key /> Réinitialiser le mot de passe
        </button>
      </div>
    </article>
  );
}

/** Liste des comptes, création et actions par compte. */
export function GestionComptes({ moi }: { moi: SessionUtilisateur }) {
  const comptes = useDonnees<Compte[]>('/comptes');
  const [temporaire, setTemporaire] = useState<Temporaire | null>(null);

  return (
    <div>
      <p className="sous-titre-carte">
        Chaque administrateur peut ajouter des comptes, changer un rôle, désactiver un accès ou réinitialiser un mot de passe.
        Tu ne peux pas retirer tes propres droits : ton compte se gère dans « Mon compte ».
      </p>
      {temporaire && <MotDePasseTemporaire temp={temporaire} onFermer={() => setTemporaire(null)} />}
      <NouveauCompte
        onCree={(t) => {
          setTemporaire(t);
          comptes.recharger();
        }}
      />
      {comptes.erreur && <Erreur texte={comptes.erreur} />}
      {comptes.donnees === null && !comptes.erreur && <Chargement n={2} />}
      {comptes.donnees && (
        <div className="comptes-liste">
          {comptes.donnees.map((c) => (
            <LigneCompte
              key={c.id}
              compte={c}
              estMoi={c.email === moi.email}
              onChange={comptes.recharger}
              onTemporaire={setTemporaire}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Journal des 100 dernières actions sensibles. Aucun mot de passe n'y figure. */
export function JournalSecurite() {
  const journal = useDonnees<Entree[]>('/journal');
  if (journal.erreur) return <Erreur texte={journal.erreur} />;
  if (journal.donnees === null) return <Chargement n={1} />;
  if (journal.donnees.length === 0) return <Vide titre="Aucune action enregistrée pour l’instant." />;
  return (
    <div className="journal">
      {journal.donnees.map((e) => (
        <div key={e.id} className="journal-ligne">
          <span className="discret">{dateLocale(e.created_at)}</span>
          <span>
            <strong>{LIBELLES_ACTION[e.action] ?? 'Autre action'}</strong>
            <span className="discret"> · {e.auteur ?? 'Inconnu'}</span>
          </span>
          <span className="discret">{e.cible ?? ''}</span>
        </div>
      ))}
    </div>
  );
}
