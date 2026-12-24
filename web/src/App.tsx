import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Bell, Bot, Images, Layers, LayoutDashboard, Lightbulb, LogOut, Palette, Radar, Settings, Target, Trophy } from 'lucide-react';
import { api } from './api';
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

function Coque({ role, onDeconnecte }: { role: string; onDeconnecte: () => void }) {
  const { pathname } = useLocation();
  const [nbAlertes, setNbAlertes] = useState(0);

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
        {liens.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.fin} className={({ isActive }) => (isActive ? 'actif' : undefined)}>
            {l.icone}
            <span>{l.libelle}</span>
            {l.compteur ? <span className="compteur">{l.compteur}</span> : null}
          </NavLink>
        ))}
        <div className="menu-bas">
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
          <Route path="/reglages" element={<Reglages role={role} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export default function App() {
  const [role, setRole] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    api<{ role: string }>('/me').then((r) => setRole(r.role)).catch(() => setRole(null));
  }, []);

  if (role === undefined) {
    return <div className="chargement-plein"><div className="squelette" style={{ width: 180, minHeight: 12 }} /></div>;
  }
  if (role === null) return <Login onConnecte={setRole} />;
  return <Coque role={role} onDeconnecte={() => setRole(null)} />;
}
