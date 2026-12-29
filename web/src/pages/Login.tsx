import { useState, type FormEvent } from 'react';
import { api, ErreurServeurEnVeille, type SessionUtilisateur } from '../api';

/** Essais de connexion au total quand le serveur se réveille, et délai entre deux essais. */
const ESSAIS_MAX = 6;
const DELAI_ENTRE_ESSAIS_MS = 8000;

type Mode = 'connexion' | 'oubli';

export default function Login({
  onConnecte,
  raison,
}: {
  onConnecte: (session: SessionUtilisateur) => void;
  /** Explication affichée en haut de la page (par exemple : session expirée). */
  raison?: string | null;
}) {
  const [mode, setMode] = useState<Mode>('connexion');
  const [email, setEmail] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [lienEnvoye, setLienEnvoye] = useState(false);
  const oubli = mode === 'oubli';

  function changerMode(suivant: Mode) {
    setMode(suivant);
    setErreur(null);
    setInfo(null);
    setLienEnvoye(false);
  }

  async function connecter() {
    setEnCours(true);
    setErreur(null);
    for (let essai = 1; essai <= ESSAIS_MAX; essai += 1) {
      try {
        const session = await api<SessionUtilisateur>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, motDePasse }),
        });
        onConnecte(session);
        return;
      } catch (err) {
        // Le serveur n'a pas répondu : la tentative n'a pas été traitée, on la renvoie sans risque.
        if (err instanceof ErreurServeurEnVeille && essai < ESSAIS_MAX) {
          setInfo(`Le serveur se réveille. Nouvelle tentative automatique (${essai}/${ESSAIS_MAX - 1}).`);
          await new Promise((resoudre) => setTimeout(resoudre, DELAI_ENTRE_ESSAIS_MS));
          continue;
        }
        setErreur((err as Error).message);
        break;
      }
    }
    setInfo(null);
    setEnCours(false);
  }

  async function demanderLien() {
    setEnCours(true);
    setErreur(null);
    try {
      // La réponse est la même, que l'adresse corresponde à un compte ou non.
      const reponse = await api<{ message: string }>('/auth/mot-de-passe-oublie', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setInfo(reponse.message);
      setLienEnvoye(true);
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setEnCours(false);
    }
  }

  function envoyer(e: FormEvent) {
    e.preventDefault();
    if (oubli) void demanderLien();
    else void connecter();
  }

  return (
    <div className="connexion-fond">
      <div className="orbe" style={{ width: 440, height: 440, background: '#1f5c46', top: '-14%', left: '-8%' }} />
      <div className="orbe" style={{ width: 400, height: 400, background: '#c2553a', bottom: '-16%', right: '-6%', animationDelay: '-6s' }} />
      <div className="orbe" style={{ width: 260, height: 260, background: '#e0a83f', top: '42%', right: '20%', opacity: 0.35, animationDelay: '-11s' }} />
      <form className="connexion" onSubmit={envoyer}>
        <img className="connexion-logo" src="/logo-pilotage.png" alt="Pilotage. Voir. Comprendre. Piloter." width={1537} height={366} />
        <div>
          <h1>{oubli ? 'Mot de passe oublié' : 'Bienvenue'}</h1>
          <p className="sous-titre">
            {oubli
              ? 'Indique ton adresse : nous t’envoyons un lien pour choisir un nouveau mot de passe.'
              : 'Connecte-toi pour suivre les performances de tes pages.'}
          </p>
        </div>
        {!oubli && raison && <p className="avis">{raison}</p>}
        {!lienEnvoye && (
          <div className="formulaire">
            <label className="champ">
              Adresse e-mail
              <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
            {!oubli && (
              <>
                <label className="champ">
                  Mot de passe
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={motDePasse}
                    onChange={(e) => setMotDePasse(e.target.value)}
                    required
                  />
                </label>
                <button type="button" className="lien" style={{ justifySelf: 'end' }} onClick={() => changerMode('oubli')}>
                  Mot de passe oublié ?
                </button>
              </>
            )}
          </div>
        )}
        {info && <p className="avis" role="status">{info}</p>}
        {erreur && <p className="erreur" role="alert">{erreur}</p>}
        {!oubli && (
          <button type="submit" disabled={enCours}>{enCours ? 'Connexion…' : 'Se connecter'}</button>
        )}
        {oubli && !lienEnvoye && (
          <button type="submit" disabled={enCours}>{enCours ? 'Envoi…' : 'Envoyer le lien'}</button>
        )}
        {oubli && (
          <button type="button" className="secondaire" onClick={() => changerMode('connexion')}>
            Retour à la connexion
          </button>
        )}
      </form>
      <footer className="mention-droits">Pilotage des réseaux · application privée · tous droits réservés</footer>
    </div>
  );
}
