import { useState, type FormEvent } from 'react';
import { api, type SessionUtilisateur } from '../api';

export default function Login({ onConnecte }: { onConnecte: (session: SessionUtilisateur) => void }) {
  const [email, setEmail] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    setEnCours(true);
    setErreur(null);
    try {
      const session = await api<SessionUtilisateur>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, motDePasse }),
      });
      onConnecte(session);
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="connexion-fond">
      <div className="orbe" style={{ width: 440, height: 440, background: '#1f5c46', top: '-14%', left: '-8%' }} />
      <div className="orbe" style={{ width: 400, height: 400, background: '#c2553a', bottom: '-16%', right: '-6%', animationDelay: '-6s' }} />
      <div className="orbe" style={{ width: 260, height: 260, background: '#e0a83f', top: '42%', right: '20%', opacity: 0.35, animationDelay: '-11s' }} />
      <form className="connexion" onSubmit={envoyer}>
        <img className="connexion-logo" src="/logo-pilotage.png" alt="Pilotage. Voir. Comprendre. Piloter." width={1537} height={366} />
        <div>
          <h1>Bienvenue</h1>
          <p className="sous-titre">Connecte-toi pour suivre les performances de tes pages.</p>
        </div>
        <div className="formulaire">
          <label className="champ">
            Adresse e-mail
            <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label className="champ">
            Mot de passe
            <input type="password" autoComplete="current-password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} required />
          </label>
        </div>
        {erreur && <p className="erreur">{erreur}</p>}
        <button type="submit" disabled={enCours}>{enCours ? 'Connexion…' : 'Se connecter'}</button>
      </form>
    </div>
  );
}
