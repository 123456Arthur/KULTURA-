import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Bell, Bot, Images, Layers, LayoutDashboard, Lightbulb, LogOut, Palette, Radar, Settings, Target, Trophy } from 'lucide-react';
import { api, EVENEMENT_SESSION, type SessionUtilisateur } from './api';
import Login from './pages/Login';
import Global from './pages/Global';
import PagesListe from './pages/PagesListe';
import PageDetail from './pages/PageDetail';
import Publications from './pages/Publications';
import Top from './pages/Top';
import Idees from './pages/Idees';
import Concurrents from './pages/Concurrents';
import Alertes from './pages/Alertes';
import Reglages from './pages/Reglages';
import Coach from './pages/Coach';
import Agents from './pages/Agents';
import Studio from './pages/Studio';
import { EcranChangementMotDePasse } from './pages/MonCompte';

function Coque({ session, onDeconnecte }: { session: SessionUtilisateur; onDeconnecte: () => void }) {
  const { pathname } = useLocation();
  const [nbAlertes, setNbAlertes] = useState(0);
  const role = session.role;

  useEffect(() => {
    api<unknown[]>('/alerts').then((a) => setNbAlertes(a.length)).catch(() => setNbAlertes(0));
  }, [pathname]);

  const liens = [
    { to: '/', libelle: 'Tableau de bord', icone: <LayoutDashboard />, fin: true },
    { to: '/pages', libelle: 'Pages', icone: <Layers /> },
    { to: '/publications', libelle: 'Publications', icone: <Images /> },
    { to: '/coach', libelle: 'Mon coach', icone: <Target /> },
    { to: '/agents', libelle: 'Agents IA', icone: <Bot /> },
    { to: '/studio', libelle: 'Studio visuel', icone: <Palette /> },
    { to: '/classement', libelle: 'Classement', icone: <Trophy /> },
    { to: '/idees', libelle: 'Idées', icone: <Lightbulb /> },
    { to: '/concurrents', libelle: 'Veille', icone: <Radar /> },
    { to: '/alertes', libelle: 'Alertes', icone: <Bell />, compteur: nbAlertes },
    { to: '/reglages', libelle: 'Réglages', icone: <Settings /> },
  ];

  async function deconnecter() {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    onDeconnecte();
  }

  return (
    <div className="layout">
      <nav className="menu" aria-label="Navigation principale">
        <div className="marque">
          <img className="marque-image" src="/logo-marque.png" alt="Pilotage des réseaux" width={1537} height={290} />
        </div>
        <div className="menu-liens">
          {liens.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.fin} className={({ isActive }) => (isActive ? 'actif' : undefined)}>
              {l.icone}
              <span>{l.libelle}</span>
              {l.compteur ? <span className="compteur">{l.compteur}</span> : null}
            </NavLink>
          ))}
        </div>
        <div className="menu-bas">
          <span className="menu-nom">{session.nom}</span>
          <button type="button" className="lien" onClick={deconnecter}>
            <LogOut /><span>Déconnexion</span>
          </button>
        </div>
      </nav>
      <main className="contenu">
        <Routes>
          <Route path="/" element={<Global />} />
          <Route path="/pages" element={<PagesListe />} />
          <Route path="/pages/:code" element={<PageDetail role={role} />} />
          <Route path="/publications" element={<Publications />} />
          <Route path="/coach" element={<Coach />} />
          <Route path="/agents" element={<Agents />} />
          <Route path="/studio" element={<Studio />} />
          <Route path="/classement" element={<Top />} />
          <Route path="/idees" element={<Idees role={role} />} />
          <Route path="/concurrents" element={<Concurrents />} />
          <Route path="/alertes" element={<Alertes role={role} />} />
          <Route path="/reglages" element={<Reglages role={role} moi={session} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export default function App() {
  // undefined : vérification en cours · null : déconnecté · profil : connecté.
  const [session, setSession] = useState<SessionUtilisateur | null | undefined>(undefined);

  useEffect(() => {
    let actif = true;
    const verifier = () => {
      api<SessionUtilisateur>('/me')
        .then((s) => { if (actif) setSession(s); })
        .catch(() => { if (actif) setSession(null); });
    };
    verifier();
    window.addEventListener(EVENEMENT_SESSION, verifier);
    return () => {
      actif = false;
      window.removeEventListener(EVENEMENT_SESSION, verifier);
    };
  }, []);

  if (session === undefined) {
    return <div className="chargement-plein"><div className="squelette" style={{ width: 180, minHeight: 12 }} /></div>;
  }
  if (session === null) return <Login onConnecte={setSession} />;
  if (session.doitChangerMotDePasse) {
    return (
      <EcranChangementMotDePasse
        nom={session.nom}
        onChange={() => setSession({ ...session, doitChangerMotDePasse: false })}
        onDeconnecte={() => setSession(null)}
      />
    );
  }
  return <Coque session={session} onDeconnecte={() => setSession(null)} />;
}
