// Mon compte : changement de son propre mot de passe, et écran de changement obligatoire.
// Le serveur refait toutes les vérifications ; ici on évite seulement les allers-retours inutiles.
import { useState, type FormEvent } from 'react';
import { Key, LogOut } from 'lucide-react';
import { api, type SessionUtilisateur } from '../api';

export const ROLE_LIBELLE: Record<string, string> = {
  administrateur: 'Administrateur',
  editeur: 'Éditeur',
  lecteur: 'Lecteur',
};

const REGLES = [
  'Au moins 12 caractères.',
  'Pas un mot courant comme azerty, motdepasse ou bienvenue.',
  'Pas uniquement des chiffres.',
  'Ne reprend pas la partie de ton adresse e-mail.',
];

export function FormulaireMotDePasse({ onReussi }: { onReussi?: () => void }) {
  const [actuel, setActuel] = useState('');
  const [nouveau, setNouveau] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [voir, setVoir] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [succes, setSucces] = useState(false);
  const typeChamp = voir ? 'text' : 'password';

  function refusLocal(): string | null {
    if (nouveau.length < 12) return 'Le nouveau mot de passe doit contenir au moins 12 caractères.';
    if (nouveau !== confirmation) return 'La confirmation ne correspond pas au nouveau mot de passe.';
    if (nouveau === actuel) return 'Le nouveau mot de passe doit être différent de l’ancien.';
    return null;
  }

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    setSucces(false);
    const refus = refusLocal();
    if (refus) {
      setErreur(refus);
      return;
    }
    setEnCours(true);
    try {
      await api('/auth/mot-de-passe', { method: 'POST', body: JSON.stringify({ actuel, nouveau }) });
      setActuel('');
      setNouveau('');
      setConfirmation('');
      setSucces(true);
      onReussi?.();
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setEnCours(false);
    }
  }

  return (
    <form className="formulaire" onSubmit={envoyer}>
      <label className="champ">
        Mot de passe actuel
        <input type={typeChamp} autoComplete="current-password" value={actuel} onChange={(e) => setActuel(e.target.value)} required />
      </label>
      <div className="deux">
        <label className="champ">
          Nouveau mot de passe
          <input
            type={typeChamp}
            autoComplete="new-password"
            value={nouveau}
            onChange={(e) => setNouveau(e.target.value)}
            minLength={12}
            maxLength={128}
            required
          />
        </label>
        <label className="champ">
          Confirmation
          <input
            type={typeChamp}
            autoComplete="new-password"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            maxLength={128}
            required
          />
        </label>
      </div>
      <ul className="regles">
        {REGLES.map((regle) => <li key={regle}>{regle}</li>)}
      </ul>
      <label className="case">
        <input type="checkbox" checked={voir} onChange={(e) => setVoir(e.target.checked)} />
        Afficher les mots de passe
      </label>
      {erreur && <p className="erreur">{erreur}</p>}
      {succes && <p className="ok">Mot de passe modifié. Les autres appareils ont été déconnectés.</p>}
      <div className="ligne-action">
        <button type="submit" disabled={enCours}>
          <Key /> {enCours ? 'Enregistrement…' : 'Changer le mot de passe'}
        </button>
      </div>
    </form>
  );
}

/** Bloc « Mon compte » dans les réglages. */
export function MonCompte({ moi }: { moi: SessionUtilisateur }) {
  return (
    <div>
      <p className="sous-titre-carte">
        Connecté : <strong>{moi.nom}</strong> · {moi.email} · {ROLE_LIBELLE[moi.role] ?? moi.role}
      </p>
      <p className="sous-titre-carte">Changer ton mot de passe ferme la session sur tous les autres appareils.</p>
      <FormulaireMotDePasse />
    </div>
  );
}

/** Écran plein affiché tant que le mot de passe n'a pas été remplacé (compte créé ou réinitialisé). */
export function EcranChangementMotDePasse({ nom, onChange, onDeconnecte }: {
  nom: string;
  onChange: () => void;
  onDeconnecte: () => void;
}) {
  async function deconnecter() {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    onDeconnecte();
  }

  return (
    <div className="connexion-fond">
      <div className="orbe" style={{ width: 440, height: 440, background: '#1f5c46', top: '-14%', left: '-8%' }} />
      <div className="orbe" style={{ width: 400, height: 400, background: '#c2553a', bottom: '-16%', right: '-6%', animationDelay: '-6s' }} />
      <div className="connexion">
        <img className="connexion-logo" src="/logo-pilotage.png" alt="Pilotage. Voir. Comprendre. Piloter." width={1537} height={366} />
        <div>
          <h1>Bonjour {nom}</h1>
          <p className="sous-titre">Pour sécuriser ton compte, choisis un mot de passe personnel avant d’accéder aux pages.</p>
        </div>
        <FormulaireMotDePasse onReussi={onChange} />
        <button type="button" className="secondaire" onClick={deconnecter}>
          <LogOut /> Se déconnecter
        </button>
      </div>
    </div>
  );
}
