// Page ouverte depuis le lien reçu par e-mail. Elle ne connecte pas la personne : elle enregistre le nouveau mot de passe,
// puis renvoie vers la connexion. Le jeton disparaît de l'adresse dès sa lecture, pour ne rester ni dans la barre
// d'adresse ni dans l'historique du navigateur.
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Key, LogIn, RefreshCw } from 'lucide-react';
import { api } from '../api';
import { REGLES } from './MonCompte';

type Etat = 'verification' | 'formulaire' | 'invalide' | 'indisponible' | 'termine';

/** Début du message renvoyé quand le lien ne convient plus (voir le serveur). */
const DEBUT_LIEN_INVALIDE = 'Ce lien n';

export default function ReinitialiserMotDePasse() {
  const navigate = useNavigate();
  const [parametres] = useSearchParams();
  // Le jeton est lu une seule fois, à l'ouverture de la page.
  const [jeton] = useState(() => parametres.get('jeton') ?? '');
  const [relance, setRelance] = useState(0);
  const [etat, setEtat] = useState<Etat>('verification');
  const [nouveau, setNouveau] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [voir, setVoir] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const typeChamp = voir ? 'text' : 'password';

  useEffect(() => {
    if (relance === 0) navigate('/reinitialiser', { replace: true });
    if (!jeton) {
      setEtat('invalide');
      return;
    }
    setEtat('verification');
    setErreur(null);
    api<{ valide: boolean }>('/auth/reinitialisation/verifier', { method: 'POST', body: JSON.stringify({ jeton }) })
      .then((r) => setEtat(r.valide ? 'formulaire' : 'invalide'))
      .catch((err: Error) => {
        setErreur(err.message);
        setEtat('indisponible');
      });
  }, [relance]);

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    if (etat !== 'formulaire') return;
    setErreur(null);
    if (nouveau.length < 12) {
      setErreur('Le nouveau mot de passe doit contenir au moins 12 caractères.');
      return;
    }
    if (nouveau !== confirmation) {
      setErreur('La confirmation ne correspond pas au nouveau mot de passe.');
      return;
    }
    setEnCours(true);
    try {
      await api('/auth/reinitialiser', { method: 'POST', body: JSON.stringify({ jeton, nouveauMotDePasse: nouveau }) });
      setNouveau('');
      setConfirmation('');
      setEtat('termine');
    } catch (err) {
      const message = (err as Error).message;
      setErreur(message);
      // Lien expiré ou déjà utilisé : inutile de retaper un mot de passe, on le dit clairement.
      if (message.startsWith(DEBUT_LIEN_INVALIDE)) setEtat('invalide');
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="connexion-fond">
      <div className="orbe" style={{ width: 440, height: 440, background: '#1f5c46', top: '-14%', left: '-8%' }} />
      <div className="orbe" style={{ width: 400, height: 400, background: '#c2553a', bottom: '-16%', right: '-6%', animationDelay: '-6s' }} />
      <form className="connexion" onSubmit={envoyer}>
        <img className="connexion-logo" src="/logo-pilotage.png" alt="Pilotage. Voir. Comprendre. Piloter." width={1537} height={366} />

        {etat === 'verification' && (
          <div role="status">
            <h1>Vérification du lien…</h1>
            <p className="sous-titre">Un instant.</p>
          </div>
        )}

        {etat === 'formulaire' && (
          <>
            <div>
              <h1>Nouveau mot de passe</h1>
              <p className="sous-titre">Choisis-en un que tu n’utilises nulle part ailleurs.</p>
            </div>
            <div className="formulaire">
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
            {erreur && <p className="erreur" role="alert">{erreur}</p>}
            <button type="submit" disabled={enCours}>
              <Key /> {enCours ? 'Enregistrement…' : 'Enregistrer le nouveau mot de passe'}
            </button>
          </>
        )}

        {etat === 'invalide' && (
          <>
            <div>
              <h1>Ce lien n’est plus valide</h1>
              <p className="sous-titre">
                Il a expiré, a déjà servi, ou un lien plus récent l’a remplacé. Retourne à la connexion pour demander un nouveau lien.
              </p>
            </div>
            <button type="button" onClick={() => navigate('/', { replace: true })}>
              <ArrowLeft /> Retour à la connexion
            </button>
          </>
        )}

        {etat === 'indisponible' && (
          <>
            <div>
              <h1>Impossible de vérifier le lien</h1>
              <p className="sous-titre">{erreur ?? 'Le serveur ne répond pas.'} Le lien n’est pas consommé : tu peux réessayer.</p>
            </div>
            <button type="button" onClick={() => setRelance((n) => n + 1)}>
              <RefreshCw /> Réessayer
            </button>
          </>
        )}

        {etat === 'termine' && (
          <>
            <div>
              <h1>Mot de passe enregistré</h1>
              <p className="sous-titre">Connecte-toi avec ton nouveau mot de passe. Les autres appareils ont été déconnectés.</p>
            </div>
            <button type="button" onClick={() => navigate('/', { replace: true })}>
              <LogIn /> Se connecter
            </button>
          </>
        )}
      </form>
    </div>
  );
}
